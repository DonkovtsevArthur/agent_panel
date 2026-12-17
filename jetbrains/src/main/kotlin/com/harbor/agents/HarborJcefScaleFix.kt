package com.harbor.agents

import com.intellij.openapi.Disposable
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.util.Disposer
import com.intellij.ui.jcef.JBCefBrowser
import java.awt.Component
import java.awt.event.ComponentAdapter
import java.awt.event.ComponentEvent
import java.awt.event.HierarchyEvent
import java.beans.PropertyChangeListener
import javax.swing.SwingUtilities
import javax.swing.Timer
import kotlin.math.abs

/**
 * JCEF OSR paints into a buffer sized by the display scale factor that was
 * current when the frame was rendered. Stale buffers leave the panel upscaled
 * and its text pixelated. Two ways to get one:
 *
 * 1. Moving the IDE (most often a fullscreen space dragged over) from a screen
 *    with one DPI to a screen with another — a fullscreen move fires no Swing
 *    event at all.
 * 2. Structural changes (tool window detached / re-docked / re-shown): the
 *    buffer is rebuilt against the old scale even when the DPI is unchanged,
 *    and the first frame may render before the component is realized.
 *
 * Platform JBCef resyncs the scale only on a `graphicsConfiguration` property
 * change, and even then only calls `notifyScreenInfoChanged()`
 * (`JBCefOsrComponent.lambda$new$0`) — no `wasResized`, so the buffer keeps its
 * old size. So watch the effective scale ourselves (component events + a cheap
 * poll), resync on structural changes too, and tell CEF to re-query screen info
 * and repaint whenever anything moves. `CefBrowser.getScreenInfo` computes the
 * factor live (`JCefAppConfig.getDeviceScaleFactor(component)`), so the
 * re-query picks up the display the component is on right now.
 */
object HarborJcefScaleFix {
  private val log = Logger.getInstance(HarborJcefScaleFix::class.java)

  /** Poll is two field reads and covers fullscreen moves that fire no event. */
  private const val POLL_MS = 800

  /** Second pass: OSR paints lag behind the resize notification. */
  private const val RECHECK_MS = 260

  /** Structural events (reparent) arrive in bursts — coalesce into one resync. */
  private const val COALESCE_MS = 120

  fun install(browser: JBCefBrowser, parentDisposable: Disposable) {
    // 0.0 = not known yet (component unrealized at install). The first real
    // observation must still resync: the first frame may already be painted
    // against a stale scale, and scale alone never "changes" afterwards.
    var lastScale = scaleOf(browser)
    var pending: Timer? = null
    var recheck: Timer? = null

    fun resyncNow() {
      resync(browser)
      recheck?.stop()
      recheck = Timer(RECHECK_MS) { resync(browser) }.also {
        it.isRepeats = false
        it.start()
      }
    }

    fun scheduleResync() {
      pending?.stop()
      pending = Timer(COALESCE_MS) { resyncNow() }.also {
        it.isRepeats = false
        it.start()
      }
    }

    val check = Runnable {
      val scale = scaleOf(browser)
      if (scale <= 0) return@Runnable
      if (lastScale <= 0 || abs(scale - lastScale) > 0.001) {
        log.info("Harbor JCEF scale changed $lastScale -> $scale")
        lastScale = scale
        scheduleResync()
      }
    }
    val component = targetComponent(browser) ?: return
    try {
      // Reparent / re-dock: the DPI may be unchanged but the buffer is rebuilt
      // stale (see class doc) — resync on the structure change itself, not on
      // the scale delta.
      component.addPropertyChangeListener(
        "graphicsConfiguration",
        PropertyChangeListener { scheduleResync() },
      )
      component.addHierarchyListener { e ->
        if (e.changeFlags and HierarchyEvent.SHOWING_CHANGED.toLong() != 0L && component.isShowing) {
          scheduleResync()
        }
      }
      component.addComponentListener(object : ComponentAdapter() {
        override fun componentMoved(e: ComponentEvent) {
          check.run()
        }

        override fun componentResized(e: ComponentEvent) {
          check.run()
        }

        override fun componentShown(e: ComponentEvent) {
          scheduleResync()
        }
      })
    } catch (t: Throwable) {
      log.warn("Harbor JCEF scale listeners not installed", t)
    }
    // One-shot startup pass: catches the stale-first-frame case where the
    // scale is already correct and no later event will fire.
    scheduleResync()
    val timer = Timer(POLL_MS) { check.run() }
    timer.isRepeats = true
    timer.start()
    Disposer.register(parentDisposable, Disposable {
      timer.stop()
      pending?.stop()
      recheck?.stop()
    })
  }

  /** The OSR surface: it is what the render handler reads the scale from. */
  private fun targetComponent(browser: JBCefBrowser): Component? {
    return try {
      browser.cefBrowser.uiComponent ?: browser.component
    } catch (_: Throwable) {
      try {
        browser.component
      } catch (_: Throwable) {
        null
      }
    }
  }

  private fun scaleOf(browser: JBCefBrowser): Double {
    return try {
      val configuration = targetComponent(browser)?.graphicsConfiguration ?: return 0.0
      configuration.defaultTransform.scaleX
    } catch (_: Throwable) {
      0.0
    }
  }

  private fun resync(browser: JBCefBrowser) {
    SwingUtilities.invokeLater {
      try {
        val ui = targetComponent(browser) ?: return@invokeLater
        val width = ui.width
        val height = ui.height
        // Re-query getScreenInfo (fresh device scale factor) and force a full
        // repaint at it — the platform path does the first half only.
        browser.cefBrowser.notifyScreenInfoChanged()
        if (width > 0 && height > 0) {
          browser.cefBrowser.wasResized(width, height)
        }
        ui.repaint()
        browser.component.repaint()
      } catch (t: Throwable) {
        log.warn("Harbor JCEF scale resync failed", t)
      }
    }
  }
}
