package com.getinfinitary.app

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.getinfinitary.kit.PhoneMessages

private val CHEVRON = 34.dp
private val CHEVRON_TOUCH = 48.dp
private val HAIRLINE_INSET = 8.dp

/** The chevron of a [PhoneSplitButton]: its name to TalkBack, what the menu has picked, and its tag. */
internal class PhoneSplitChevron(val label: String, val picked: String?, val tag: String)

/**
 * A card button with a menu, the iPhone's `PhoneSplitButton`: one pill whose border wraps the words and a chevron, parted
 * by a hairline. A tap on the words presses the button; the chevron, and a long press on the words, open the menu.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun PhoneSplitButton(
    words: AnnotatedString,
    tag: String,
    /** What TalkBack adds to the words: how far a yes reaches, or what follows the press. */
    says: String?,
    chevron: PhoneSplitChevron,
    primary: Boolean,
    danger: Boolean,
    muted: Boolean,
    enabled: Boolean,
    armed: Boolean,
    onPress: () -> Unit,
    menu: @Composable (close: () -> Unit) -> Unit,
) {
    val palette = LocalPalette.current
    var open by remember(chevron.tag) { mutableStateOf(false) }
    val color = choiceWords(palette, primary, danger, muted)
    val hairline = if (primary && !muted) palette.onAccent.copy(alpha = 0.35f) else palette.line
    val wordsTouch = remember { MutableInteractionSource() }
    val chevronTouch = remember { MutableInteractionSource() }
    Box(Modifier.sizeIn(minHeight = 48.dp), contentAlignment = Alignment.Center) {
        Row(
            Modifier.choiceFace(palette, primary, danger, muted, chosen = false, armed = armed, enabled = enabled)
                .drawBehind {
                    val x = if (layoutDirection == LayoutDirection.Ltr) size.width - CHEVRON.toPx() else CHEVRON.toPx()
                    drawLine(hairline, Offset(x, HAIRLINE_INSET.toPx()), Offset(x, size.height - HAIRLINE_INSET.toPx()), 1.dp.toPx())
                }
                .clip(RoundedCornerShape(PhoneTheme.controlRadius)).height(IntrinsicSize.Min)
                .clearAndSetSemantics {},
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f, fill = false).fillMaxHeight().indication(wordsTouch, ripple()), contentAlignment = Alignment.Center) {
                Text(words, style = PhoneFonts.callout.ownDirection(), color = color, textAlign = TextAlign.Center,
                    modifier = Modifier.padding(start = PhoneTheme.space4, end = PhoneTheme.space3, top = PhoneTheme.space2, bottom = PhoneTheme.space2))
            }
            Box(Modifier.width(CHEVRON).fillMaxHeight().indication(chevronTouch, ripple()), contentAlignment = Alignment.Center) {
                Icon(PhoneIcons.chevronDown, contentDescription = null, tint = if (primary || danger || muted) color else palette.secondary, modifier = Modifier.size(16.dp))
            }
        }
        // The touch halves stand over the drawn pill, each a button of its own to a finger, a keyboard and TalkBack. They are
        // taller than the pill, so the pill's own halves draw their presses, inside its border.
        Row(Modifier.matchParentSize()) {
            Box(Modifier.weight(1f).fillMaxHeight().testTag(tag)
                .then(described(if (armed) PhoneMessages.`uiCallArmed`() else null, says))
                .semantics { text = words }
                .combinedClickable(wordsTouch, indication = null, enabled = enabled, role = Role.Button, onLongClickLabel = chevron.label, onLongClick = { open = true }, onClick = onPress))
            Box(Modifier.width(CHEVRON_TOUCH).fillMaxHeight().testTag(chevron.tag)
                .semantics {
                    contentDescription = chevron.label
                    chevron.picked?.let { stateDescription = it }
                }
                .clickable(chevronTouch, indication = null, enabled = enabled, role = Role.DropdownList) { open = true })
        }
        if (open) menu { open = false }
    }
}

/** A menu row's title over the smaller lines that say more of it, or why it cannot be picked. */
@Composable
internal fun MenuRowWords(title: String, under: List<String>, enabled: Boolean = true, lit: Boolean = false) {
    val palette = LocalPalette.current
    // The platform's menu row gives words taller than its least height no room above or below.
    Column(Modifier.padding(vertical = PhoneTheme.space2)) {
        Text(title, style = PhoneFonts.callout.ownDirectionFromLeading(), color = if (enabled) palette.text else palette.secondary)
        under.forEach { Text(it, style = PhoneFonts.caption.ownDirectionFromLeading(), color = if (lit) palette.accent else palette.secondary) }
    }
}

/** The mark before the row a menu has picked; the others keep its room. */
@Composable
internal fun MenuRowCheck(chosen: Boolean) {
    if (chosen) Icon(PhoneIcons.check, contentDescription = null, tint = LocalPalette.current.accent, modifier = Modifier.size(18.dp))
}
