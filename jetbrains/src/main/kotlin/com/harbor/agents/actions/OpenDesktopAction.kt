package com.harbor.agents.actions

import com.harbor.agents.HarborDesktopDeployer
import com.harbor.agents.HarborDesktopLauncher
import com.harbor.agents.HarborDesktopPayload
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import java.io.File

/**
 * Разворачивает и открывает Harbor Desktop из payload плагина — путь для
 * корп ноутов, где не запускается exe-установщик.
 */
class OpenDesktopAction : AnAction() {
  override fun actionPerformed(e: AnActionEvent) {
    val project = e.project ?: return
    fun notify(text: String, type: NotificationType) {
      NotificationGroupManager.getInstance()
        .getNotificationGroup("Harbor Agents")
        .createNotification(text, type)
        .notify(project)
    }

    val manifest = HarborDesktopPayload.load()
    if (manifest == null) {
      notify(
        "Harbor Desktop: в этом плагине нет payload Desktop. Установите сборку для вашей " +
          "платформы (harbor-agents-…-win-x64.zip).",
        NotificationType.WARNING,
      )
      return
    }
    val current = HarborDesktopPayload.currentPlatform()
    if (manifest.platform != current) {
      notify(
        "Harbor Desktop: payload собран для ${manifest.platform}, а эта платформа — $current.",
        NotificationType.ERROR,
      )
      return
    }

    val projectDir = project.basePath
    var installRoot: File? = null
    var alreadyDeployed = false
    var launchedTarget: File? = null
    object : Task.Backgroundable(project, "Harbor Desktop ${manifest.desktopVersion}", false) {
      override fun run(indicator: ProgressIndicator) {
        indicator.isIndeterminate = true
        val result = HarborDesktopDeployer.deploy(manifest) { message -> indicator.text = message }
        installRoot = result.installRoot
        alreadyDeployed = result.alreadyDeployed
        launchedTarget = HarborDesktopLauncher.launch(result.installRoot, projectDir)
      }

      override fun onSuccess() {
        val prefix = if (alreadyDeployed) {
          "Harbor Desktop ${manifest.desktopVersion} уже развёрнут"
        } else {
          "Harbor Desktop ${manifest.desktopVersion} развёрнут и запущен"
        }
        val where = installRoot?.absolutePath ?: launchedTarget?.absolutePath.orEmpty()
        notify("$prefix: $where", NotificationType.INFORMATION)
      }

      override fun onThrowable(error: Throwable) {
        notify("Harbor Desktop: ${error.message ?: error.toString()}", NotificationType.ERROR)
      }
    }.queue()
  }
}
