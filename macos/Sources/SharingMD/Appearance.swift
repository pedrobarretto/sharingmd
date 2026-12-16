import AppKit
import SwiftUI

enum Appearance: String, CaseIterable {
    case light, dark, system

    var title: String {
        switch self {
        case .light: "Claro"
        case .dark: "Escuro"
        case .system: "Sistema"
        }
    }

    var scheme: ColorScheme? {
        switch self {
        case .light: .light
        case .dark: .dark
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

    static let paper = adaptive(0xFAF9F6, 0x191A18)
    static let surface = adaptive(0xFFFFFF, 0x232421)
    static let ink = adaptive(0x23231F, 0xF5F4EF)
    static let muted = adaptive(0x696860, 0xB6B6AD)
    static let vermilion = adaptive(0xE65327, 0xFF9068)
    static let actionInk = adaptive(0xC54018, 0xFF9068)
    static let onAction = adaptive(0xFFFFFF, 0x191A18)
    static let connected = adaptive(0x23704D, 0x7FDBAC)
    static let hairline = Color.ink.opacity(0.12)
}

extension View {
    func raisedSurface(radius: CGFloat = 12) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        return background {
            shape.fill(Color.surface)
                .shadow(color: .black.opacity(0.045), radius: 5, y: 2)
                .overlay(shape.strokeBorder(Color.hairline, lineWidth: 1))
        }
    }
}

struct ActionStyle: ButtonStyle {
    let prominent: Bool
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var hovering = false

    init(prominent: Bool = false) {
        self.prominent = prominent
    }

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
        let pressed = configuration.isPressed
        return configuration.label
            .font(.body.weight(.medium))
            .foregroundStyle(prominent ? Color.onAction : Color.ink)
            .padding(.horizontal, 13).frame(minHeight: 32)
            .background {
                shape.fill(prominent ? Color.actionInk : Color.surface)
                    .overlay(shape.fill(Color.black.opacity(pressed ? 0.13 : hovering && enabled ? 0.06 : 0)))
                    .overlay(shape.strokeBorder(Color.hairline, lineWidth: 1))
                    .shadow(color: .black.opacity(0.06), radius: 1, y: 1)
            }
            .contentShape(shape)
            .opacity(enabled ? 1 : 0.5)
            .scaleEffect(pressed && !reduced ? 0.97 : 1)
            .animation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.13), value: pressed)
            .onHover { hovering = $0 }
    }
}

struct SheetHeading: View {
    let title: String
    let symbol: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 18, weight: .medium))
                .foregroundStyle(Color.actionInk)
                .frame(width: 38, height: 38)
                .background(Color.vermilion.opacity(0.11), in: RoundedRectangle(cornerRadius: 11))
                .accessibilityHidden(true)
            Text(title).font(.title2.bold()).lineLimit(1).truncationMode(.middle)
                .accessibilityAddTraits(.isHeader)
        }
    }
}

struct Notice: View {
    let text: String
    var success = false

    var body: some View {
        let color = success ? Color.connected : Color.red
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: success ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                .foregroundStyle(color)
                .accessibilityLabel(success ? "Sucesso" : "Erro")
            ViewThatFits(in: .vertical) {
                Text(text).fixedSize(horizontal: false, vertical: true)
                ScrollView { Text(text).frame(maxWidth: .infinity, alignment: .leading) }
            }
            .textSelection(.enabled)
        }
        .frame(maxWidth: .infinity, maxHeight: 86, alignment: .leading)
        .padding(12)
        .background(color.opacity(0.09), in: RoundedRectangle(cornerRadius: 10))
        .transition(.opacity)
    }
}
