import InfinitaryKit
import SwiftUI
import UIKit

/// A card button with a menu of its own, the Mac's split button: one pill whose border wraps the words and a chevron,
/// parted by a hairline. A tap on the words presses the button; the chevron, and a long press on the words, open the menu.
/// A review button's model menu (`PhoneReviewSplit`) and an approval's Allow menu (`PhoneAllowSplit`) are both this one.
struct PhoneSplitButton: View {
    /// The button's words as drawn.
    let words: Text
    /// The button's words, and what else a screen reader says of it.
    let spoken: String
    let value: String?
    var hint: String?
    let identifier: String
    let chevron: PhoneSplitChevron
    let kind: PhoneChoiceStyle.Kind
    let armed: Bool
    let sending: Bool
    /// Whether the keyboard's chord opens this button's menu.
    let keys: Bool
    let menu: PhoneSplitMenu
    let press: @MainActor () -> Void
    @State private var pressed = false
    @State private var handle = PhoneMenuPress.Handle()
    @Environment(\.isEnabled) private var enabled

    /// The chevron's drawn half, inside a touch area of 44 points.
    private static let chevronWidth: CGFloat = 34
    private static let hairlineInset: CGFloat = 8

    var body: some View {
        HStack(spacing: 0) {
            HStack(spacing: 6) {
                words
                if sending { ProgressView().controlSize(.mini) }
            }
            .padding(.leading, PhoneTheme.space4).padding(.trailing, PhoneTheme.space3).padding(.vertical, PhoneTheme.space2)
            Image(systemName: "chevron.down").font(.system(size: 11, weight: .semibold))
                .foregroundStyle(kind == .secondary ? PhoneTheme.secondary : PhoneChoiceFace.words(kind))
                .frame(width: Self.chevronWidth).frame(maxHeight: .infinity)
                .overlay(alignment: .leading) {
                    Rectangle().fill(kind == .primary ? PhoneTheme.onAccent.opacity(0.35) : PhoneTheme.line)
                        .frame(width: 1).padding(.vertical, Self.hairlineInset)
                }
        }
        .fixedSize(horizontal: false, vertical: true)
        .modifier(PhoneChoiceFace(kind: kind, armed: armed, pressed: pressed))
        .accessibilityHidden(true)
        .overlay {
            HStack(spacing: 0) {
                PhoneMenuPress(label: spoken, value: armed ? PhoneMessages.uiCallArmed() : sending ? PhoneMessages.phoneCommonSending() : value,
                               hint: hint, identifier: identifier, menu: menu, press: press) { pressed = $0 }
                PhoneMenuPress(label: chevron.label, value: chevron.value, identifier: chevron.identifier, menu: menu, handle: handle) { _ in }
                    .frame(width: 44)
            }
        }
        .background {
            if keys && enabled {
                Button(PhoneMessages.commandCardsReviewModel()) { handle.open() }
                    .keyboardShortcut("2", modifiers: [.command, .option]).hidden()
            }
        }
    }
}

/// What a screen reader says of a split button's chevron, and its name for UI tests.
struct PhoneSplitChevron {
    let label: String
    let value: String?
    let identifier: String
}

/// A split button's menu as UIKit draws it.
struct PhoneSplitMenu {
    /// The card the menu acts on and what it shows. A redraw whose menu has the same one leaves an open menu open, with
    /// the rows it was built with, so a row may reach only that card and the session.
    let drawing: AnyHashable
    let build: @MainActor () -> UIMenu
}

/// One half of a split button's touch area, over its drawing: a UIKit button, whose menu opens at once or, with a `press`,
/// on a long press, which then never presses. UIKit's own menu, since SwiftUI rebuilds an open one with the views around
/// it (`PhoneCardPagerButton`).
struct PhoneMenuPress: UIViewRepresentable {
    /// Opens the menu from the keyboard.
    @MainActor final class Handle {
        fileprivate weak var button: Button?
        func open() { button?.performPrimaryAction() }
    }

    let label: String
    let value: String?
    var hint: String?
    let identifier: String
    let menu: PhoneSplitMenu
    var press: (@MainActor () -> Void)?
    var handle: Handle?
    let highlighted: @MainActor (Bool) -> Void

    func makeUIView(context: Context) -> Button { Button() }

    func updateUIView(_ button: Button, context: Context) {
        handle?.button = button
        button.isEnabled = context.environment.isEnabled
        button.accessibilityIdentifier = identifier
        button.accessibilityLabel = label
        button.accessibilityValue = value
        button.accessibilityHint = hint
        button.press = press
        button.onHighlight = highlighted
        button.showsMenuAsPrimaryAction = press == nil
        button.show(menu)
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView button: Button, context: Context) -> CGSize? {
        proposal.replacingUnspecifiedDimensions(by: CGSize(width: 44, height: 44))
    }

    final class Button: UIButton {
        var press: (@MainActor () -> Void)?
        var onHighlight: @MainActor (Bool) -> Void = { _ in }
        private var drawn: AnyHashable?

        init() {
            super.init(frame: .zero)
            isPointerInteractionEnabled = true
            // UIKit otherwise turns the rows over in a menu that opens upward, so its first row is nearest the button.
            preferredMenuElementOrder = .fixed
            addAction(UIAction { [weak self] _ in self?.press?() }, for: .primaryActionTriggered)
        }

        @available(*, unavailable) required init?(coder: NSCoder) { nil }

        override var isHighlighted: Bool {
            didSet { if isHighlighted != oldValue { onHighlight(isHighlighted) } }
        }

        /// Sets a new menu only when what it draws changes, so a redraw around an open menu leaves it open.
        func show(_ next: PhoneSplitMenu) {
            guard drawn != next.drawing else { return }
            drawn = next.drawing
            menu = next.build()
        }
    }
}
