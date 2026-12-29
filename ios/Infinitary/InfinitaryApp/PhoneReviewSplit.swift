import InfinitaryKit
import SwiftUI
import UIKit

/// A review button with its model menu, the Mac's `ReviewModelSplit`.
struct PhoneReviewSplit: View {
    let cardID: String
    let id: String
    let label: String
    /// What follows the press, a screen reader's hint on the button's own half.
    let follows: String?
    let kind: PhoneChoiceStyle.Kind
    let armed: Bool
    let sending: Bool
    let keys: Bool
    let pick: PhoneReviewPick?
    /// Reads what the menu lists, each time it opens.
    let read: @MainActor () async throws -> PhoneJSON
    let choose: @MainActor (PhoneReviewPick?) -> Void
    let press: @MainActor () -> Void

    private var words: Text {
        guard let pick else { return Text(label) }
        let parts = pick.words(button: label)
        let name = Text(parts.name).foregroundStyle(kind == .secondary || kind == .danger ? PhoneTheme.accent : PhoneChoiceFace.words(kind))
        return Text("\(Text(parts.before))\(name)\(Text(parts.after))")
    }
    private var spoken: String {
        guard let pick else { return label }
        let parts = pick.words(button: label)
        return parts.before + parts.name + parts.after
    }

    var body: some View {
        let menu = PhoneReviewMenu(label: label, actionID: id, pick: pick, read: read, choose: choose)
        PhoneSplitButton(
            words: words, spoken: spoken, value: nil, hint: follows, identifier: "card-action-\(id)",
            chevron: PhoneSplitChevron(label: PhoneMessages.cardReviewModelChevron(button: label),
                                       value: pick?.shown ?? PhoneMessages.recordModelMenuAuto(), identifier: "review-model-\(id)"),
            kind: kind, armed: armed, sending: sending, keys: keys,
            menu: PhoneSplitMenu(drawing: [cardID, id, label, pick?.model, pick?.level, pick?.name]) { menu.built() }, press: press)
    }
}

/// The menu's rows as UIKit draws them: Auto, then each level opening its Auto and its models. The levels are read from
/// the computer each time the menu opens.
struct PhoneReviewMenu {
    let label: String
    let actionID: String
    let pick: PhoneReviewPick?
    let read: @MainActor () async throws -> PhoneJSON
    let choose: @MainActor (PhoneReviewPick?) -> Void

    @MainActor func built() -> UIMenu {
        let levels = UIDeferredMenuElement.uncached { done in
            Task { @MainActor in done(await listed()) }
        }
        return UIMenu(title: PhoneMessages.cardReviewModelHead(button: label), children: [
            row(PhoneReviewModels.auto(pick)), UIMenu(options: .displayInline, children: [levels]),
        ])
    }

    @MainActor private func listed() async -> [UIMenuElement] {
        let listing: PhoneReviewModels.Listing
        do { listing = PhoneReviewModels.listing(try await read(), actionID: actionID, pick: pick) }
        catch { listing = .unread(error.localizedDescription) }
        switch listing {
        case .unread(let why):
            let unread = UIAction(title: PhoneMessages.recordModelMenuUnread(), subtitle: why, attributes: .disabled) { _ in }
            unread.accessibilityIdentifier = "review-model-unread"
            return [unread]
        case .levels(let levels):
            return levels.map { level in
                let models = UIMenu(options: .displayInline, children: level.models.map(row))
                let menu = UIMenu(title: level.title, subtitle: level.chosenTitle, image: Self.bars(level.id),
                                  children: [row(level.auto)] + (level.models.isEmpty ? [] : [models]))
                menu.accessibilityIdentifier = "review-model-level-\(level.id)"
                return menu
            }
        }
    }

    @MainActor private func row(_ row: PhoneReviewModels.Row) -> UIAction {
        // A tagged model that cannot take the run says both, its tag first.
        let under = row.detail.map { row.tagged ? "\(row.side ?? "")\n\($0)" : $0 } ?? row.side
        let action = UIAction(title: row.title, subtitle: under, attributes: row.enabled ? [] : .disabled,
                              state: row.chosen ? .on : .off) { _ in choose(row.pick) }
        action.accessibilityIdentifier = "review-model-\(row.id)"
        return action
    }

    /// A level's bars, in its color.
    @MainActor private static func bars(_ level: String) -> UIImage? {
        let drawing = ImageRenderer(content: PhoneSlotBars(slot: level)
            .environment(\.colorScheme, UITraitCollection.current.userInterfaceStyle == .dark ? .dark : .light))
        drawing.scale = UITraitCollection.current.displayScale
        return drawing.uiImage?.withRenderingMode(.alwaysOriginal)
    }
}
