package com.harbor.agents.actions

import com.harbor.agents.HarborDesktopWebServer
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent

/**
 * Открывает Harbor Desktop в системном браузере (без exe — для корп ноутов
 * с блокировкой неподписанных бинарников).
 */
class OpenDesktopWebAction : AnAction() {
  override fun actionPerformed(e: AnActionEvent) {
    val project = e.project ?: return
    try {
      HarborDesktopWebServer.open(project)
    } catch (error: Throwable) {
      NotificationGroupManager.getInstance()
        .getNotificationGroup("Harbor Agents")
        .createNotification(
          "Harbor Desktop (браузер): ${error.message ?: error.toString()}",
          NotificationType.ERROR,
        )
        .notify(project)
    }
  }
}
