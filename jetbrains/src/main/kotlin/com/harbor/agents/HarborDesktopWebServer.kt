package com.harbor.agents

import com.google.gson.JsonParser
import com.intellij.ide.BrowserUtil
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.io.FileUtil
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit
import java.util.zip.ZipFile

/**
 * Браузерный Harbor Desktop: поднимает локальный node-сервер (тот же UI и
 * команды, что у Tauri-приложения) и открывает его в системном браузере.
 * Никакие exe-бинарники не запускаются — работает на корп ноутах, где
 * заблокированы неподписанные exe.
 */
object HarborDesktopWebServer {
  private val log = Logger.getInstance(HarborDesktopWebServer::class.java)
  private var process: Process? = null
  private var url: String? = null
  private var writer: BufferedWriter? = null
  private val lock = Any()

  fun open(project: Project) {
    synchronized(lock) {
      val existing = process
      val currentUrl = url
      if (existing != null && existing.isAlive && currentUrl != null) {
        BrowserUtil.browse(currentUrl)
        return
      }
      val files = prepareFiles()
      val node = resolveNode()
      val command = mutableListOf(
        node,
        File(files, "desktopServer.js").absolutePath,
        "--runtime-dir", files.absolutePath,
        "--static-dir", File(files, "assets").absolutePath,
      )
      val projectPath = project.basePath
      if (!projectPath.isNullOrBlank()) {
        command += listOf("--project", projectPath)
      }
      log.info("Harbor Desktop (web): starting ${command.joinToString(" ")}")
      val pb = ProcessBuilder(command).directory(files).redirectErrorStream(false)
      val p = pb.start()
      process = p
      url = null
      val stdin = BufferedWriter(OutputStreamWriter(p.outputStream, StandardCharsets.UTF_8))
      writer = stdin
      Runtime.getRuntime().addShutdownHook(Thread { runCatching { p.destroy() } })

      Thread({
        BufferedReader(InputStreamReader(p.inputStream, StandardCharsets.UTF_8)).use { reader ->
          var line: String?
          while (reader.readLine().also { line = it } != null) {
            val text = line!!.trim()
            if (text.isEmpty()) continue
            try {
              val obj = JsonParser.parseString(text).asJsonObject
              val serverUrl = obj.get("url")?.takeIf { it.isJsonPrimitive }?.asString
              if (serverUrl != null) {
                url = serverUrl
                ApplicationManager.getApplication().invokeLater { BrowserUtil.browse(serverUrl) }
                continue
              }
              if (obj.get("type")?.asString == "pickFolder") {
                val id = obj.get("id")?.asString.orEmpty()
                val picked = pickFolder(project)
                val reply = com.google.gson.JsonObject().apply {
                  addProperty("type", "pickFolderResult")
                  addProperty("id", id)
                  addProperty("path", picked)
                }
                synchronized(stdin) {
                  stdin.write(reply.toString())
                  stdin.newLine()
                  stdin.flush()
                }
              }
            } catch (t: Throwable) {
              log.warn("Harbor Desktop (web): bad server line: $text", t)
            }
          }
        }
      }, "harbor-desktop-web-stdout").apply { isDaemon = true }.start()

      Thread({
        BufferedReader(InputStreamReader(p.errorStream, StandardCharsets.UTF_8)).use { reader ->
          reader.lineSequence().forEach { line -> log.info("[harbor-desktop-web] $line") }
        }
      }, "harbor-desktop-web-stderr").apply { isDaemon = true }.start()
    }
  }

  private fun pickFolder(project: Project): String? {
    var picked: String? = null
    ApplicationManager.getApplication().invokeAndWait {
      try {
        val descriptor = com.intellij.openapi.fileChooser.FileChooserDescriptorFactory
          .createSingleFolderDescriptor()
          .withTitle("Выберите папку проекта")
        val vf = com.intellij.openapi.fileChooser.FileChooser.chooseFile(
          descriptor,
          project,
          null,
        )
        picked = vf?.path
      } catch (t: Throwable) {
        log.warn("Harbor Desktop (web): folder chooser failed", t)
      }
    }
    return picked
  }

