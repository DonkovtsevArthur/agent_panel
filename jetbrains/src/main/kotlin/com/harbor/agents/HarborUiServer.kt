package com.harbor.agents

import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.util.io.FileUtil
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * Serves the **same** Harbor webview assets as VS Code (`media/panel.*` + fonts)
 * over `http://127.0.0.1:<port>/`.
 *
 * Remote JCEF cannot use `file://` (JSQuery dies) and struggles with multi-MB
 * `loadHTML` payloads. A tiny localhost server is the thin Kotlin wrapper around
 * the real VS Code UI files.
 */
class HarborUiServer(
  private val rootDir: File,
) : AutoCloseable {
  private val log = Logger.getInstance(HarborUiServer::class.java)
  private var server: HttpServer? = null
  private var watchdog: ScheduledExecutorService? = null
  var baseUrl: String = ""
    private set

  fun start(): String {
    val http = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    val port = http.address.port
    baseUrl = "http://127.0.0.1:$port/"
    http.createContext("/") { exchange -> handle(exchange) }
    // Bounded pool: requests are quick local reads, a cached pool is not needed
    http.executor = Executors.newFixedThreadPool(POOL_SIZE) { r ->
      Thread(r, "harbor-ui-http").apply { isDaemon = true }
    }
    watchdog = Executors.newSingleThreadScheduledExecutor { r ->
      Thread(r, "harbor-ui-http-watchdog").apply { isDaemon = true }
    }
    http.start()
    server = http
    log.info("Harbor UI server $baseUrl root=${rootDir.absolutePath}")
    return baseUrl
  }

  private fun handle(exchange: HttpExchange) {
    // Guard against a hung exchange: if the response does not go out in
    // REQUEST_TIMEOUT_MS, close the connection
    val guard = watchdog?.schedule(
      Runnable {
        try {
          exchange.close()
        } catch (_: Throwable) {
        }
      },
      REQUEST_TIMEOUT_MS,
      TimeUnit.MILLISECONDS,
    )
    try {
      if (exchange.requestMethod != "GET") {
        sendError(exchange, 405, "Method not allowed")
        return
      }
      // We never wait for or read a body — reject an abnormally large request up front
      val declared = exchange.requestHeaders.getFirst("Content-Length")?.toLongOrNull() ?: 0L
      if (declared > MAX_REQUEST_BYTES) {
        sendError(exchange, 413, "Payload too large")
        return
      }
      var path = exchange.requestURI.path ?: "/"
      if (path == "/" || path.isBlank()) path = "/index.html"
      // prevent path traversal
      val rel = path.removePrefix("/").replace('\\', '/')
      if (rel.contains("..")) {
        sendError(exchange, 403, "Forbidden")
        return
      }
      val file = File(rootDir, rel)
      if (!file.isFile || !file.canonicalPath.startsWith(rootDir.canonicalPath)) {
        sendError(exchange, 404, "Not found: $path")
        return
      }
      // Size limit is checked before reading; the read itself is bounded so a file
      // that grows between the check and the read cannot take all the memory
      val maxBytes = maxBytesFor(rel)
      if (file.length() > maxBytes) {
        sendError(exchange, 413, "Too large: $path")
        return
      }
      var bytes = file.inputStream().use { it.readNBytes(maxBytes + 1) }
      if (bytes.size > maxBytes) {
        sendError(exchange, 413, "Too large: $path")
        return
      }
      // HTML is rebuilt per request: the CSP nonce goes into the meta tag and nonce=
      var cspHeader: String? = null
      if (rel.endsWith(".html")) {
        val html = String(bytes, StandardCharsets.UTF_8)
        if (html.contains(HarborWebviewHtml.NONCE_PLACEHOLDER)) {
          val nonce = HarborWebviewHtml.newNonce()
          cspHeader = HarborWebviewHtml.csp(nonce)
          bytes = HarborWebviewHtml.replaceNonce(html, nonce).toByteArray(StandardCharsets.UTF_8)
        }
      }
      val headers = exchange.responseHeaders
      headers.add("Content-Type", contentType(rel))
      headers.add("Cache-Control", "no-cache")
      headers.add("X-Content-Type-Options", "nosniff")
      headers.add("Referrer-Policy", "no-referrer")
      if (cspHeader != null) {
        headers.add("Content-Security-Policy", cspHeader)
      }
      // CORS — only the webview's own origin; other origins get no CORS header at all
      val origin = exchange.requestHeaders.getFirst("Origin")
      if (!origin.isNullOrBlank() && origin == selfOrigin()) {
        headers.add("Access-Control-Allow-Origin", origin)
        headers.add("Vary", "Origin")
      }
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    } catch (t: Throwable) {
      log.warn("Harbor UI HTTP error", t)
      try {
        exchange.sendResponseHeaders(500, -1)
      } catch (_: IOException) {
      }
      exchange.close()
    } finally {
      guard?.cancel(false)
    }
  }

  private fun sendError(exchange: HttpExchange, code: Int, message: String) {
    val msg = message.toByteArray(StandardCharsets.UTF_8)
    exchange.responseHeaders.add("Content-Type", "text/plain; charset=utf-8")
    exchange.responseHeaders.add("X-Content-Type-Options", "nosniff")
    exchange.responseHeaders.add("Referrer-Policy", "no-referrer")
    exchange.sendResponseHeaders(code, msg.size.toLong())
    exchange.responseBody.use { it.write(msg) }
  }

  /** Origin of the webview page itself (it is loaded from this very server). */
  private fun selfOrigin(): String = baseUrl.trimEnd('/')

  private fun maxBytesFor(rel: String): Int {
    // JS/CSS bundles and fonts are inherently larger than small text assets — own limit.
    // panel.css alone is already >256 KB, so it must not fall under MAX_FILE_BYTES.
    return if (
      rel.endsWith(".js") ||
      rel.endsWith(".css") ||
      rel.endsWith(".ttf") ||
      rel.endsWith(".woff2")
    ) {
      MAX_BUNDLE_BYTES
    } else {
      MAX_FILE_BYTES
    }
  }

  private fun contentType(path: String): String {
    return when {
      path.endsWith(".html") -> "text/html; charset=utf-8"
      path.endsWith(".js") -> "text/javascript; charset=utf-8"
      path.endsWith(".css") -> "text/css; charset=utf-8"
      path.endsWith(".ttf") -> "font/ttf"
      path.endsWith(".woff2") -> "font/woff2"
      path.endsWith(".svg") -> "image/svg+xml"
      path.endsWith(".png") -> "image/png"
      else -> "application/octet-stream"
    }
  }

  override fun close() {
    try {
      server?.stop(0)
    } catch (_: Throwable) {
    }
    server = null
    try {
      watchdog?.shutdownNow()
    } catch (_: Throwable) {
    }
    watchdog = null
  }

  companion object {
    private const val POOL_SIZE = 8
    private const val REQUEST_TIMEOUT_MS = 15_000L
    private const val MAX_REQUEST_BYTES = 32 * 1024L
    private const val MAX_FILE_BYTES = 256 * 1024
    private const val MAX_BUNDLE_BYTES = 8 * 1024 * 1024

    fun materializeRoot(): File {
      val version = HarborPluginInfo.version().replace(Regex("[^A-Za-z0-9._-]"), "_")
      val base = File(FileUtil.getTempDirectory(), "harbor-agents-ui-$version")
      if (!base.exists()) base.mkdirs()
      return base
    }
  }
}
