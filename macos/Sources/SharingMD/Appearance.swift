import SharingCore
import AppKit
import SwiftUI

enum Appearance: String, CaseIterable {
    case light, dark, system

    var title: String {
        switch self {
        case .light: tr("Claro", "Light")
        case .dark: tr("Escuro", "Dark")
        case .system: tr("Sistema", "System")
        }
    }

    var symbol: String {
        switch self {
        case .light: "sun.max"
        case .dark: "moon"
        case .system: "desktopcomputer"
        }
    }

    var appAppearance: NSAppearance? {
        switch self {
        case .light: NSAppearance(named: .aqua)
        case .dark: NSAppearance(named: .darkAqua)
        case .system: nil
        }
    }
}

@MainActor
enum Artwork {
    private static let light = load("SharingMD-Light")
    private static let dark = load("SharingMD-Dark")

    private static func load(_ name: String) -> NSImage? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "png") else { return nil }
        return NSImage(contentsOf: url)
    }

    static func image(for scheme: ColorScheme) -> NSImage? {
        scheme == .dark ? dark ?? light : light
    }

    static func updateDock(_ scheme: ColorScheme) {
        if let image = image(for: scheme) {
            NSApp.applicationIconImage = image
        }
    }
}

struct BrandMark: View {
    @Environment(\.colorScheme) private var scheme
    let size: CGFloat

    var body: some View {
        Image(nsImage: Artwork.image(for: scheme) ?? NSApp.applicationIconImage)
            .resizable().interpolation(.high)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

extension Color {
    private static func adaptive(_ light: Int, _ dark: Int) -> Color {
        Color(nsColor: NSColor(name: nil) { appearance in
            let rgb = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? dark : light
            return NSColor(srgbRed: CGFloat(rgb >> 16) / 255,
                           green: CGFloat((rgb >> 8) & 255) / 255,
                           blue: CGFloat(rgb & 255) / 255, alpha: 1)
        })
    }

    static let paper = adaptive(0xFAFAFB, 0x161618)
    static let surface = adaptive(0xFFFFFF, 0x1E1E21)
    static let well = adaptive(0xF2F2F4, 0x29292D)
    static let ink = adaptive(0x1B1B1E, 0xF3F3F5)
    static let muted = adaptive(0x63646D, 0xB2B2BD)
    static let vermilion = adaptive(0xEC5C22, 0xFF824D)
    static let actionInk = adaptive(0xBC4111, 0xFF9466)
    static let onAction = adaptive(0xFFFFFF, 0x18181B)
    static let connected = adaptive(0x147453, 0x70D7AC)
    static let caution = adaptive(0x92540D, 0xFFD184)
    static let critical = adaptive(0xB33136, 0xFF9297)
    static let hairline = Color.ink.opacity(0.095)
    static let selectedRow = adaptive(0xEEEFF1, 0x323236)
}

extension View {

    func raisedSurface(radius: CGFloat = 14) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        return background {
            shape.fill(Color.surface)
                .shadow(color: .black.opacity(0.035), radius: 2, y: 1)
                .overlay(shape.strokeBorder(Color.hairline, lineWidth: 0.8))
        }
    }

    func primaryActionStyle() -> some View { buttonStyle(ActionStyle(.primary)) }

    func fieldSurface(focused: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: 11, style: .continuous)
        return textFieldStyle(.plain)
            .padding(.horizontal, 12).frame(minHeight: 40)
            .background(Color.well, in: shape)
            .overlay(shape.strokeBorder(focused ? Color.actionInk.opacity(0.75) : Color.hairline,
                                        lineWidth: focused ? 1.5 : 0.6).allowsHitTesting(false))
    }
}

struct ActionStyle: ButtonStyle {
    enum Tone { case primary, secondary, quiet, destructive, remove }
    let tone: Tone
    var compact = false
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var hovering = false

    init(prominent: Bool = false) { tone = prominent ? .primary : .secondary }
    init(_ tone: Tone, compact: Bool = false) { self.tone = tone; self.compact = compact }

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        let solid = tone == .primary || tone == .destructive
        let danger = tone == .destructive || tone == .remove
        let fill = danger ? Color.critical : Color.ink
        let ghost = tone == .quiet
        let shape = Capsule()
        let active = hovering && enabled
        return configuration.label
            .font(.system(size: compact ? 12 : 13, weight: .medium))
            .lineLimit(1)
            .foregroundStyle(solid ? Color.onAction : danger ? Color.critical : Color.ink)
            .padding(.horizontal, ghost ? 8 : compact ? 11 : 15)
            .frame(minWidth: compact ? 30 : 36, minHeight: compact ? 30 : 36)
            .background {
                if solid {
                    shape.fill(fill.gradient)
                        .overlay(shape.strokeBorder(Color.white.opacity(0.16), lineWidth: 0.8))
                        .shadow(color: fill.opacity(0.14), radius: 3, y: 1)
                } else if !ghost {
                    shape.fill(danger ? fill.opacity(0.075) : Color.surface)
                        .overlay(shape.strokeBorder(danger ? fill.opacity(0.14) : Color.ink.opacity(0.15)))
                        .shadow(color: .black.opacity(0.04), radius: 1, y: 1)
                }
                shape.fill((solid ? Color.onAction : fill).opacity(pressed ? 0.13 : active ? 0.07 : 0))
            }
            .contentShape(shape)
            .opacity(enabled ? 1 : 0.48)
            .scaleEffect(pressed && !reduced ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: pressed)
            .animation(.easeOut(duration: 0.12), value: active)
            .onHover { hovering = $0 }
    }
}

