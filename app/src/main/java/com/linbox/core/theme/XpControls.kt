@file:Suppress("UNUSED_PARAMETER")
@file:OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)

package com.linbox.core.theme

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.PopupProperties
import com.linbox.core.input.desktopInputHitRegion

/** Native Compose XP controls. Mobile colors and shapes are accepted for source compatibility. */
object XPColors {
    val Face = Color(0xFFECE9D8)
    val Navy = Color(0xFF0A246A)
    val Blue = Color(0xFF316AC5)
    val FrameBlue = Color(0xFF0055E5)
    val TitleBlue = Color(0xFF0054E3)
    // Keep native window titles identical to the desktop's Luna palette in shell.css.
    val TitleBar = Brush.verticalGradient(
        0f to Color(0xFF3B94FF), 0.10f to Color(0xFF0067EB),
        0.50f to TitleBlue, 0.88f to Color(0xFF0755D5), 1f to Color(0xFF0035A4)
    )
    val Shadow = Color(0xFF808080)
    val Text = Color(0xFF101010)
    val Disabled = Color(0xFF777777)
}

/** Two one-pixel bevels, independent of the current Android theme. */
fun Modifier.xpBevel(inset: Boolean = false): Modifier = drawWithContent {
    drawContent()
    val light = if (inset) XPColors.Shadow else Color.White
    val dark = if (inset) Color.White else XPColors.Shadow
    val p = 1.dp.toPx()
    drawLine(light, Offset(0f, 0f), Offset(size.width, 0f), p)
    drawLine(light, Offset(0f, 0f), Offset(0f, size.height), p)
    drawLine(dark, Offset(0f, size.height - p / 2), Offset(size.width, size.height - p / 2), p)
    drawLine(dark, Offset(size.width - p / 2, 0f), Offset(size.width - p / 2, size.height), p)
}

@Composable
fun XPTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = lightColorScheme(
        primary = XPColors.TitleBlue, onPrimary = Color.White,
        primaryContainer = Color(0xFFD6E7FF), onPrimaryContainer = XPColors.Text,
        secondary = XPColors.Blue, onSecondary = Color.White,
        secondaryContainer = XPColors.Face, onSecondaryContainer = XPColors.Text,
        tertiary = XPColors.Blue, onTertiary = Color.White,
        tertiaryContainer = XPColors.Face, onTertiaryContainer = XPColors.Text,
        background = XPColors.Face, onBackground = XPColors.Text,
        surface = XPColors.Face, onSurface = XPColors.Text,
        surfaceVariant = XPColors.Face, onSurfaceVariant = Color(0xFF555555),
        surfaceTint = Color.Transparent, outline = XPColors.Shadow, outlineVariant = Color(0xFFACA899),
        inverseSurface = XPColors.Navy, inverseOnSurface = Color.White, inversePrimary = Color.White),
        typography = Typography(bodyLarge = TextStyle(fontSize = 12.sp), bodyMedium = TextStyle(fontSize = 12.sp),
            bodySmall = TextStyle(fontSize = 11.sp), labelLarge = TextStyle(fontSize = 12.sp),
            titleLarge = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Bold))) {
        CompositionLocalProvider(LocalContentColor provides XPColors.Text) {
            ProvideTextStyle(TextStyle(fontSize = 12.sp)) { content() }
        }
    }
}

@Composable
fun XPButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    shape: Shape = RoundedCornerShape(1.dp), colors: ButtonColors = ButtonDefaults.buttonColors(),
    elevation: ButtonElevation? = null, border: BorderStroke? = null,
    contentPadding: PaddingValues = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    content: @Composable RowScope.() -> Unit) {
    val pressed by interactionSource.collectIsPressedAsState()
    val focused by interactionSource.collectIsFocusedAsState()
    Row(modifier.defaultMinSize(minWidth = 58.dp, minHeight = 25.dp)
        .background(if (pressed) Color(0xFFD6D2C2) else XPColors.Face)
        .xpBevel(inset = pressed).then(if (focused) Modifier.border(1.dp, XPColors.Navy) else Modifier)
        .clickable(interactionSource, null, enabled, role = Role.Button, onClick = onClick)
        .padding(contentPadding), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        CompositionLocalProvider(LocalContentColor provides if (enabled) XPColors.Text else XPColors.Disabled) {
            ProvideTextStyle(TextStyle(fontSize = 12.sp)) { content() }
        }
    }
}

