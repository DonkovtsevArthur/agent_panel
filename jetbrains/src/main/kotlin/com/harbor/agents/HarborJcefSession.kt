package com.harbor.agents

import com.google.gson.JsonObject
import com.intellij.openapi.Disposable
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.ui.jcef.JBCefBrowser
import java.awt.BorderLayout
import javax.swing.JComponent
import javax.swing.JPanel
import javax.swing.SwingUtilities

/**
 * Thin Kotlin shell: localhost HTTP serves the real VS Code `media/` UI,
 * JCEF loads it, JSQuery ↔ sidecar.
 *
 * Do **not** use `file://` (remote JCEF breaks JSQuery) or multi-MB `loadHTML`.
 */
class HarborJcefSession(
  private val project: Project,
  private val parent: JPanel,
  private val parentDisposable: Disposable,
  private val onStatus: (String) -> Unit,
) : Disposable, HarborWebSession {
  private val log = Logger.getInstance(HarborJcefSession::class.java)
  private val browser: JBCefBrowser =
    JBCefBrowser.createBuilder()
      .setOffScreenRendering(true)
      .build()
  private val vfsRefresh = HarborVfsRefreshService(project)
  private val sidecar = HarborProjectService.getInstance(project).getOrCreateSidecar()
  private val uiRoot = HarborUiServer.materializeRoot()
  private val uiServer = HarborUiServer(uiRoot)
  private val hostBridge =
    HarborHostBridge(
      project,
      browser,
      sidecar,
      vfsRefresh,
      onCloseSettings = {
        SwingUtilities.invokeLater { openChatSurface() }
      },
      onShowSettings = {
        SwingUtilities.invokeLater { openSettingsSurface() }
      },
      onPageLoaded = {
        SwingUtilities.invokeLater { reapplySettingsSurfaceIfOpen() }
      },
    )
  @Volatile private var settingsOpen: Boolean = false

  init {
    Disposer.register(parentDisposable, this)
    Disposer.register(this, browser)
    Disposer.register(this, hostBridge)
    parent.add(browser.component, BorderLayout.CENTER)
    HarborJcefFocus.install(browser)
    HarborJcefScaleFix.install(browser, this)
    HarborJcefChrome.install(browser)
    installCopyKeys()
    HarborFileDrop.install(
      browser.component,
      onAttachments = { attachments ->
        HarborAttachmentStore.remember(attachments)
        hostBridge.postToWebview(
          HarborFileDrop.attachmentsJson(attachments),
          forceRepaint = true,
        )
      },
      onDragActive = { active ->
        val script =
          if (active) {
            """
            (function(){
              try {
                var c = document.getElementById('composer');
                if (c) c.classList.add('is-drop-target');
                var h = document.getElementById('composerDropHint');
                if (h) h.hidden = false;
              } catch (e) {}
            })();
            """.trimIndent()
          } else {
            """
            (function(){
              try {
                var c = document.getElementById('composer');
                if (c) c.classList.remove('is-drop-target');
                var h = document.getElementById('composerDropHint');
                if (h) h.hidden = true;
              } catch (e) {}
            })();
            """.trimIndent()
          }
        javax.swing.SwingUtilities.invokeLater {
          try {
            browser.cefBrowser.executeJavaScript(script, browser.cefBrowser.url, 0)
          } catch (_: Throwable) {
          }
        }
      },
    )
    loadHarborUi()
    onStatus("")
    // Cold-start handshake is lossy in OSR: a dropped executeJavaScript can
    // take out the bridge injection or the initial state push (the panel then
    // stays blank — every screen starts hidden until `init`). Retry idempotently
    // until the panel acks `initApplied`; attempts are spaced wider than the
    // 1500 ms ready-dedupe windows on both sides.
    for (delayMs in listOf(800, 2500, 5000)) {
      javax.swing.Timer(delayMs) {
        if (!hostBridge.isInitAcked()) {
          hostBridge.injectBridge()
          hostBridge.requestReady(surface = "panel")
        }
        if (delayMs == 800) {
          focusBrowser()
          HarborJcefFocus.install(browser)
        }
      }.also {
        it.isRepeats = false
        it.start()
      }
    }
  }

  fun component(): JComponent = browser.component

  /**
   * IDE Copy (Ctrl/Cmd+C) often never reaches JCEF for non-editable selection.
   * Webview context-menu Copy works; bridge the keyboard path to the same handler.
   */
  private fun installCopyKeys() {
    val listener = java.awt.event.ActionListener {
      try {
        hostBridge.postToWebview("""{"type":"copySelection"}""", forceRepaint = true)
      } catch (_: Throwable) {
      }
    }
    val masks = listOf(java.awt.event.InputEvent.CTRL_DOWN_MASK, java.awt.event.InputEvent.META_DOWN_MASK)
    for (target in listOf(browser.component, browser.cefBrowser.uiComponent)) {
      val jTarget = target as? javax.swing.JComponent ?: continue
      try {
        jTarget.isFocusable = true
        for (mask in masks) {
          val stroke = javax.swing.KeyStroke.getKeyStroke(java.awt.event.KeyEvent.VK_C, mask)
          jTarget.registerKeyboardAction(
            listener,
            stroke,
            javax.swing.JComponent.WHEN_ANCESTOR_OF_FOCUSED_COMPONENT,
          )
        }
      } catch (_: Throwable) {
      }
    }
  }

  override fun openSettingsSurface(): Boolean {
    settingsOpen = true
    focusBrowser()
    val msg = JsonObject()
    msg.addProperty("type", "showSettings")
    sidecar.request("webview.handle", msg) { }
    hostBridge.injectSettingsChrome()
    // A dropped executeJavaScript (page still committing, OSR hiccup) would
    // otherwise make the click silently do nothing — retry idempotently.
    scheduleSettingsChromeRetry(700)
    scheduleSettingsChromeRetry(2200)
    return true
  }

  private fun scheduleSettingsChromeRetry(delayMs: Int) {
    javax.swing.Timer(delayMs) {
      try {
        if (settingsOpen) {
          hostBridge.injectSettingsChrome()
        }
      } catch (_: Throwable) {
      }
    }.also {
      it.isRepeats = false
      it.start()
    }
  }

  override fun openSettingsModal(): Boolean = openSettingsSurface()

  override fun closeSettingsModal() {
    openChatSurface()
  }

  override fun openChatSurface() {
    settingsOpen = false
    focusBrowser()
    hostBridge.removeSettingsChrome()
    hostBridge.requestReady(surface = "panel")
  }

  /**
   * Cold-start race: the user may click Settings before the initial JCEF page
   * load commits — that inject ran against an empty document and did nothing.
   * Once the page is up, re-apply the settings surface so the click is not lost.
   */
  private fun reapplySettingsSurfaceIfOpen() {
    if (!settingsOpen) return
    try {
      hostBridge.injectSettingsChrome()
    } catch (t: Throwable) {
      log.warn("Harbor settings re-apply after page load failed", t)
    }
  }

  override fun postToWebview(json: String, forceRepaint: Boolean) {
    hostBridge.postToWebview(json, forceRepaint = forceRepaint)
  }

  private fun loadHarborUi() {
    try {
      HarborWebviewHtml.materialize(project, uiRoot, surface = "panel")
      val url = uiServer.start()
      browser.loadURL(url)
      log.info("Harbor Agents webview loadURL $url (VS Code media via localhost)")
    } catch (t: Throwable) {
      log.warn("Harbor UI load failed", t)
      onStatus("Harbor UI load failed: ${t.message}")
    }
  }

  private fun focusBrowser() {
    SwingUtilities.invokeLater {
      try {
        browser.component.isFocusable = true
        browser.component.requestFocusInWindow()
        browser.cefBrowser.uiComponent.isFocusable = true
        browser.cefBrowser.uiComponent.requestFocusInWindow()
        browser.cefBrowser.setFocus(true)
      } catch (t: Throwable) {
        log.warn("focusBrowser failed", t)
      }
    }
  }

  override fun dispose() {
    try {
      uiServer.close()
    } catch (_: Throwable) {
    }
    try {
      parent.remove(browser.component)
    } catch (_: Throwable) {
    }
  }

  companion object {
    @JvmStatic
    fun tryCreate(
      project: Project,
      parent: JPanel,
      parentDisposable: Disposable,
      onStatus: HarborStatusSink,
    ): HarborWebSession? {
      return try {
        if (!HarborJcef.isSupported()) return null
        Class.forName("com.intellij.ui.jcef.JBCefBrowser")
        HarborJcefSession(project, parent, parentDisposable) { onStatus.setStatus(it) }
      } catch (t: Throwable) {
        Logger.getInstance(HarborJcefSession::class.java)
          .warn("HarborJcefSession.tryCreate failed", t)
        null
      }
    }
  }
}