struct SidebarStyle: ButtonStyle {
    let selected: Bool
    @State private var hovering = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(Color.ink)
            .background {
                RoundedRectangle(cornerRadius: 9, style: .continuous)
                    .fill(Color.ink.opacity(selected ? 0.075 : hovering ? 0.045 : 0))
            }
            .opacity(configuration.isPressed ? 0.7 : 1)
            .animation(.easeOut(duration: 0.1), value: hovering)
            .onHover { hovering = $0 }
    }
}

struct SheetHeading: View {
    let title: String
    let symbol: String
    var subtitle: String? = nil

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .medium))
                .foregroundStyle(.white).frame(width: 38, height: 38)
                .background(LinearGradient(colors: [Color(red: 1, green: 0.57, blue: 0.29), Color(red: 0.86, green: 0.26, blue: 0.06)],
                                           startPoint: .topLeading, endPoint: .bottomTrailing),
                            in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                .shadow(color: Color.vermilion.opacity(0.18), radius: 3, y: 2)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(size: 18, weight: .semibold)).tracking(-0.4)
                    .lineLimit(1).truncationMode(.middle).accessibilityAddTraits(.isHeader)
                if let subtitle { Text(subtitle).foregroundStyle(Color.muted).lineLimit(2) }
            }
        }
    }
}

struct ChoiceBar<Value: Hashable, Content: View>: View {
    let values: [Value]
    @Binding var selection: Value
    var expanded = false
    @ViewBuilder let label: (Value) -> Content
    @Namespace private var highlight
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        HStack(spacing: 2) {
            ForEach(values, id: \.self) { value in
                let selected = value == selection
                Button { selection = value } label: {
                    label(value)
                        .font(.system(size: 13, weight: .medium))
                        .lineLimit(1).foregroundStyle(selected ? Color.ink : Color.muted)
                        .padding(.horizontal, 11)
                        .frame(maxWidth: expanded ? .infinity : nil, minHeight: expanded ? 34 : 30)
                        .background {
                            if selected {
                                Capsule().fill(Color.surface)
                                    .overlay(Capsule().strokeBorder(Color.hairline, lineWidth: 0.6))
                                    .shadow(color: .black.opacity(0.07), radius: 1.5, y: 1)
                                    .matchedGeometryEffect(id: "selection", in: highlight)
                            }
                        }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .padding(3)
        .background(Color.ink.opacity(0.055), in: Capsule())
        .animation(reduced ? nil : .snappy(duration: 0.18), value: selection)
    }
}

struct SearchBox: View {
    let placeholder: String
    @Binding var text: String
    var shortcut = true
    var autofocus = false
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 8) {
            Button { focused = true } label: {
                Image(systemName: "magnifyingglass").foregroundStyle(Color.muted).frame(width: 18, height: 28)
            }
            .buttonStyle(.plain)
            .keyboardShortcut(shortcut ? KeyboardShortcut("f") : nil)
            .accessibilityLabel(placeholder)
            TextField(placeholder, text: $text)
                .font(.system(size: 14)).textFieldStyle(.plain).focused($focused)
                .autocorrectionDisabled().onExitCommand {
                    if text.isEmpty { focused = false } else { text = "" }
                }
            if !text.isEmpty {
                Button { text = ""; focused = true } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(Color.muted)
                        .frame(width: 22, height: 30)
                }.buttonStyle(.plain).accessibilityLabel(tr("Limpar busca", "Clear search"))
            } else if shortcut && !focused {
                Text("⌘F").font(.caption.weight(.medium)).foregroundStyle(Color.muted).accessibilityHidden(true)
            }
        }
        .fieldSurface(focused: focused)
        .contentShape(Rectangle()).onTapGesture { focused = true }
        .onAppear { if autofocus { focused = true } }
    }
}

struct CheckBox: View {
    let checked: Bool
    var partial = false
    var body: some View {
        RoundedRectangle(cornerRadius: 5, style: .continuous)
            .fill(checked || partial ? Color.ink : Color.surface)
            .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(Color.ink.opacity(checked || partial ? 0 : 0.3)))
            .frame(width: 18, height: 18)
            .overlay {
                if checked || partial {
                    Image(systemName: partial ? "minus" : "checkmark")
                        .font(.system(size: 10, weight: .bold)).foregroundStyle(Color.onAction)
                }
            }
            .accessibilityHidden(true)
    }
}

