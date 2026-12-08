package com.linbox.apps.browser

import android.content.Context
import android.view.ActionMode
import android.view.InputDevice
import android.view.MotionEvent
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Exposes WebView's protected scroll-range metrics to the browser's dual-axis
 * edge scrollbars, and keeps browser-only hover/context-menu hooks out of the
 * underlying touch and IME paths.
 */
class ExposedWebView(context: Context) : WebView(context) {
    private var explicitImeEnabled = false
    private var imeWasVisible = false

    /** Browser-owned context menu hook; coordinates use this WebView's local physical px. */
    var browserContextMenuHandler: ((x: Float, y: Float) -> Unit)? = null

    /** Visible native scrollbar strips only; coordinates are local physical pixels. */
    var browserScrollbarInputHandler: ((action: String, x: Float, y: Float, buttons: Int) -> Boolean)? = null

    private val browserHoverState = BrowserHoverState()

    /** Non-consuming hover observation; a late subscriber receives the latest local sample. */
    var browserHoverObserver: ((x: Float, y: Float, inside: Boolean) -> Unit)?
        get() = browserHoverState.observer
        set(value) { browserHoverState.observer = value }

    private var secondaryButtonActive = false

    /** Host bridges may report their virtual cursor here after converting to local View px. */
    fun reportBrowserHover(x: Float, y: Float, inside: Boolean = true) {
        browserHoverState.report(x, y, inside)
    }

    fun clearBrowserHover() = browserHoverState.clear()

    override fun onDetachedFromWindow() {
        clearBrowserHover()
        super.onDetachedFromWindow()
    }

    init {
        ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
            val visible = insets.isVisible(WindowInsetsCompat.Type.ime())
            if (visible) imeWasVisible = true
            else if (imeWasVisible) {
                imeWasVisible = false
                explicitImeEnabled = false
            }
            insets
        }
    }

    /** Chromium may only obtain an Android IME after the user chooses the keyboard entry. */
    override fun onCheckIsTextEditor(): Boolean = explicitImeEnabled && super.onCheckIsTextEditor()

    override fun onCreateInputConnection(outAttrs: android.view.inputmethod.EditorInfo): android.view.inputmethod.InputConnection? =
        if (explicitImeEnabled) super.onCreateInputConnection(outAttrs) else null

    override fun showContextMenu(): Boolean {
        val handler = browserContextMenuHandler ?: return super.showContextMenu()
        handler(lastTouchX, lastTouchY)
        return true
    }

    override fun showContextMenu(x: Float, y: Float): Boolean {
        val handler = browserContextMenuHandler ?: return super.showContextMenu(x, y)
        handler(x, y)
        return true
    }

    // WebView has already updated the DOM selection before Android asks for its action mode.
    // Report synchronously so the browser controller can snapshot that selection before nulling it.
    override fun startActionMode(callback: ActionMode.Callback): ActionMode? {
        val handler = browserContextMenuHandler ?: return super.startActionMode(callback)
        handler(lastTouchX, lastTouchY)
        return null
    }

    override fun startActionMode(callback: ActionMode.Callback, type: Int): ActionMode? {
        val handler = browserContextMenuHandler ?: return super.startActionMode(callback, type)
        handler(lastTouchX, lastTouchY)
        return null
    }

    override fun onHoverEvent(event: MotionEvent): Boolean {
        val handled = super.onHoverEvent(event)
        val mouse = event.isFromSource(InputDevice.SOURCE_MOUSE) ||
            (event.pointerCount > 0 && event.getToolType(0) == MotionEvent.TOOL_TYPE_MOUSE)
        if (mouse) {
            when (event.actionMasked) {
                MotionEvent.ACTION_HOVER_ENTER, MotionEvent.ACTION_HOVER_MOVE ->
                    reportBrowserHover(event.x, event.y, inside = true)
                MotionEvent.ACTION_HOVER_EXIT -> {
                    // Compose may retarget hover to a newly visible edge strip while the
                    // pointer remains inside this WebView; don't collapse the strip on handoff.
                    val stillInside = event.x >= 0f && event.y >= 0f && event.x < width && event.y < height
                    reportBrowserHover(event.x, event.y, inside = stillInside)
                }
            }
        }
        return handled
    }

    fun hasExplicitIme(): Boolean = explicitImeEnabled

    fun showSystemKeyboard(): Boolean {
        explicitImeEnabled = true
        requestFocus()
        val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
            ?: return false
        post {
            if (explicitImeEnabled && isAttachedToWindow) {
                imm.restartInput(this)
                imm.showSoftInput(this, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
            }
        }
        return true
    }

    fun hideSystemKeyboard() {
        val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
        imm?.hideSoftInputFromWindow(windowToken, 0)
        explicitImeEnabled = false
    }

    var lastTouchX = 0f
        private set
    var lastTouchY = 0f
        private set

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            lastTouchX = event.x
            lastTouchY = event.y
        }

        val secondaryRelease = when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                if (event.buttonState and MotionEvent.BUTTON_SECONDARY != 0) secondaryButtonActive = true
                false
            }
            MotionEvent.ACTION_BUTTON_PRESS -> {
                if (event.actionButton == MotionEvent.BUTTON_SECONDARY) secondaryButtonActive = true
                false
            }
            MotionEvent.ACTION_BUTTON_RELEASE -> {
                event.x.let { lastTouchX = it }
                event.y.let { lastTouchY = it }
                (event.actionButton == MotionEvent.BUTTON_SECONDARY).also {
                    if (it) secondaryButtonActive = false
                }
            }
            MotionEvent.ACTION_UP -> {
                event.x.let { lastTouchX = it }
                event.y.let { lastTouchY = it }
                (secondaryButtonActive && event.buttonState and MotionEvent.BUTTON_SECONDARY == 0).also {
                    if (it) secondaryButtonActive = false
                }
            }
            MotionEvent.ACTION_CANCEL -> {
                secondaryButtonActive = false
                false
            }
            else -> false
        }
        // Always deliver the original event first: site contextmenu handling and normal
        // Chromium mouse semantics must precede the browser-owned release notification.
        val handled = super.onTouchEvent(event)
        if (secondaryRelease) browserContextMenuHandler?.invoke(event.x, event.y)
        return handled
    }

    /** Page total width (px, including the off-screen portion). */
    fun horizontalScrollRange(): Int = computeHorizontalScrollRange()

    /** Current viewport width (px). */
    fun horizontalScrollExtent(): Int = computeHorizontalScrollExtent()

    /** Page total height (px, including the off-screen portion). */
    fun verticalScrollRange(): Int = computeVerticalScrollRange()

    /** Current viewport height (px). */
    fun verticalScrollExtent(): Int = computeVerticalScrollExtent()
}
