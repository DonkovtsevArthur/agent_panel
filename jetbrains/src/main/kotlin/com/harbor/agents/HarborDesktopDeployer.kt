package com.harbor.agents

import java.io.File
import java.security.MessageDigest
import java.util.zip.ZipFile

data class HarborDesktopDeployResult(
  val installRoot: File,
  val version: String,
  val alreadyDeployed: Boolean,
)

class HarborDesktopDeployException(message: String) : Exception(message)

/**
 * Разворачивает payload Harbor Desktop в пользовательский каталог:
 *   macOS:   ~/Library/Application Support/HarborDesktop/<ver>/
 *   Linux:   ~/.local/share/harbor-desktop/<ver>/
 *   Windows: %LOCALAPPDATA%\HarborDesktop\<ver>\
 * Архив портативный (Windows: exe + runtime/, macOS: .app) — установщик не нужен.
 */
object HarborDesktopDeployer {
  private const val MARKER = ".deployed"

  fun defaultBaseDir(): File {
    val home = System.getProperty("user.home") ?: "."
    val os = System.getProperty("os.name", "").lowercase()
    return when {
      os.contains("mac") -> File(home, "Library/Application Support/HarborDesktop")
      os.contains("win") -> {
        val local = System.getenv("LOCALAPPDATA")?.takeIf { it.isNotBlank() }
          ?: File(home, "AppData/Local").absolutePath
        File(local, "HarborDesktop")
      }
      else -> File(home, ".local/share/harbor-desktop")
    }
  }

  fun sha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buf = ByteArray(1 shl 16)
      while (true) {
        val read = input.read(buf)
        if (read <= 0) break
        digest.update(buf, 0, read)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  fun verify(payloadRoot: File, manifest: HarborDesktopManifest) {
    if (manifest.files.isEmpty()) {
      throw HarborDesktopDeployException("В payload Harbor Desktop нет файлов.")
    }
    for (entry in manifest.files) {
      if (entry.path.contains("..") || File(entry.path).isAbsolute) {
        throw HarborDesktopDeployException("Некорректный путь в payload: ${entry.path}")
      }
      val file = File(payloadRoot, entry.path)
      if (!file.isFile) {
        throw HarborDesktopDeployException("В payload нет файла: ${entry.path}")
      }
      if (entry.size != null && file.length() != entry.size) {
        throw HarborDesktopDeployException("Размер файла payload не совпадает: ${entry.path}")
      }
      if (entry.sha256 != null && !sha256(file).equals(entry.sha256, ignoreCase = true)) {
        throw HarborDesktopDeployException("sha256 файла payload не совпадает: ${entry.path}")
      }
    }
  }

  fun deploy(
    manifest: HarborDesktopManifest,
    progress: (String) -> Unit = {},
  ): HarborDesktopDeployResult {
    val current = HarborDesktopPayload.currentPlatform()
    if (manifest.platform != current) {
      throw HarborDesktopDeployException(
        "Payload собран для ${manifest.platform}, а эта платформа — $current. " +
          "Установите плагин своей платформы."
      )
    }
    val payloadRoot = HarborDesktopPayload.payloadRoot()
      ?: throw HarborDesktopDeployException("Payload Harbor Desktop не найден в плагине.")

    val base = defaultBaseDir()
    val root = File(base, manifest.desktopVersion)
    val marker = File(root, MARKER)
    if (marker.isFile && findLaunchTarget(root) != null) {
      return HarborDesktopDeployResult(root, manifest.desktopVersion, true)
    }

    progress("Проверка payload Harbor Desktop…")
    verify(payloadRoot, manifest)
    val archive = File(payloadRoot, manifest.files.first().path)

    progress("Распаковка Harbor Desktop…")
    base.mkdirs()
    val temp = File(base, ".${manifest.desktopVersion}.tmp-${ProcessHandle.current().pid()}")
    temp.deleteRecursively()
    temp.mkdirs()
    try {
      extractZip(archive, temp)
      val target = findLaunchTarget(temp)
        ?: throw HarborDesktopDeployException("В архиве Harbor Desktop нет запускаемого приложения.")
      if (!target.name.endsWith(".app") && !isWindows()) {
        target.setExecutable(true, false)
      }
      root.deleteRecursively()
      if (!temp.renameTo(root)) {
        temp.copyRecursively(root, overwrite = true)
        temp.deleteRecursively()
      }
    } catch (error: Throwable) {
      temp.deleteRecursively()
      throw error
    }
    marker.writeText("${manifest.desktopVersion}\n${manifest.platform}\n")
    return HarborDesktopDeployResult(root, manifest.desktopVersion, false)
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
          throw HarborDesktopDeployException("Некорректный путь в архиве: ${entry.name}")
        }
        if (entry.isDirectory) {
          out.mkdirs()
        } else {
          out.parentFile?.mkdirs()
          zip.getInputStream(entry).use { input ->
            out.outputStream().use { input.copyTo(it) }
          }
        }
      }
    }
  }

  /** Запускаемый файл: .app (macOS), .exe (Windows), бинарь harbor-desktop (Linux). */
  fun findLaunchTarget(root: File, osName: String = System.getProperty("os.name", "").lowercase()): File? {
    if (!root.isDirectory) return null
    if (osName.contains("mac")) {
      val app = findEntry(root, 2) { name, full -> name.endsWith(".app") && full.isDirectory }
      if (app != null) return app
    }
    if (osName.contains("win")) {
      return findEntry(root, 2) { name, _ -> name.equals("harbor-desktop.exe", ignoreCase = true) }
        ?: findEntry(root, 2) { name, _ -> name.endsWith(".exe", ignoreCase = true) }
    }
    return findEntry(root, 2) { name, full -> name == "harbor-desktop" && full.isFile && full.canExecute() }
  }

  private fun findEntry(dir: File, depth: Int, match: (String, File) -> Boolean): File? {
    if (depth < 0 || !dir.isDirectory) return null
    val children = dir.listFiles() ?: return null
    for (child in children) {
      if (match(child.name, child)) return child
      if (child.name.endsWith(".app")) continue
      if (child.isDirectory) {
        val found = findEntry(child, depth - 1, match)
        if (found != null) return found
      }
    }
    return null
  }

  private fun isWindows(): Boolean =
    System.getProperty("os.name", "").lowercase().contains("win")
}
