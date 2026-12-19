package com.harbor.agents

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.ide.BrowserUtil
import com.intellij.ide.actions.RevealFileAction
import com.intellij.ide.projectView.ProjectView
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.fileChooser.FileChooser
import com.intellij.openapi.fileChooser.FileChooserDescriptor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.ide.CopyPasteManager
import com.intellij.openapi.project.DumbService
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.wm.ToolWindowManager
import com.intellij.psi.PsiManager
import com.intellij.psi.search.FilenameIndex
import com.intellij.psi.search.GlobalSearchScope
import com.intellij.ui.SimpleListCellRenderer
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import java.awt.Desktop
import java.awt.datatransfer.StringSelection
import java.io.File
import java.util.UUID
import java.util.Base64
/**
 * Bridges JCEF `window.__harborHost.postMessage` ↔ Kotlin ↔ Node sidecar.
 */
class HarborHostBridge(
  private val project: Project,
  private val browser: JBCefBrowser,
  private val sidecar: HarborSidecarProcess,
  private val vfsRefresh: HarborVfsRefreshService,
  private val onCloseSettings: (() -> Unit)? = null,
  private val onShowSettings: (() -> Unit)? = null,
  /** Fired each time the webview finishes a page load (initial + navigations). */
  private val onPageLoaded: (() -> Unit)? = null,
) : Disposable {
  private val log = Logger.getInstance(HarborHostBridge::class.java)
  private val gson = Gson()
  private val jsQuery: JBCefJSQuery = JBCefJSQuery.create(browser as JBCefBrowserBase)
  private var removeListener: (() -> Unit)? = null
  @Volatile private var lastReadyAt = 0L
  @Volatile private var lastReadySurface = ""
  /** Panel acked `initApplied` — the cold-start ready retries can stop. */
  @Volatile private var initAcked = false

  fun isInitAcked(): Boolean = initAcked

  init {
    jsQuery.addHandler { payload ->
      try {
        handleWebviewMessage(payload)
      } catch (t: Throwable) {
        log.warn("Harbor host bridge error", t)
      }
      null
    }

    browser.jbCefClient.addLoadHandler(object : org.cef.handler.CefLoadHandlerAdapter() {
      override fun onLoadingStateChange(
        browser: org.cef.browser.CefBrowser?,
        isLoading: Boolean,
        canGoBack: Boolean,
        canGoForward: Boolean,
      ) {
        if (isLoading) {
          // New page load — the panel must ack the initial state again.
          initAcked = false
        } else {
          injectBridge()
          onPageLoaded?.invoke()
        }
      }
    }, browser.cefBrowser)

    removeListener = sidecar.addNotificationListener { method, params ->
      // Diagnostic: confirm turn-lifecycle notifications reach the host.
      // Grep the IDE log for "Harbor sidecar→host" — expect status →
      // assistantDone → idle per turn (and agentsList with runState changes).
      if (method == "hostToWebview" && params != null) {
        val inner = params.get("type")?.asString ?: ""
        if (inner == "status" || inner == "step" || inner == "assistantDone" ||
          inner == "runFinished" || inner == "runFailed" || inner == "idle" ||
          inner == "stopped" || inner == "agentsList"
        ) {
          log.info("Harbor sidecar→host hostToWebview type=$inner")
        }
      } else if (method.startsWith("turn.")) {
        // Raw core events — if these appear instead of hostToWebview, the
        // bundled sidecar is stale (emits turn.* instead of hostToWebview).
        log.warn("Harbor sidecar→host raw $method (expected hostToWebview)")
      }
      when (method) {
        "hostToWebview" -> {
          postToWebview(gson.toJson(params))
          // Force JCEF repaint after agent abort so the panel does not
          // stay frozen in OSR mode with stale content.
          val inner = params?.get("type")?.asString ?: ""
          if (inner == "stopped" || inner == "idle") {
            scheduleBrowserRepaint()
          }
        }
        "host.openExternal" -> {
          var url = params?.get("url")?.asString?.trim().orEmpty()
          if (url.startsWith("file://https://", ignoreCase = true) ||
            url.startsWith("file://http://", ignoreCase = true)
          ) {
            url = url.replaceFirst(Regex("^file:/+", RegexOption.IGNORE_CASE), "")
          }
          if (url.startsWith("http://", ignoreCase = true) ||
            url.startsWith("https://", ignoreCase = true)
          ) {
            ApplicationManager.getApplication().invokeLater {
              BrowserUtil.browse(url)
            }
          }
        }
        "host.requestToolApproval" -> {
          val requestId = params?.get("requestId")?.asString.orEmpty()
          val toolName = params?.get("toolName")?.asString ?: "tool"
          val preview = params?.get("preview")?.asString.orEmpty()
          ApplicationManager.getApplication().invokeLater {
            val message = buildString {
              append("Allow Harbor Agents to run $toolName?")
              if (preview.isNotBlank()) {
                append("\n\n")
                append(preview.take(400))
              }
            }
            val answer = Messages.showYesNoDialog(
              project,
              message,
              "Harbor Agents",
              Messages.getWarningIcon(),
            )
            val obj = JsonObject().apply {
              addProperty("type", "toolApprovalResult")
              addProperty("requestId", requestId)
              addProperty("approved", answer == Messages.YES)
            }
            sidecar.request("webview.handle", obj) { _ -> }
          }
        }
        "host.ideRequest" -> {
          // code_nav / rename_symbol from the sidecar → PSI (HarborCodeNav).
          HarborCodeNav.handleAsync(project, sidecar, params)
        }
        "vfs.refresh" -> {
          val paths = params?.getAsJsonArray("paths")?.mapNotNull { it.asString } ?: emptyList()
          vfsRefresh.refresh(paths)
        }
        "turn.review" -> {
          val paths = mutableListOf<String>()
          params?.getAsJsonArray("paths")?.forEach { paths.add(it.asString) }
          params?.getAsJsonArray("edits")?.forEach { el ->
            if (el.isJsonObject) {
              el.asJsonObject.get("path")?.asString?.let { paths.add(it) }
            }
          }
          if (paths.isNotEmpty()) {
            vfsRefresh.refresh(paths)
          }
          if (params != null) {
            postToWebview(gson.toJson(params))
          }
        }
        "turn.delta" -> {
          val text = params?.get("text")?.asString
          if (text != null) {
            postToWebview(gson.toJson(mapOf("type" to "assistantDelta", "text" to text)))
          }
        }
        "turn.idle" -> postToWebview("""{"type":"idle"}""")
        "turn.failed" -> {
          val message = params?.get("error")?.asString ?: "Turn failed"
          postToWebview(gson.toJson(mapOf("type" to "runFailed", "message" to message)))
        }
        else -> {
          if (method.startsWith("turn.")) {
            val obj = JsonObject()
            obj.addProperty("type", method)
            if (params != null) obj.add("params", params)
            postToWebview(gson.toJson(obj))
          }
        }
      }
    }
  }

  /**
   * Installs the JSQuery bridge (`__harborPostToIde`) and flushes the page's
   * pending send queue. Idempotent — `HarborJcefSession` re-runs it on the
   * cold-start handshake retries (a dropped executeJavaScript must not leave
   * the page without a bridge).
   */
  internal fun injectBridge() {
    val inject = """
      (function() {
        window.__harborPostToIde = function(json) {
          ${jsQuery.inject("json")}
        };
        if (window.__harborFlushQueue) window.__harborFlushQueue();
        if (window.__harborSendReady) window.__harborSendReady();
        console.log('[harbor] JSQuery bridge ready');
      })();
    """.trimIndent()
    log.info("Harbor inject JSQuery bridge url=${browser.cefBrowser.url}")
    browser.cefBrowser.executeJavaScript(inject, browser.cefBrowser.url, 0)
  }

  /**
   * Settings in the **same** tool-window webview, using the same `data-surface=settings`
   * CSS path as VS Code (no absolute overlays / second browser).
   */
  fun injectSettingsChrome() {
    val themeJson = gson.toJson(HarborThemeCss.rootVariables())
    val script = """
      (function() {
        var theme = document.getElementById('harbor-jb-theme');
        if (!theme) {
          theme = document.createElement('style');
          theme.id = 'harbor-jb-theme';
          // CSP: a created <style> needs the page nonce (same trick as panel.js)
          var tagged = document.querySelector('style[nonce],script[nonce]');
          if (tagged && tagged.nonce) theme.setAttribute('nonce', tagged.nonce);
          document.head.appendChild(theme);
        }
        theme.textContent = $themeJson;

        document.documentElement.setAttribute('data-surface', 'settings');
        document.documentElement.setAttribute('data-harbor-host', 'jetbrains');

        document.querySelectorAll(
          '.model-menu, .composer-plus-menu, .mention-menu, .settings-modal, .settings-model-tip, .copy-toast'
        ).forEach(function (el) { el.hidden = true; });

        var shell = document.getElementById('workspaceShell');
        if (shell) shell.hidden = true;
        var archive = document.getElementById('archiveScreen');
        if (archive) archive.hidden = true;
        var chat = document.getElementById('chatScreen');
        if (chat) chat.hidden = true;
        var agents = document.getElementById('agentsScreen');
        if (agents) agents.hidden = true;

        var settings = document.getElementById('settingsScreen');
        if (settings) {
          settings.hidden = false;
          settings.style.cssText = '';
        }

        if (settings && !document.getElementById('harborSettingsChrome')) {
          var chrome = document.createElement('div');
          chrome.id = 'harborSettingsChrome';
          chrome.setAttribute('role', 'banner');
          var back = document.createElement('button');
          back.type = 'button';
          back.id = 'harborCloseSettings';
          back.className = 'icon-btn';
          back.title = 'Close settings';
          back.setAttribute('aria-label', 'Close settings');
          back.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>';
          back.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            window.__harborHost.postMessage({ type: 'closeSettings' });
          });
          var title = document.createElement('div');
          title.textContent = 'Settings';
          title.style.cssText = 'font-weight:600;flex:1;font-size:13px';
          chrome.appendChild(back);
          chrome.appendChild(title);
          settings.insertBefore(chrome, settings.firstChild);
        }

        window.dispatchEvent(new MessageEvent('message', {
          data: { type: 'showSettings' }
        }));
      })();
    """.trimIndent()
    ApplicationManager.getApplication().invokeLater {
      // Empty url (page not committed yet) makes CEF reject the script.
      val scriptUrl = browser.cefBrowser.url.ifBlank { "about:blank" }
      browser.cefBrowser.executeJavaScript(script, scriptUrl, 0)
      // OSR may drop the frame after a host-driven DOM swap (no user input in
      // the browser to force a paint) — nudge it, same as postToWebview.
      scheduleBrowserRepaint()
    }
  }

  fun removeSettingsChrome() {
    val script = """
      (function() {
        document.documentElement.setAttribute('data-surface', 'panel');
        var chrome = document.getElementById('harborSettingsChrome');
        if (chrome) chrome.remove();
        var settings = document.getElementById('settingsScreen');
        if (settings) {
          settings.hidden = true;
          settings.style.cssText = '';
        }
        var shell = document.getElementById('workspaceShell');
        if (shell) shell.hidden = false;
      })();
    """.trimIndent()
    ApplicationManager.getApplication().invokeLater {
      browser.cefBrowser.executeJavaScript(script, browser.cefBrowser.url, 0)
      scheduleBrowserRepaint()
    }
  }

  /**
   * Extra nav binding in capture phase.
   */
  fun bindSettingsNavClicks() {
    val script = """
      (function() {
        var nav = document.getElementById('settingsNav');
        if (!nav || nav.dataset.harborNavBound === '1') return;
        nav.dataset.harborNavBound = '1';
        function activate(cat) {
          if (!cat) return;
          nav.querySelectorAll('.settings-nav-item').forEach(function(btn) {
            btn.classList.toggle('is-active', btn.getAttribute('data-settings-cat') === cat);
          });
          document.querySelectorAll('[data-settings-panel]').forEach(function(panel) {
            panel.hidden = panel.getAttribute('data-settings-panel') !== cat;
          });
          var body = document.getElementById('settingsBody');
          if (body) body.scrollTop = 0;
        }
        function onPointer(e) {
          var t = e.target;
          if (!t || !t.closest) return;
          var btn = t.closest('.settings-nav-item');
          if (!btn || !nav.contains(btn)) return;
          var cat = btn.getAttribute('data-settings-cat');
          if (!cat) return;
          e.preventDefault();
          e.stopPropagation();
          activate(cat);
        }
        nav.addEventListener('pointerdown', onPointer, true);
        nav.addEventListener('click', onPointer, true);
      })();
    """.trimIndent()
    ApplicationManager.getApplication().invokeLater {
      browser.cefBrowser.executeJavaScript(script, browser.cefBrowser.url, 0)
    }
  }

  /** Ensure + Model / + Provider stay above any layout layer. */
  fun bindSettingsActionClicks() {
    val script = """
      (function() {
        ['addModelBtn', 'addProviderBtn'].forEach(function (id) {
          var el = document.getElementById(id);
          if (!el) return;
          el.style.pointerEvents = 'auto';
          el.style.cursor = 'pointer';
          el.style.position = 'relative';
          el.style.zIndex = '5';
        });
      })();
    """.trimIndent()
    ApplicationManager.getApplication().invokeLater {
      browser.cefBrowser.executeJavaScript(script, browser.cefBrowser.url, 0)
    }
  }

  /** Ask the webview to re-send ready (after sidecar comes up). Debounced. */
  fun requestReady(surface: String = "panel") {
    val now = System.currentTimeMillis()
    if (surface == lastReadySurface && now - lastReadyAt < 1500) {
      return
    }
    lastReadyAt = now
    lastReadySurface = surface
    val script = """
      (function() {
        if (window.__harborHost) {
          window.__harborHost.postMessage({ type: 'ready', surface: '$surface' });
        } else if (window.__harborSendReady) {
          window.__harborSendReady();
        }
      })();
    """.trimIndent()
    ApplicationManager.getApplication().invokeLater {
      browser.cefBrowser.executeJavaScript(script, browser.cefBrowser.url, 0)
      if (surface == "settings") {
        bindSettingsNavClicks()
      }
    }
  }

  private fun handleWebviewMessage(payload: String) {
    val el = JsonParser.parseString(payload)
    if (!el.isJsonObject) return
    val obj = el.asJsonObject
    val type = obj.get("type")?.asString ?: return
    if (type == "initApplied") {
      // Panel rendered the initial state — stop the cold-start ready retries.
      initAcked = true
      log.info("Harbor webview→host type=initApplied")
      return
    }
    if (type == "ready" || type == "send" || type == "stop" || type == "newAgent" ||
      type == "showSettings" || type == "deleteAgent" || type == "archiveAgent" ||
      type == "restoreAgent" || type == "deleteAllArchived" ||
      type == "deleteBranch" || type == "branchFromMessage" || type == "switchBranch"
    ) {
      log.info("Harbor webview→host type=$type")
    }

    when (type) {
      "openExternal" -> {
        val url = obj.get("url")?.asString ?: return
        BrowserUtil.browse(url)
      }
      "openFile", "openFileDiff" -> {
        // JCEF JSQuery runs off the EDT; FileEditorManager.openFile asserts EDT.
        val raw = obj.get("path")?.asString ?: return
        // Plan card chips carry `path:line` (1-based) — jump to that line.
        val lineEl = obj.get("line")
        val line =
          if (lineEl != null && lineEl.isJsonPrimitive && lineEl.asJsonPrimitive.isNumber) lineEl.asInt
          else 0
        ApplicationManager.getApplication().invokeLater {
          val vf = resolvePanelFile(raw)
          if (vf != null) {
            if (line > 0 && type == "openFile") {
              OpenFileDescriptor(project, vf, line - 1, 0).navigate(true)
            } else {
              FileEditorManager.getInstance(project).openFile(vf, true)
            }
          } else {
            openAbbreviatedFile(raw)
          }
        }
      }
      "skillsOpenPath" -> {
        val raw = obj.get("path")?.asString ?: return
        ApplicationManager.getApplication().invokeLater {
          openSkillsPath(raw)
        }
      }
      "skillsPickDirectory" -> {
        ApplicationManager.getApplication().invokeLater {
          val descriptor =
            FileChooserDescriptor(
              /* chooseFiles = */ false,
              /* chooseFolders = */ true,
              /* chooseJars = */ false,
              /* chooseJarsAsFiles = */ false,
              /* chooseJarContents = */ false,
              /* chooseMultiple = */ false,
            ).withTitle("Add skills folder")
          val chosen = FileChooser.chooseFiles(descriptor, project, null)
          val folder = chosen.firstOrNull() ?: return@invokeLater
          sidecar.request(
            "webview.handle",
            gson.toJsonTree(
              mapOf(
                "type" to "skillsAddDirectory",
                "path" to folder.path,
              )
            ),
          ) { _ -> }
        }
      }
      "copyText" -> {
        val text = obj.get("text")?.asString ?: return
        ApplicationManager.getApplication().invokeLater {
          CopyPasteManager.getInstance().setContents(StringSelection(text))
          postToWebview("""{"type":"copied"}""")
        }
      }
      "requestClipboardText" -> {
        val requestId = obj.get("requestId")?.asString.orEmpty()
        ApplicationManager.getApplication().invokeLater {
          val text = HarborClipboard.readText()
          postToWebview(
            gson.toJson(
              mapOf(
                "type" to "clipboardText",
                "requestId" to requestId,
                "text" to text,
              )
            ),
            forceRepaint = true,
          )
        }
      }
      "requestClipboardImage" -> {
        ApplicationManager.getApplication().executeOnPooledThread {
          val attachments = HarborClipboard.readClipboardAttachments()
          if (attachments.isNotEmpty()) {
            HarborAttachmentStore.remember(attachments)
            postToWebview(
              gson.toJson(
                mapOf(
                  "type" to "attachmentsAdded",
                  "attachments" to attachments,
                )
              ),
              forceRepaint = true,
            )
          }
          // Webview falls back to images decoded from the paste event when
          // the host found nothing.
          postToWebview(
            gson.toJson(
              mapOf(
                "type" to "clipboardImageResult",
                "found" to attachments.isNotEmpty(),
              )
            )
          )
        }
      }
      "attachFiles" -> {
        // Webview-decoded files (paste / drop without a path). The sidecar has
        // no handler for this — answer from the host like the VS Code shell.
        val files = obj.getAsJsonArray("files") ?: return
        val attachments = files.mapNotNull { el ->
          if (el.isJsonObject) HarborClipboard.fromWebviewFile(el.asJsonObject) else null
        }
        if (attachments.size < files.size()) {
          log.warn("Harbor attachFiles: ${files.size() - attachments.size} file(s) skipped (no data)")
        }
        if (attachments.isEmpty()) return
        HarborAttachmentStore.remember(attachments)
        postToWebview(HarborFileDrop.attachmentsJson(attachments), forceRepaint = true)
      }
      "uiRepaint" -> scheduleBrowserRepaint()
      "jcefChrome" -> {
        val cursor = obj.get("cursor")?.asString.orEmpty()
        val title = obj.get("title")?.asString.orEmpty()
        val xEl = obj.get("x")
        val yEl = obj.get("y")
        val x = if (xEl != null && xEl.isJsonPrimitive) xEl.asInt else null
        val y = if (yEl != null && yEl.isJsonPrimitive) yEl.asInt else null
        HarborJcefChrome.applyFromWebview(browser, cursor, title, x, y)
      }
      "openPlanMarkdown" -> {
        val text = obj.get("text")?.asString ?: return
        val reveal = obj.get("reveal")?.asString ?: "editor"
        val keepExisting = obj.get("keepExisting")?.asBoolean == true
        ApplicationManager.getApplication().executeOnPooledThread {
          HarborPlan.writeAndOpen(project, text, reveal, keepExisting)
        }
      }
      "requestLivePlanStatus" -> {
        // Plan card «Edited in editor»: current Plan.md text, no Build.
        ApplicationManager.getApplication().executeOnPooledThread {
          val live = HarborPlan.readLive(project)
          ApplicationManager.getApplication().invokeLater {
            postToWebview(
              gson.toJson(
                mapOf(
                  "type" to "livePlanStatus",
                  "text" to live,
                )
              )
            )
          }
        }
      }
      "requestLivePlanForBuild" -> {
        val requestId = obj.get("requestId")?.asString.orEmpty()
        val fallback = HarborPlan.stripWrapper(obj.get("fallbackText")?.asString)
        ApplicationManager.getApplication().executeOnPooledThread {
          val live = HarborPlan.readLive(project)
          val text = live.ifBlank { fallback }
          ApplicationManager.getApplication().invokeLater {
            postToWebview(
              gson.toJson(
                mapOf(
                  "type" to "livePlanForBuild",
                  "requestId" to requestId,
                  "text" to text,
                )
              )
            )
          }
        }
      }
      "pickAttachments" -> {
        val imagesOnly = obj.get("imagesOnly")?.asBoolean == true
        ApplicationManager.getApplication().invokeLater {
          pickAttachments(imagesOnly)
        }
      }
      "attachUris" -> {
        ApplicationManager.getApplication().executeOnPooledThread {
          val uris = obj.getAsJsonArray("uris") ?: return@executeOnPooledThread
          val attachments = mutableListOf<Map<String, Any>>()
          for (el in uris) {
            val raw = el.asString?.trim().orEmpty()
            if (raw.isEmpty()) continue
            val path =
              when {
                raw.startsWith("file://") ->
                  try {
                    java.net.URI(raw).path
                  } catch (_: Throwable) {
                    raw.removePrefix("file://")
                  }
                else -> raw
              }
            val file = File(path)
            if (!file.isFile) continue
            HarborClipboard.encodeAnyFile(file)?.let { attachments.add(it) }
            if (attachments.size >= 8) break
          }
          if (attachments.isEmpty()) return@executeOnPooledThread
          HarborAttachmentStore.remember(attachments)
          ApplicationManager.getApplication().invokeLater {
            postToWebview(
              HarborFileDrop.attachmentsJson(attachments),
              forceRepaint = true,
            )
          }
        }
      }
      "openScm" -> {
        ApplicationManager.getApplication().invokeLater {
          ToolWindowManager.getInstance(project).getToolWindow("Commit")?.show()
        }
      }
      "deleteAgent", "deleteAllArchived", "deleteBranch" -> {
        ApplicationManager.getApplication().invokeLater {
          val title = "Harbor Agents"
          val message =
            when (type) {
              "deleteAllArchived" -> "Delete all archived agents permanently?"
              "deleteBranch" -> "Delete this branch permanently?"
              else -> "Delete this agent permanently?"
            }
          val answer = Messages.showYesNoDialog(
            project,
            message,
            title,
            Messages.getWarningIcon(),
          )
          if (answer == Messages.YES) {
            sidecar.request("webview.handle", obj) { _ -> }
          }
        }
      }
      "showSettings" -> {
        ApplicationManager.getApplication().invokeLater {
          val custom = onShowSettings
          if (custom != null) {
            custom.invoke()
          } else {
            HarborSettings.open(project)
          }
        }
      }
      "closeSettings" -> {
        ApplicationManager.getApplication().invokeLater {
          val custom = onCloseSettings
          if (custom != null) {
            custom.invoke()
          } else {
            HarborSettings.close(project)
          }
        }
      }
      "commitAndPush" -> {
        // Commit + push runs in the sidecar's headless host (same flow as VS Code:
        // live hook output in the status line, push in the background).
        sidecar.request("webview.handle", obj) { _ ->
          ApplicationManager.getApplication().invokeLater {
            vfsRefresh.refresh(emptyList())
          }
        }
      }
      "send", "regenerate", "editUserMessage" -> {
        try {
          obj.add("ideContext", HarborIdeContext.toJson(project))
        } catch (t: Throwable) {
          log.warn("Harbor ideContext snapshot failed", t)
        }
        if (type == "send" || type == "editUserMessage") {
          HarborAttachmentStore.hydrateSend(obj)
        }
        sidecar.request("webview.handle", obj) { _ -> }
      }
      else -> {
        sidecar.request("webview.handle", obj) { _ -> }
      }
    }
  }

  /**
   * VFS file for a panel link path: absolute, or relative to the project root.
   * Retries once with sentence punctuation trimmed — old panel builds glued a
   * trailing dot/comma into the link ("…see foo.ts.").
   */
  private fun resolvePanelFile(raw: String): VirtualFile? {
    val lfs = LocalFileSystem.getInstance()
    val base = project.basePath

    fun find(path: String): VirtualFile? {
      val io = File(path)
      val resolved =
        if (io.isAbsolute) io
        else if (!base.isNullOrBlank()) File(base, path)
        else io
      return lfs.refreshAndFindFileByIoFile(resolved) ?: lfs.findFileByIoFile(resolved)
    }

    find(raw)?.let { return it }
    val trimmed = raw.trimEnd('.', ',', ';', ':', '!', '?', ')', ']')
    if (trimmed != raw && trimmed.isNotEmpty()) {
      return find(trimmed)
    }
    return null
  }

  /**
   * Fuzzy open for model-abbreviated file links: the chat model sometimes
   * shortens a path with a literal `...`/`…` segment (`root/.../lib/foo.ts`),
   * which is not a real directory. Resolve by filename index over the suffix
   * after the ellipsis: one match opens directly, several ask via popup, none
   * warns. Non-abbreviated paths stay silent (previous behavior).
   */
  private fun openAbbreviatedFile(raw: String) {
    val suffix = abbreviatedSuffix(raw) ?: return
    ApplicationManager.getApplication().invokeLater {
      DumbService.getInstance(project).runWhenSmart {
        val scope = GlobalSearchScope.projectScope(project)
        val matches =
          FilenameIndex.getVirtualFilesByName(
              project,
              suffix.substringAfterLast('/'),
              scope
            )
            .filter { it.path.endsWith(suffix) }
            .sortedBy { it.path.length }
            .toList()
        when {
          matches.isEmpty() ->
            harborNotify("File not found: $raw", NotificationType.WARNING)
          matches.size == 1 ->
            FileEditorManager.getInstance(project).openFile(matches.first(), true)
          else -> {
            val base = project.basePath
            JBPopupFactory.getInstance()
              .createPopupChooserBuilder(matches)
              .setTitle("Open file")
              .setRenderer(
                SimpleListCellRenderer.create { _, value, _ ->
                  val rel = base?.let { value.path.removePrefix("$it/") } ?: value.path
                  "${value.name} — $rel"
                }
              )
              .setItemChosenCallback { vf ->
                FileEditorManager.getInstance(project).openFile(vf, true)
              }
              .createPopup()
              .showInFocusCenter()
          }
        }
      }
    }
  }

  /** Suffix after the last `...`/`…` segment of an abbreviated path, or null when the path is not abbreviated. */
  private fun abbreviatedSuffix(rawPath: String): String? {
    val parts = rawPath.replace('\\', '/').split('/')
    var index = -1
    for (i in parts.indices.reversed()) {
      if (isEllipsisSegment(parts[i])) {
        index = i
        break
      }
    }
    if (index < 0 || index == parts.lastIndex) {
      return null
    }
    return parts.subList(index + 1, parts.size)
      .joinToString("/")
      .trimEnd('.', ',', ';', ':', '!', '?', ')', ']')
      .ifBlank { null }
  }

  /** A path segment made only of dots (3+) or typographic ellipses; `..` (parent dir) is a real segment. */
  private fun isEllipsisSegment(segment: String): Boolean {
    var dots = 0
    var ellipses = 0
    for (ch in segment) {
      when (ch) {
        '.' -> dots++
        '…' -> ellipses++
        else -> return false
      }
    }
    return dots >= 3 || ellipses >= 1
  }

  private fun harborNotify(text: String, type: NotificationType) {
    NotificationGroupManager.getInstance()
      .getNotificationGroup("Harbor Agents")
      .createNotification(text, type)
      .notify(project)
  }

  /**
   * Open a skill file in the editor, or reveal a skills folder in Finder /
   * Project view. Harbor skill roots are directories (no SKILL.md at the root),
   * so FileEditorManager alone is not enough.
   */
  private fun openSkillsPath(raw: String) {
    val path = raw.trim()
    if (path.isEmpty()) {
      return
    }
    val base = project.basePath
    val io = File(path)
    val resolved =
      if (io.isAbsolute) io
      else if (!base.isNullOrBlank()) File(base, path)
      else io
    try {
      if (!resolved.exists()) {
        if (resolved.name.equals("SKILL.md", ignoreCase = true)) {
          resolved.parentFile?.mkdirs()
        } else {
          resolved.mkdirs()
        }
      }
    } catch (e: Exception) {
      log.warn("Harbor skillsOpenPath mkdir failed: ${resolved.path}", e)
    }
    val lfs = LocalFileSystem.getInstance()
    val vf =
      lfs.refreshAndFindFileByIoFile(resolved)
        ?: lfs.findFileByIoFile(resolved)
    if (vf == null) {
      log.warn("Harbor skillsOpenPath: path not found ${resolved.path}")
      // Still try OS reveal for absolute dirs that VFS missed.
      if (resolved.exists()) {
        revealInOs(resolved)
      }
      return
    }
    if (vf.isDirectory) {
      revealInOs(File(vf.path))
      try {
        val psi = PsiManager.getInstance(project).findDirectory(vf)
        if (psi != null) {
          ProjectView.getInstance(project).selectPsiElement(psi, true)
        } else {
          ProjectView.getInstance(project).select(null, vf, true)
        }
      } catch (e: Exception) {
        log.info("Harbor skillsOpenPath: ProjectView select skipped", e)
      }
      return
    }
    FileEditorManager.getInstance(project).openFile(vf, true)
  }

  private fun revealInOs(file: File) {
    try {
      if (RevealFileAction.isSupported()) {
        RevealFileAction.openFile(file)
        return
      }
    } catch (e: Exception) {
      log.info("Harbor RevealFileAction failed, falling back to Desktop", e)
    }
    try {
      if (Desktop.isDesktopSupported()) {
        val desktop = Desktop.getDesktop()
        if (file.isDirectory && desktop.isSupported(Desktop.Action.OPEN)) {
          desktop.open(file)
        } else if (file.isFile && desktop.isSupported(Desktop.Action.OPEN)) {
          desktop.open(file.parentFile ?: file)
        }
      }
    } catch (e: Exception) {
      log.warn("Harbor skillsOpenPath OS reveal failed: ${file.path}", e)
    }
  }

  private fun pickAttachments(imagesOnly: Boolean) {
    val descriptor =
      FileChooserDescriptor(
        /* chooseFiles = */ true,
        /* chooseFolders = */ false,
        /* chooseJars = */ false,
        /* chooseJarsAsFiles = */ false,
        /* chooseJarContents = */ false,
        /* chooseMultiple = */ true,
      ).withTitle(if (imagesOnly) "Attach images" else "Attach files")
    if (imagesOnly) {
      descriptor.withFileFilter { vf ->
        val ext = vf.extension?.lowercase() ?: return@withFileFilter false
        ext in setOf("png", "jpg", "jpeg", "gif", "webp", "bmp")
      }
    }
    val chosen = FileChooser.chooseFiles(descriptor, project, null)
    if (chosen.isEmpty()) {
      return
    }
    ApplicationManager.getApplication().executeOnPooledThread {
      val attachments = mutableListOf<Map<String, Any>>()
      for (vf in chosen) {
        val io = File(vf.path)
        if (!io.isFile) continue
        val encoded = HarborClipboard.encodeFile(io)
        if (encoded != null) {
          attachments.add(encoded)
        } else if (!imagesOnly) {
          // Non-image: send path reference when possible
          try {
            // Size check before read: readBytes() would pull the whole file in
            val maxBytes = 256 * 1024
            val bytes = io.inputStream().use { it.readNBytes(maxBytes + 1) }
            if (bytes.size <= maxBytes) {
              val b64 = Base64.getEncoder().encodeToString(bytes)
              attachments.add(
                mapOf(
                  "id" to "file_${UUID.randomUUID().toString().take(8)}",
                  "kind" to "file",
                  "name" to io.name,
                  "mime" to "application/octet-stream",
                  "size" to bytes.size,
                  "dataBase64" to b64,
                  "path" to io.absolutePath,
                )
              )
            }
          } catch (_: Throwable) {
          }
        }
        if (attachments.size >= 8) break
      }
      if (attachments.isEmpty()) {
        return@executeOnPooledThread
      }
      HarborAttachmentStore.remember(attachments)
      ApplicationManager.getApplication().invokeLater {
        postToWebview(
          gson.toJson(
            mapOf(
              "type" to "attachmentsAdded",
              "attachments" to attachments,
            )
          ),
          forceRepaint = true,
        )
      }
    }
  }

  private fun scheduleBrowserRepaint() {
    ApplicationManager.getApplication().invokeLater {
      try {
        val component = browser.component
        component.revalidate()
        component.repaint()
        // OSR sometimes needs a second tick after img decode.
        javax.swing.Timer(40) {
          try {
            component.repaint()
          } catch (_: Throwable) {
          }
        }.also {
          it.isRepeats = false
          it.start()
        }
        javax.swing.Timer(120) {
          try {
            component.repaint()
          } catch (_: Throwable) {
          }
        }.also {
          it.isRepeats = false
          it.start()
        }
      } catch (t: Throwable) {
        log.warn("Harbor browser repaint failed", t)
      }
    }
  }

  fun postToWebview(json: String, forceRepaint: Boolean = false) {
    HarborAttachmentStore.rememberFromHostJson(json)
    val escaped = gson.toJson(json)
    val script = """
      (function() {
        try {
          var msg = JSON.parse($escaped);
          window.dispatchEvent(new MessageEvent('message', { data: msg }));
        } catch (e) { console.error('Harbor postToWebview', e); }
      })();
    """.trimIndent()
    ApplicationManager.getApplication().invokeLater {
      browser.cefBrowser.executeJavaScript(script, browser.cefBrowser.url, 0)
      if (forceRepaint || json.contains("\"attachmentsAdded\"") || isRenderDriving(json)) {
        scheduleBrowserRepaint()
      }
    }
  }

  /**
   * Whole-screen renders (first `init` above all): OSR can drop the frame after
   * a host-driven DOM swap and leave the panel white until the next input.
   * Streaming deltas stay cheap — they do not match these types.
   */
  private fun isRenderDriving(json: String): Boolean =
    json.contains("\"type\":\"init\"") ||
      json.contains("\"type\":\"showChat\"") ||
      json.contains("\"type\":\"showAgents\"") ||
      json.contains("\"type\":\"agentsList\"") ||
      json.contains("\"type\":\"messagesReplaced\"") ||
      json.contains("\"type\":\"settings\"")

  override fun dispose() {
    removeListener?.invoke()
    removeListener = null
    jsQuery.dispose()
  }
}
