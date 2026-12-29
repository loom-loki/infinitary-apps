import InfinitaryKit
import SwiftUI
import UIKit

/// An approval's Allow button with the menu of its yeses, the Mac's `AllowSplit` (docs/ios.md, "The Allow button's menu").
struct PhoneAllowSplit: View {
    let cardID: String
    let menu: PhoneAllowMenu
    /// The picked yes's words, such as Allow for this task.
    let label: String
    let identifier: String
    let kind: PhoneChoiceStyle.Kind
    let armed: Bool
    let sending: Bool
    let keys: Bool
    /// Keeps the kind a row picks in the card's draft, nil for the card's own start.
    let choose: @MainActor (String?) -> Void
    let press: @MainActor () -> Void

    var body: some View {
        let rows = menu.rows
        PhoneSplitButton(
            words: Text(label), spoken: label, value: menu.reach, identifier: identifier,
            chevron: PhoneSplitChevron(label: PhoneMessages.allowMenuChevron(button: label), value: nil, identifier: "allow-menu"),
            kind: kind, armed: armed, sending: sending, keys: keys,
            menu: PhoneSplitMenu(drawing: [AnyHashable(cardID), AnyHashable(rows)]) { built(rows) }, press: press)
    }

    /// The narrowest yes first, and those that last until the person ends them apart, below a separator.
    @MainActor private func built(_ rows: [PhoneAllowMenu.Row]) -> UIMenu {
        let lasting = rows.filter(\.lasting).map(row)
        return UIMenu(title: PhoneMessages.allowMenuHead(), children: rows.filter { !$0.lasting }.map(row)
            + (lasting.isEmpty ? [] : [UIMenu(options: .displayInline, children: lasting)]))
    }

    @MainActor private func row(_ row: PhoneAllowMenu.Row) -> UIAction {
        let action = UIAction(title: row.title, subtitle: row.detail, attributes: row.enabled ? [] : .disabled,
                              state: row.chosen ? .on : .off) { _ in choose(row.pick) }
        action.accessibilityIdentifier = "allow-\(row.id)"
        return action
    }
}
