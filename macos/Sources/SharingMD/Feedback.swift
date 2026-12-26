import SharingCore
import SwiftUI

enum Severity {
    case neutral, success, warning, error
    var color: Color {
        switch self {
        case .neutral: .muted
        case .success: .connected
        case .warning: .caution
        case .error: .critical
        }
    }
    var symbol: String {
        switch self {
        case .neutral: "info.circle"
        case .success: "checkmark.circle.fill"
        case .warning: "exclamationmark.circle"
        case .error: "exclamationmark.triangle.fill"
        }
    }
}

struct Badge: View {
    let title: String
    var tone: Severity = .neutral
    var dot = false

    init(_ title: String, _ tone: Severity = .neutral, dot: Bool = false) {
        self.title = title
        self.tone = tone
        self.dot = dot
    }

    var body: some View {
        HStack(spacing: 5) {
            if dot { Circle().fill(tone.color).frame(width: 6, height: 6) }
            Text(title).font(.system(size: 11.5, weight: .medium)).lineLimit(1)
        }
        .foregroundStyle(tone.color).padding(.horizontal, 8).frame(height: 22)
        .background(tone.color.opacity(0.095), in: Capsule())
        .help(title)
    }
}

struct Notice: View {
    let text: String
    var success = false
    var tone: Severity = .error
    var retry: (() -> Void)?
    var close: (() -> Void)?

    private var style: Severity { success ? .success : tone }
    var body: some View {
        HStack(alignment: .top, spacing: 9) {
            Image(systemName: style.symbol).font(.system(size: 14, weight: .medium))
                .foregroundStyle(style.color).padding(.top, 3).accessibilityHidden(true)
            ViewThatFits(in: .vertical) {
                Text(text).fixedSize(horizontal: false, vertical: true)
                ScrollView { Text(text).frame(maxWidth: .infinity, alignment: .leading) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .font(.system(size: 13)).lineSpacing(3).textSelection(.enabled)
            .foregroundStyle(Color.ink).padding(.top, 2)
            if let retry {
                Button(tr("Tentar de novo", "Try again"), action: retry)
                    .buttonStyle(.plain).fontWeight(.semibold).foregroundStyle(style.color)
            }
            if let close {
                Button(action: close) { Image(systemName: "xmark").frame(width: 22, height: 20) }
                    .buttonStyle(.plain).foregroundStyle(Color.muted)
                    .accessibilityLabel(tr("Fechar aviso", "Dismiss message"))
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 10)
        .background(style.color.opacity(0.075), in: RoundedRectangle(cornerRadius: 11, style: .continuous))
        .transition(.opacity)
    }
}

struct BusyMark: View {
    var size: CGFloat = 16
    @Environment(\.accessibilityReduceMotion) private var reduced
    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduced)) { clock in
            let phase = clock.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 0.9) / 0.9
            Circle().trim(from: 0.05, to: 0.78)
                .stroke(AngularGradient(colors: [.clear, .vermilion, .actionInk], center: .center),
                        style: StrokeStyle(lineWidth: size * 0.145, lineCap: .round))
                .rotationEffect(.degrees(reduced ? 0 : phase * 360))
                .frame(width: size, height: size)
        }
        .accessibilityLabel(tr("Carregando", "Loading"))
    }
}

/// A single animation clock for the whole placeholder, independent of row count.
struct LoadingRows: View {
    let label: String
    var count = 4
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var pulsing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 9) {
                BusyMark()
                Text(label).fontWeight(.medium).foregroundStyle(Color.muted)
            }
            VStack(spacing: 16) {
                ForEach(0..<count, id: \.self) { index in
                    HStack(spacing: 12) {
                        RoundedRectangle(cornerRadius: 10).frame(width: 38, height: 38)
                        VStack(alignment: .leading, spacing: 8) {
                            Capsule().frame(maxWidth: index % 2 == 0 ? 108 : 142).frame(height: 10)
                            Capsule().frame(maxWidth: index % 3 == 0 ? 265 : 360).frame(height: 8)
                        }.frame(maxWidth: .infinity, alignment: .leading)
                        Capsule().frame(width: 52, height: 20)
                    }
                }
            }
            .foregroundStyle(Color.ink.opacity(pulsing && !reduced ? 0.05 : 0.095))
            .animation(reduced ? nil : .easeInOut(duration: 0.85).repeatForever(), value: pulsing)
            .onAppear { pulsing = true }
            .accessibilityHidden(true)
        }
        .padding(.vertical, 10).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .clipped()
    }
}

