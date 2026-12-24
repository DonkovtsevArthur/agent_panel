package com.harbor.agents

import java.io.File

/** Запуск развёрнутого Harbor Desktop на каталоге проекта (`--project` разбирает main.rs). */
object HarborDesktopLauncher {
  fun launch(installRoot: File, projectDir: String?): File {
    val target = HarborDesktopDeployer.findLaunchTarget(installRoot)
      ?: throw HarborDesktopDeployException("Harbor Desktop не найден в каталоге развёртывания.")
    val os = System.getProperty("os.name", "").lowercase()
    val command = if (os.contains("mac") && target.name.endsWith(".app")) {
      mutableListOf("open", "-a", target.absolutePath).also { cmd ->
        if (projectDir != null) cmd.addAll(listOf("--args", "--project", projectDir))
      }
    } else {
      mutableListOf(target.absolutePath).also { cmd ->
        if (projectDir != null) cmd.addAll(listOf("--project", projectDir))
      }
    }
    ProcessBuilder(command)
      .directory(installRoot)
      .redirectOutput(ProcessBuilder.Redirect.DISCARD)
      .redirectError(ProcessBuilder.Redirect.DISCARD)
      .start()
    return target
  }
}