@Composable
fun XPTextButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    shape: Shape = RoundedCornerShape(1.dp), colors: ButtonColors = ButtonDefaults.textButtonColors(),
    elevation: ButtonElevation? = null, border: BorderStroke? = null,
    contentPadding: PaddingValues = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }, content: @Composable RowScope.() -> Unit) =
    XPButton(onClick, modifier, enabled, shape, colors, elevation, border, contentPadding, interactionSource, content)

@Composable
fun XPOutlinedButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    shape: Shape = RoundedCornerShape(1.dp), colors: ButtonColors = ButtonDefaults.outlinedButtonColors(),
    elevation: ButtonElevation? = null, border: BorderStroke? = null,
    contentPadding: PaddingValues = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }, content: @Composable RowScope.() -> Unit) =
    XPButton(onClick, modifier, enabled, shape, colors, elevation, border, contentPadding, interactionSource, content)

@Composable
fun XPIconButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    colors: IconButtonColors = IconButtonDefaults.iconButtonColors(),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }, content: @Composable () -> Unit) {
    XPButton(onClick, modifier.size(24.dp), enabled, contentPadding = PaddingValues(2.dp),
        interactionSource = interactionSource) { content() }
}

@Composable
fun XPCheckbox(checked: Boolean, onCheckedChange: ((Boolean) -> Unit)?, modifier: Modifier = Modifier,
    enabled: Boolean = true, colors: CheckboxColors = CheckboxDefaults.colors(),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }) {
    val action = if (onCheckedChange == null) Modifier.semantics {
        role = Role.Checkbox
        toggleableState = if (checked) ToggleableState.On else ToggleableState.Off
        if (!enabled) disabled()
    } else Modifier.toggleable(checked, interactionSource, null, enabled, Role.Checkbox, onCheckedChange)
    Box(modifier.then(action).size(24.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(13.dp).background(if (enabled) Color.White else XPColors.Face).xpBevel(true)) {
            if (checked) {
                val c = if (enabled) XPColors.Navy else XPColors.Disabled
                drawLine(c, Offset(size.width * .2f, size.height * .5f), Offset(size.width * .42f, size.height * .73f), 2.dp.toPx())
                drawLine(c, Offset(size.width * .42f, size.height * .73f), Offset(size.width * .82f, size.height * .25f), 2.dp.toPx())
            }
        }
    }
}

@Composable
fun XPSwitch(checked: Boolean, onCheckedChange: ((Boolean) -> Unit)?, modifier: Modifier = Modifier,
    thumbContent: (@Composable () -> Unit)? = null, enabled: Boolean = true,
    colors: SwitchColors = SwitchDefaults.colors(), interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }) =
    XPCheckbox(checked, onCheckedChange, modifier, enabled, interactionSource = interactionSource)

@Composable
fun XPRadioButton(selected: Boolean, onClick: (() -> Unit)?, modifier: Modifier = Modifier,
    enabled: Boolean = true, colors: RadioButtonColors = RadioButtonDefaults.colors(),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }) {
    val isSelected = selected
    val action = if (onClick == null) Modifier.semantics {
        role = Role.RadioButton
        this.selected = isSelected
        if (!enabled) disabled()
    } else Modifier.selectable(selected, interactionSource, null, enabled, Role.RadioButton, onClick)
    Box(modifier.then(action).size(24.dp), contentAlignment = Alignment.Center) {
        Box(Modifier.size(13.dp).background(Color.White).xpBevel(true), contentAlignment = Alignment.Center) {
            if (selected) Box(Modifier.size(5.dp).background(if (enabled) XPColors.Navy else XPColors.Disabled))
        }
    }
}

