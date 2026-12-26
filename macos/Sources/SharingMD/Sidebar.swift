import AppKit
import SharingCore
import SwiftUI

enum Page: Hashable, CaseIterable {
    case library(Kind), graph, usage, status, installed, agents, sync

    static let allCases: [Page] = [.usage, .status, .library(.memories), .graph, .library(.skills),
                                   .library(.mcps), .installed, .agents, .sync]

    var symbol: String {
        switch self {
        case .library(let kind): kind.symbol
        case .graph: "point.3.connected.trianglepath.dotted"
        case .status: "waveform.path.ecg"
        case .usage: "chart.xyaxis.line"
        case .installed: "server.rack"
        case .agents: "person.2"
        case .sync: "arrow.triangle.2.circlepath"
        }
    }

    var title: String {
        switch self {
        case .library(let kind): kind.title
        case .graph: tr("Grafo de memórias", "Memory graph")
        case .status: tr("Conexões", "Connections")
        case .usage: tr("Uso", "Usage")
        case .installed: tr("MCPs instalados", "Installed MCPs")
        case .agents: tr("Agentes", "Agents")
        case .sync: tr("Sincronização", "Sync")
        }
    }
}

struct Sidebar: View {
    let library: Library
    let page: Page
    let grouped: [Kind: [Item]]
    let syncing: Bool
    let syncIssue: String?
    let editing: Bool
    @Binding var appearance: Appearance
    let navigate: (Page) -> Void
    let search: () -> Void
    @EnvironmentObject private var updates: AppUpdates
    @AppStorage(AppLanguage.key) private var language = AppLanguage.preferred
    @State private var settings = false

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 8) {
                        BrandMark(size: 32)
                        Text("SharingMD").font(.system(size: 16, weight: .semibold)).tracking(-0.5)
                    }
                    .padding(.horizontal, 5).padding(.vertical, 10)
                    Button(action: search) {
                        HStack(spacing: 10) {
                            Image(systemName: "magnifyingglass").frame(width: 16)
                            Text(tr("Buscar", "Search"))
                            Spacer()
                            Text("⌘K").font(.callout.weight(.medium))
                        }
                        .foregroundStyle(Color.muted)
                        .padding(.horizontal, 10).frame(height: 34)
                        .background(Color.ink.opacity(0.045), in: RoundedRectangle(cornerRadius: 10))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).keyboardShortcut("k")
                    .help(tr("Buscar na biblioteca (⌘K)", "Search library (⌘K)")).padding(.bottom, 8)
                    row(.usage)
                    row(.status)
                    heading(tr("Biblioteca", "Library"))
                    ForEach(Kind.allCases) { value in
                        row(.library(value), count: grouped[value]?.count ?? 0)
                        if value == .memories { row(.graph) }
                    }
                    heading(tr("Integrações", "Integrations"))
                    row(.installed)
                    row(.agents)
                    row(.sync)
                        .disabled(syncing)
                }.padding(.horizontal, 11).padding(.bottom, 8)
            }
            footer
        }
    }

    private func heading(_ title: String) -> some View {
        Text(title).font(.system(size: 11.5, weight: .medium)).foregroundStyle(Color.muted)
            .padding(.leading, 10).padding(.top, 14).padding(.bottom, 5)
    }

    private func row(_ destination: Page, count: Int? = nil) -> some View {
        let active = page == destination
        return Button { navigate(destination) } label: {
            HStack(spacing: 10) {
                Image(systemName: destination == .sync && syncIssue != nil ? "exclamationmark.triangle" : destination.symbol).frame(width: 17)
                    .foregroundStyle(destination == .sync && syncIssue != nil ? Color.caution : active ? .ink : .muted)
                Text(destination.title).font(.system(size: 13.5, weight: active ? .semibold : .regular)).lineLimit(1)
                Spacer(minLength: 0)
                if let count, count > 0 {
                    Text(count, format: .number).font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
                }
                if destination == .sync && syncing { BusyMark(size: 13) }
            }
            .padding(.horizontal, 10).frame(height: 35)
            .contentShape(Rectangle())
        }
        .buttonStyle(SidebarStyle(selected: active))
        .overlay(alignment: .leading) {
            if active { Capsule().fill(Color.vermilion).frame(width: 3, height: 16).allowsHitTesting(false) }
        }
        .accessibilityAddTraits(active ? .isSelected : [])
        .help(destination == .sync ? syncIssue ?? destination.title : destination.title)
    }

    private var footer: some View {
        VStack(spacing: 8) {
            if let version = updates.availableVersion {
                Button { updates.check() } label: {
                    Label(tr("Atualizar para \(version)", "Update to \(version)"), systemImage: "arrow.down.circle")
                        .frame(maxWidth: .infinity)
                }
                .primaryActionStyle()
                .disabled(!updates.canCheck || syncing || editing)
                .help(tr("Revisar antes de instalar", "Review the update before installing"))
            }
            Divider()
            HStack(spacing: 2) {
                Button { NSWorkspace.shared.open(library.root) } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "folder")
                        Text(tr("Pasta local", "Local library")).lineLimit(1)
                        Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(Color.muted)
                    }
                }
                .buttonStyle(ActionStyle(.quiet))
                .help(tr("Mostrar no Finder — ", "Show in Finder — ") + library.root.path)
                Spacer(minLength: 0)
                Button { settings.toggle() } label: {
                    Image(systemName: "gearshape").font(.system(size: 15))
                }
                .accessibilityLabel(tr("Preferências", "Preferences"))
                .help(tr("Idioma e aparência", "Language and appearance"))
                .buttonStyle(ActionStyle(.quiet))
                .popover(isPresented: $settings, arrowEdge: .top) { preferences }
            }
        }.padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 8)
    }

    private var preferences: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(tr("Idioma", "Language")).fontWeight(.medium)
            ChoiceBar(values: [AppLanguage.english, .portuguese], selection: $language, expanded: true) {
                Text($0 == .portuguese ? "Português" : "English")
            }.disabled(syncing || editing)
            Text(tr("Aparência", "Appearance")).fontWeight(.medium).padding(.top, 6)
            ChoiceBar(values: Appearance.allCases, selection: $appearance, expanded: true) { mode in
                Label(mode.title, systemImage: mode.symbol)
            }
            #if SHARINGMD_APP
            if let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String {
                Divider()
                HStack {
                    Text("SharingMD \(version)").font(.callout).foregroundStyle(Color.muted)
                    Spacer()
                    if updates.isEnabled {
                        Button(tr("Buscar atualizações", "Check for updates")) { settings = false; updates.check() }
                            .buttonStyle(ActionStyle(.secondary, compact: true))
                            .disabled(!updates.canCheck || syncing || editing)
                    }
                }
            }
            #endif
        }
        .padding(18).frame(width: 390).foregroundStyle(Color.ink)
    }
}