  /** Извлекает в temp-каталог server + sidecar + pi + UI (assets) из ресурсов плагина. */
  private fun prepareFiles(): File {
    val version = HarborPluginInfo.version().replace(Regex("[^A-Za-z0-9._-]"), "_")
    val dir = File(FileUtil.getTempDirectory(), "harbor-desktop-web-$version")
    val piDir = File(dir, "pi")
    val assetsDir = File(dir, "assets")
    if (File(dir, "desktopServer.js").isFile &&
      File(dir, "harborSidecar.js").isFile &&
      File(piDir, "pi.mjs").isFile &&
      File(assetsDir, "index.html").isFile
    ) {
      return dir
    }
    dir.mkdirs()
    piDir.mkdirs()
    copyResource("/harbor/desktop/server/desktopServer.js", File(dir, "desktopServer.js"))
    copyResource("/harbor/desktop/server/harborSidecar.js", File(dir, "harborSidecar.js"))
    copyResource("/harbor/desktop/server/pi/pi.mjs", File(piDir, "pi.mjs"))
    val assetsZip = File(dir, "web-assets.zip")
    copyResource("/harbor/desktop/server/web-assets.zip", assetsZip)
    extractZip(assetsZip, assetsDir)
    assetsZip.delete()
    return dir
  }

  private fun copyResource(resource: String, target: File) {
    val stream = javaClass.getResourceAsStream(resource)
      ?: throw IllegalStateException("В плагине нет ресурса $resource — пересоберите плагин (npm run compile).")
    stream.use { input -> target.outputStream().use { input.copyTo(it) } }
  }

  private fun extractZip(archive: File, dest: File) {
    val destCanonical = dest.canonicalFile
    ZipFile(archive).use { zip ->
      val entries = zip.entries()
      while (entries.hasMoreElements()) {
        val entry = entries.nextElement()
        val out = File(dest, entry.name)
        val canonical = out.canonicalFile
        if (canonical != destCanonical &&
          !canonical.path.startsWith(destCanonical.path + File.separator)
        ) {
          throw IllegalStateException("Некорректный путь в архиве UI: ${entry.name}")
        }
        if (entry.isDirectory) out.mkdirs()
        else {
          out.parentFile?.mkdirs()
          zip.getInputStream(entry).use { input -> out.outputStream().use { input.copyTo(it) } }
        }
      }
    }
  }

  private const val MIN_NODE = "22.19"

  private fun resolveNode(): String {
    val fromEnv = System.getenv("HARBOR_NODE")
    if (!fromEnv.isNullOrBlank() && isNodeWorking(fromEnv)) return fromEnv
    val isWindows = System.getProperty("os.name", "").lowercase().contains("win")
    val candidates = mutableListOf("node")
    if (isWindows) {
      val programFiles = System.getenv("ProgramFiles") ?: """C:\Program Files"""
      val programFilesX86 = System.getenv("ProgramFiles(x86)") ?: """C:\Program Files (x86)"""
      candidates += """$programFiles\nodejs\node.exe"""
      candidates += """$programFilesX86\nodejs\node.exe"""
      val localAppData = System.getenv("LOCALAPPDATA") ?: ""
      if (localAppData.isNotBlank()) {
        candidates += """$localAppData\nvm\nnode.exe"""
        candidates += """$localAppData\fnm\node.exe"""
        candidates += """$localAppData\volta\bin\node.exe"""
      }
    } else {
      candidates += "/usr/local/bin/node"
      candidates += "/opt/homebrew/bin/node"
    }
    for (candidate in candidates) {
      if (isNodeWorking(candidate)) return candidate
    }
    // Скачанный NodeProvisioner'ом в ~/.harbor/node
    val home = System.getProperty("user.home") ?: ""
    if (home.isNotEmpty()) {
      val nodeDir = File(home, ".harbor/node")
      val cached = if (isWindows) File(nodeDir, "node.exe") else {
        nodeDir.listFiles()?.firstOrNull()?.let { File(it, "bin/node") }
      }
      if (cached != null && cached.canExecute() && isNodeWorking(cached.absolutePath)) {
        return cached.absolutePath
      }
    }
    return "node"
  }

  private fun isNodeWorking(node: String): Boolean {
    return try {
      val p = ProcessBuilder(node, "-v").start()
      if (!p.waitFor(3, TimeUnit.SECONDS) || p.exitValue() != 0) return false
      val version = p.inputStream.bufferedReader().readLine()?.trim().orEmpty()
      val match = Regex("""^v?(\d+)\.(\d+)""").find(version) ?: return false
      val (major, minor) = match.destructured
      val (minMajor, minMinor) = MIN_NODE.split(".")
      major.toInt() > minMajor.toInt() ||
        (major.toInt() == minMajor.toInt() && minor.toInt() >= minMinor.toInt())
    } catch (_: Exception) {
      false
    }
  }
}