@Composable
fun XPSlider(value: Float, onValueChange: (Float) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    valueRange: ClosedFloatingPointRange<Float> = 0f..1f, steps: Int = 0,
    onValueChangeFinished: (() -> Unit)? = null, colors: SliderColors = SliderDefaults.colors(),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }) {
    var width by remember { mutableFloatStateOf(1f) }
    var dragValue by remember { mutableFloatStateOf(value) }
    val current by rememberUpdatedState(value)
    val change by rememberUpdatedState(onValueChange)
    val finish by rememberUpdatedState(onValueChangeFinished)
    val span = (valueRange.endInclusive - valueRange.start).coerceAtLeast(.000001f)
    fun update(raw: Float) {
        val fraction = ((raw - valueRange.start) / span).coerceIn(0f, 1f)
        val snapped = if (steps > 0) kotlin.math.round(fraction * (steps + 1)) / (steps + 1) else fraction
        change(valueRange.start + snapped * span)
    }
    Box(modifier.fillMaxWidth().height(25.dp).onSizeChanged { width = it.width.toFloat().coerceAtLeast(1f) }
        .semantics { progressBarRangeInfo = ProgressBarRangeInfo(value.coerceIn(valueRange), valueRange, steps)
            if (!enabled) disabled()
            setProgress { if (enabled) { update(it); finish?.invoke(); true } else false } }
        .onPreviewKeyEvent {
            if (!enabled || it.type != KeyEventType.KeyDown) false else {
                val direction = when (it.key) { Key.DirectionLeft, Key.DirectionDown -> -1; Key.DirectionRight, Key.DirectionUp -> 1; else -> 0 }
                if (direction == 0) false else { update(current + span * direction / if (steps > 0) (steps + 1) else 100); finish?.invoke(); true }
            }
        }.focusable(enabled)
        .pointerInput(enabled, valueRange, steps) { if (enabled) detectTapGestures { update(valueRange.start + it.x / width * span); finish?.invoke() } }
        .draggable(rememberDraggableState { if (enabled) {
            dragValue = (dragValue + it / width * span).coerceIn(valueRange)
            update(dragValue)
        } }, Orientation.Horizontal, enabled = enabled, interactionSource = interactionSource,
            onDragStarted = { dragValue = current }, onDragStopped = { finish?.invoke() })) {
        Box(Modifier.align(Alignment.Center).fillMaxWidth().height(3.dp).background(Color.White).xpBevel(true))
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val f = ((value - valueRange.start) / span).coerceIn(0f, 1f)
            Box(Modifier.offset(x = (maxWidth - 11.dp) * f).align(Alignment.CenterStart).size(11.dp, 20.dp)
                .background(if (enabled) XPColors.Face else Color(0xFFD6D2C2)).xpBevel())
        }
    }
}

@Composable
fun XPOutlinedTextField(value: String, onValueChange: (String) -> Unit, modifier: Modifier = Modifier,
    enabled: Boolean = true, readOnly: Boolean = false, textStyle: TextStyle = TextStyle.Default,
    label: (@Composable () -> Unit)? = null, placeholder: (@Composable () -> Unit)? = null,
    leadingIcon: (@Composable () -> Unit)? = null, trailingIcon: (@Composable () -> Unit)? = null,
    prefix: (@Composable () -> Unit)? = null, suffix: (@Composable () -> Unit)? = null,
    supportingText: (@Composable () -> Unit)? = null, isError: Boolean = false,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default, keyboardActions: KeyboardActions = KeyboardActions.Default,
    singleLine: Boolean = false, maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE, minLines: Int = 1,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    shape: Shape = RoundedCornerShape(0.dp), colors: TextFieldColors = OutlinedTextFieldDefaults.colors()) {
    Column(modifier) {
        CompositionLocalProvider(LocalContentColor provides XPColors.Text) {
            ProvideTextStyle(TextStyle(fontSize = 12.sp)) {
                if (label != null) Box(Modifier.padding(bottom = 3.dp)) { label() }
                BasicTextField(value, onValueChange, Modifier.fillMaxWidth().defaultMinSize(minHeight = 25.dp)
                    .background(if (enabled) Color.White else XPColors.Face).xpBevel(true)
                    .then(if (isError) Modifier.border(1.dp, Color(0xFFB00020)) else Modifier)
                    .padding(horizontal = 5.dp, vertical = 4.dp), enabled, readOnly,
                    TextStyle(fontSize = 12.sp).merge(textStyle).copy(color = if (enabled) XPColors.Text else XPColors.Disabled),
                    keyboardOptions, keyboardActions, singleLine, maxLines, minLines, visualTransformation,
                    interactionSource = interactionSource, cursorBrush = SolidColor(XPColors.Text),
                    decorationBox = { inner -> Row(verticalAlignment = Alignment.CenterVertically) {
                        leadingIcon?.invoke(); prefix?.invoke()
                        Box(Modifier.weight(1f)) { if (value.isEmpty()) placeholder?.invoke(); inner() }
                        suffix?.invoke(); trailingIcon?.invoke()
                    } })
                if (supportingText != null) Box(Modifier.padding(top = 2.dp)) { supportingText() }
            }
        }
    }
}