struct SwitchStyle: ToggleStyle {
    @Environment(\.accessibilityReduceMotion) private var reduced
    func makeBody(configuration: Configuration) -> some View {
        Button { configuration.isOn.toggle() } label: {
            HStack(spacing: 10) {
                configuration.label
                Spacer(minLength: 6)
                Capsule().fill(configuration.isOn ? Color.ink : Color.muted.opacity(0.32))
                    .frame(width: 38, height: 23)
                    .overlay(alignment: configuration.isOn ? .trailing : .leading) {
                        Circle().fill(configuration.isOn ? Color.onAction : Color.surface)
                            .shadow(color: .black.opacity(0.14), radius: 1, y: 1).padding(2.5)
                    }
                    .animation(reduced ? nil : .snappy(duration: 0.18), value: configuration.isOn)
            }
            .frame(minHeight: 34).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
    }
}

/// Hide the platform's tinted drop-down chrome while keeping its keyboard and VoiceOver menu behavior.
struct PillMenu<Content: View>: View {
    let title: String
    var symbol: String?
    var iconOnly = false
    @ViewBuilder let content: () -> Content
    @State private var hovered = false

    var body: some View {
        Menu(content: content) {
            HStack(spacing: 7) {
                if let symbol { Image(systemName: symbol).frame(width: 16) }
                if !iconOnly {
                    Text(title).lineLimit(1).truncationMode(.middle)
                    Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Color.muted)
                }
            }
            .font(.system(size: 13, weight: .medium)).foregroundStyle(Color.ink)
            .padding(.horizontal, iconOnly ? 0 : 13).frame(minWidth: 36, minHeight: 36)
            .background(Color.ink.opacity(hovered ? 0.095 : iconOnly ? 0 : 0.055), in: Capsule())
            .contentShape(Capsule())
        }
        .menuStyle(.borderlessButton).menuIndicator(.hidden)
        .fixedSize(horizontal: iconOnly, vertical: true)
        .frame(minWidth: 36, minHeight: 36).tint(Color.ink)
        .background(Color.ink.opacity(hovered ? 0.06 : 0), in: Capsule())
        .onHover { hovered = $0 }.accessibilityLabel(title).help(title)
    }
}

func availableLabel(_ count: Int) -> String {
    tr(count == 1 ? "1 disponível" : "\(count) disponíveis", "\(count) available")
}

/// Selects just the eligible rows in the current filter. Selections outside it are preserved.
struct SelectVisible<ID: Hashable>: View {
    let ids: Set<ID>
    @Binding var selection: Set<ID>
    var filtered = false
    var compact = false

    var body: some View {
        let marked = selection.intersection(ids).count
        let all = marked > 0 && marked == ids.count
        let title = filtered ? tr("Selecionar resultados", "Select results") : tr("Selecionar tudo", "Select all")
        let label = all ? tr("Desmarcar", "Deselect") : title
        Button {
            if all { selection.subtract(ids) } else { selection.formUnion(ids) }
        } label: {
            HStack(spacing: 8) {
                CheckBox(checked: all, partial: marked > 0 && !all)
                if !compact { Text(label).fontWeight(.medium).lineLimit(1) }
            }.frame(minWidth: 26, minHeight: 32).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(ids.isEmpty)
        .accessibilityLabel(label).accessibilityValue("\(marked) / \(ids.count)").help(label)
    }
}

/// A readable single-choice menu with a checkmark and enough space for agent names.
struct OptionMenu<Value: Hashable>: View {
    let values: [Value]
    @Binding var selection: Value
    var symbol: String?
    var brand: ((Value) -> Provider?)?
    let title: (Value) -> String
    @State private var open = false

    var body: some View {
        Button { open.toggle() } label: {
            HStack(spacing: 8) {
                if let provider = brand?(selection) {
                    ProviderIcon(provider, size: 20)
                } else if let symbol { Image(systemName: symbol).foregroundStyle(Color.muted) }
                Text(title(selection)).truncationMode(.middle)
                Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Color.muted)
            }
        }
        .buttonStyle(ActionStyle()).help(title(selection))
        .popover(isPresented: $open, arrowEdge: .bottom) {
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(values, id: \.self) { option in
                        Button {
                            selection = option
                            open = false
                        } label: {
                            HStack(spacing: 9) {
                                if let provider = brand?(option) { ProviderIcon(provider, size: 22) }
                                Text(title(option)).lineLimit(1).truncationMode(.middle)
                                Spacer(minLength: 12)
                                if option == selection {
                                    Image(systemName: "checkmark").font(.callout.bold()).foregroundStyle(Color.actionInk)
                                }
                            }.padding(.horizontal, 10).frame(height: 34).contentShape(Rectangle())
                        }.buttonStyle(SidebarStyle(selected: option == selection))
                            .accessibilityAddTraits(option == selection ? .isSelected : [])
                            .help(title(option))
                    }
                }.padding(6)
            }
            .frame(width: 248, height: min(330, CGFloat(values.count) * 36 + 12))
            .onExitCommand { open = false }
        }
    }
}