/// The three layers echo the folded SharingMD ribbon. They settle once on entry.
struct LibraryArt: View {
    let symbol: String
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var expanded = false

    var body: some View {
        ZStack {
            ForEach(0..<3) { i in
                let tile = RoundedRectangle(cornerRadius: 12, style: .continuous)
                tile.fill(i == 1 ? Color.vermilion.gradient : Color.surface.gradient)
                    .overlay(tile.strokeBorder(i == 1 ? Color.actionInk.opacity(0.25) : Color.ink.opacity(0.17)))
                    .overlay {
                        if i == 2 {
                            Image(systemName: symbol).font(.system(size: 31, weight: .semibold)).foregroundStyle(Color.actionInk)
                        }
                    }
                    .frame(width: 72, height: 72)
                    .rotationEffect(.degrees(45)).scaleEffect(x: 1, y: 0.58)
                    .shadow(color: Color.ink.opacity(0.09), radius: 3, y: 4)
                    .offset(y: CGFloat(1 - i) * (expanded || reduced ? 16 : 4))
            }
            Image(systemName: "sparkle").font(.system(size: 14)).foregroundStyle(Color.vermilion).offset(x: 51, y: -30)
            Image(systemName: "plus").font(.caption.bold()).foregroundStyle(Color.muted).offset(x: -58, y: 11)
        }
        .frame(width: 138, height: 100)
        .animation(reduced ? nil : .spring(duration: 0.38, bounce: 0.12), value: expanded)
        .onAppear { expanded = true }.accessibilityHidden(true)
    }
}

struct EmptyState: View {
    let symbol: String
    let title: String
    let detail: String
    var body: some View {
        VStack(spacing: 8) {
            LibraryArt(symbol: symbol)
            Text(title).font(.system(size: 18, weight: .semibold)).tracking(-0.3)
            Text(detail).font(.system(size: 13)).lineSpacing(3).foregroundStyle(Color.muted)
                .fixedSize(horizontal: false, vertical: true).frame(maxWidth: 360)
        }
        .multilineTextAlignment(.center).frame(maxWidth: .infinity)
    }
}

struct ConfirmAction: View {
    let title: String
    let message: String
    let button: String
    var destructive = true
    var cancel = tr("Cancelar", "Cancel")
    var items: [Item] = []
    let onCancel: () -> Void
    let onConfirm: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.system(size: 17, weight: .semibold)).tracking(-0.3)
                .fixedSize(horizontal: false, vertical: true)
            Text(message).foregroundStyle(Color.muted).lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
            if !items.isEmpty {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(items) { item in
                            HStack(spacing: 9) {
                                ProviderIcon(item: item, size: 24)
                                Text(verbatim: item.title).lineLimit(1).truncationMode(.middle)
                                    .help(item.title + "\n" + item.name)
                                Spacer()
                            }.frame(height: 36)
                        }
                    }.padding(.horizontal, 12).padding(.vertical, 3)
                }.frame(height: CGFloat(min(items.count, 5)) * 36 + 6)
                    .background(Color.well, in: RoundedRectangle(cornerRadius: 11))
            }
            HStack(spacing: 8) {
                Spacer()
                Button(cancel, action: onCancel).buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                Button(button, role: destructive ? .destructive : nil, action: onConfirm)
                    .buttonStyle(ActionStyle(destructive ? .destructive : .primary))
            }.padding(.top, 6)
        }.padding(22).frame(width: 418).background(Color.surface).foregroundStyle(Color.ink)
    }
}