@Composable
fun XPTextField(value: String, onValueChange: (String) -> Unit, modifier: Modifier = Modifier,
    enabled: Boolean = true, readOnly: Boolean = false, textStyle: TextStyle = TextStyle.Default,
    label: (@Composable () -> Unit)? = null, placeholder: (@Composable () -> Unit)? = null,
    leadingIcon: (@Composable () -> Unit)? = null, trailingIcon: (@Composable () -> Unit)? = null,
    prefix: (@Composable () -> Unit)? = null, suffix: (@Composable () -> Unit)? = null,
    supportingText: (@Composable () -> Unit)? = null, isError: Boolean = false,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default, keyboardActions: KeyboardActions = KeyboardActions.Default,
    singleLine: Boolean = false, maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE, minLines: Int = 1,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    shape: Shape = RoundedCornerShape(0.dp), colors: TextFieldColors = TextFieldDefaults.colors()) =
    XPOutlinedTextField(value, onValueChange, modifier, enabled, readOnly, textStyle, label, placeholder,
        leadingIcon, trailingIcon, prefix, suffix, supportingText, isError, visualTransformation,
        keyboardOptions, keyboardActions, singleLine, maxLines, minLines, interactionSource, shape, colors)

private class XPOverlay(val dismiss: () -> Unit, val content: @Composable () -> Unit)
private val LocalXPOverlays = staticCompositionLocalOf<MutableList<XPOverlay>?> { null }
internal val LocalXPModalVisible = compositionLocalOf { false }
private val LocalXPFocusOwner = staticCompositionLocalOf<FocusRequester?> { null }
private val LocalXPHostBounds = staticCompositionLocalOf<State<Rect>?> { null }
private val LocalXPRegisterInputHitRegions = staticCompositionLocalOf { false }

/** Install at an application's clipped root. Only global input overlays opt into hit registration. */
@Composable
fun XPOverlayHost(registerInputHitRegions: Boolean = false, content: @Composable () -> Unit) {
    val overlays = remember { mutableStateListOf<XPOverlay>() }
    val focusOwner = remember { FocusRequester() }
    val bounds = remember { mutableStateOf(Rect.Zero) }
    CompositionLocalProvider(LocalXPOverlays provides overlays, LocalXPFocusOwner provides focusOwner,
        LocalXPModalVisible provides overlays.isNotEmpty(),
        LocalXPHostBounds provides bounds, LocalXPRegisterInputHitRegions provides registerInputHitRegions) {
        Box(Modifier.fillMaxSize().clipToBounds().onGloballyPositioned { bounds.value = it.boundsInRoot() }
            .focusRequester(focusOwner).focusGroup()) {
            content()
            overlays.toList().forEach { key(it) { it.content() } }
        }
    }
}

/** Keep D-pad/Tab focus inside a modal and restore the host's previous focused child. */
@Composable
fun XPModalFocusScope(content: @Composable () -> Unit) {
    val modalFocus = remember { FocusRequester() }
    val owner = LocalXPFocusOwner.current
    DisposableEffect(owner) {
        owner?.saveFocusedChild()
        onDispose { owner?.restoreFocusedChild() }
    }
    LaunchedEffect(Unit) { modalFocus.requestFocus() }
    Box(Modifier.fillMaxSize().focusRequester(modalFocus)
        .focusProperties { exit = { FocusRequester.Cancel } }.focusGroup()) { content() }
}

