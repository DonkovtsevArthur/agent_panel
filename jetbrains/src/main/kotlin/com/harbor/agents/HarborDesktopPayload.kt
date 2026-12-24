package com.harbor.agents

import com.google.gson.JsonParser
import java.io.File

/** Один файл payload Harbor Desktop (`payload/manifest.json`). */
data class HarborDesktopFile(
  val path: String,
  val sha256: String?,
  val size: Long?,
)

/**
 * manifest.json внутри плагина (`payload/manifest.json`): портативный архив
 * Harbor Desktop для одной платформы (аналог OpenCode Deploy). Плагин
 * разворачивает его в пользовательский каталог и запускает — без exe-установщика.
 */
data class HarborDesktopManifest(
  val desktopVersion: String,
  val platform: String,
  val files: List<HarborDesktopFile>,
)

object HarborDesktopPayload {
  /** mac-arm64 / mac-x64 / win-x64 / win-arm64 / linux-x64 / linux-arm64. */
  fun currentPlatform(): String {
    val os = System.getProperty("os.name", "").lowercase()
    val osPart = when {
      os.contains("win") -> "win"
      os.contains("mac") -> "mac"
      else -> "linux"
    }
    val arch = System.getProperty("os.arch", "").lowercase()
    val archPart = if (arch.contains("arm") || arch.contains("aarch64")) "arm64" else "x64"
    return "$osPart-$archPart"
  }

  fun payloadRoot(): File? =
    HarborPluginInfo.pluginPath()?.resolve("payload")?.toFile()?.takeIf { it.isDirectory }

  /** null — плагин установлен без payload Desktop (обычная сборка). */
  fun load(): HarborDesktopManifest? {
    val root = payloadRoot() ?: return null
    val file = File(root, "manifest.json")
    if (!file.isFile) return null
    return try {
      val obj = JsonParser.parseString(file.readText()).asJsonObject
      val version = obj.get("desktopVersion")?.takeIf { !it.isJsonNull }?.asString ?: return null
      val platform = obj.get("platform")?.takeIf { !it.isJsonNull }?.asString ?: return null
      val files = obj.getAsJsonArray("files")?.map { element ->
        val item = element.asJsonObject
        HarborDesktopFile(
          path = item.get("path")?.takeIf { !it.isJsonNull }?.asString ?: "",
          sha256 = item.get("sha256")?.takeIf { !it.isJsonNull }?.asString,
          size = item.get("size")?.takeIf { !it.isJsonNull }?.asLong,
        )
      } ?: return null
      HarborDesktopManifest(version, platform, files)
    } catch (_: Throwable) {
      null
    }
  }
}