@Composable
fun XPDialog(onDismissRequest: () -> Unit, properties: DialogProperties = DialogProperties(), content: @Composable () -> Unit) {
    val overlays = LocalXPOverlays.current
    val registerInputHitRegions = LocalXPRegisterInputHitRegions.current
    val latest by rememberUpdatedState(content)
    val dismiss by rememberUpdatedState(onDismissRequest)
    val modal: @Composable () -> Unit = {
        BackHandler { if (properties.dismissOnBackPress) dismiss() }
        XPModalFocusScope {
            Box(Modifier.fillMaxSize()
                .then(if (registerInputHitRegions) Modifier.desktopInputHitRegion() else Modifier)
                .focusProperties { canFocus = false }.clickable(remember { MutableInteractionSource() }, null) {
                if (properties.dismissOnClickOutside) dismiss()
            }, contentAlignment = Alignment.Center) {
                Box(Modifier.fillMaxSize().padding(4.dp), contentAlignment = Alignment.Center) { latest() }
            }
        }
    }
    if (overlays == null) modal() else {
        val latestModal by rememberUpdatedState(modal)
        val entry = remember { XPOverlay({ dismiss() }) { latestModal() } }
        DisposableEffect(overlays, entry) { overlays.add(entry); onDispose { overlays.remove(entry) } }
    }
}

/** Reusable frame for a portal or existing in-application window. Body alone scrolls. */
@Composable
fun XPDialogPanel(onDismissRequest: () -> Unit, confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier, dismissButton: (@Composable () -> Unit)? = null,
    title: (@Composable () -> Unit)? = null, text: (@Composable () -> Unit)? = null,
    icon: (@Composable () -> Unit)? = null) {
    XPTheme {
        BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(modifier.widthIn(max = 560.dp).fillMaxWidth().heightIn(max = maxHeight)
                .background(XPColors.Face).border(1.dp, XPColors.FrameBlue).xpBevel()
                .focusProperties { canFocus = false }.clickable(remember { MutableInteractionSource() }, null) { }) {
                Row(Modifier.fillMaxWidth().background(XPColors.TitleBar)
                    .padding(horizontal = 4.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                    CompositionLocalProvider(LocalContentColor provides Color.White) {
                        ProvideTextStyle(TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Bold)) {
                            icon?.invoke()
                            Box(Modifier.weight(1f)) { if (title != null) title() else Text("提示") }
                        }
                    }
                    XPButton(onDismissRequest, Modifier.size(20.dp), contentPadding = PaddingValues(0.dp)) { Text("×", fontSize = 14.sp) }
                }
                if (text != null) Box(Modifier.weight(1f, fill = false).fillMaxWidth()
                    .verticalScroll(rememberScrollState()).padding(10.dp)) { text() }
                Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End),
                    verticalAlignment = Alignment.CenterVertically) { dismissButton?.invoke(); confirmButton() }
            }
        }
    }
}

@Composable
fun XPAlertDialog(onDismissRequest: () -> Unit, confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier, dismissButton: (@Composable () -> Unit)? = null,
    icon: (@Composable () -> Unit)? = null, title: (@Composable () -> Unit)? = null,
    text: (@Composable () -> Unit)? = null, shape: Shape = RoundedCornerShape(0.dp),
    containerColor: Color = XPColors.Face, iconContentColor: Color = XPColors.Text,
    titleContentColor: Color = XPColors.Text, textContentColor: Color = XPColors.Text,
    tonalElevation: Dp = 0.dp, properties: DialogProperties = DialogProperties()) {
    XPDialog(onDismissRequest, properties) { XPDialogPanel(onDismissRequest, confirmButton, modifier, dismissButton, title, text, icon) }
}

@Composable
fun XPDropdownMenu(expanded: Boolean, onDismissRequest: () -> Unit, modifier: Modifier = Modifier,
    offset: DpOffset = DpOffset(0.dp, 0.dp), scrollState: ScrollState = rememberScrollState(),
    properties: PopupProperties = PopupProperties(focusable = true), shape: Shape = RoundedCornerShape(0.dp),
    containerColor: Color = XPColors.Face, tonalElevation: Dp = 0.dp, shadowElevation: Dp = 0.dp,
    border: BorderStroke? = null, content: @Composable ColumnScope.() -> Unit) {
    var anchor by remember { mutableStateOf(Rect.Zero) }
    val host = LocalXPHostBounds.current
    // Like M3, the caller's parent (normally the button's Box) is the menu anchor.
    Box(Modifier.size(0.dp).onGloballyPositioned { anchor = it.parentCoordinates?.boundsInRoot() ?: it.boundsInRoot() })
    if (expanded) {
        val density = androidx.compose.ui.platform.LocalDensity.current
        XPDialog(onDismissRequest, DialogProperties(dismissOnBackPress = properties.dismissOnBackPress,
            dismissOnClickOutside = properties.dismissOnClickOutside, usePlatformDefaultWidth = false)) {
            BoxWithConstraints(Modifier.fillMaxSize()) {
                var menuSize by remember { mutableStateOf(IntSize.Zero) }
                val origin = host?.value?.topLeft ?: Offset.Zero
                val availableWidth = with(density) { maxWidth.roundToPx() }
                val availableHeight = with(density) { maxHeight.roundToPx() }
                val x = with(density) { (anchor.left - origin.x + offset.x.toPx()).toInt() }
                    .coerceIn(0, (availableWidth - menuSize.width).coerceAtLeast(0))
                val below = with(density) { (anchor.bottom - origin.y + offset.y.toPx()).toInt() }
                val above = with(density) { (anchor.top - origin.y - menuSize.height + offset.y.toPx()).toInt() }
                val y = (if (below + menuSize.height <= availableHeight) below else above)
                    .coerceIn(0, (availableHeight - menuSize.height).coerceAtLeast(0))
                XPTheme {
                    Column(modifier.offset { IntOffset(x, y) }.widthIn(min = 120.dp, max = 320.dp)
                        .heightIn(max = minOf(360.dp, maxHeight)).onSizeChanged { menuSize = it }
                        .background(XPColors.Face).xpBevel()
                        .focusProperties { canFocus = false }.clickable(remember { MutableInteractionSource() }, null) { }
                        .padding(3.dp).verticalScroll(scrollState), content = content)
                }
            }
        }
    }
}

@Composable
fun XPDropdownMenuItem(text: @Composable () -> Unit, onClick: () -> Unit, modifier: Modifier = Modifier,
    leadingIcon: (@Composable () -> Unit)? = null, trailingIcon: (@Composable () -> Unit)? = null,
    enabled: Boolean = true, colors: MenuItemColors = MenuDefaults.itemColors(),
    contentPadding: PaddingValues = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }) {
    Row(modifier.fillMaxWidth().defaultMinSize(minHeight = 24.dp).clickable(interactionSource, null, enabled, role = Role.Button, onClick = onClick)
        .padding(contentPadding), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        CompositionLocalProvider(LocalContentColor provides if (enabled) XPColors.Text else XPColors.Disabled) {
            ProvideTextStyle(TextStyle(fontSize = 12.sp)) { leadingIcon?.invoke(); Box(Modifier.weight(1f)) { text() }; trailingIcon?.invoke() }
        }
    }
}

@Composable
fun XPCard(modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(0.dp),
    colors: CardColors = CardDefaults.cardColors(), elevation: CardElevation = CardDefaults.cardElevation(),
    border: BorderStroke? = null, content: @Composable ColumnScope.() -> Unit) {
    XPTheme { Column(modifier.background(XPColors.Face).xpBevel().padding(2.dp), content = content) }
}

@Composable
fun XPCard(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    shape: Shape = RoundedCornerShape(0.dp), colors: CardColors = CardDefaults.cardColors(),
    elevation: CardElevation = CardDefaults.cardElevation(), border: BorderStroke? = null,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() }, content: @Composable ColumnScope.() -> Unit) {
    XPCard(modifier.clickable(interactionSource, null, enabled, role = Role.Button, onClick = onClick), shape, colors, elevation, border, content)
}
