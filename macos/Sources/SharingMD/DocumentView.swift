import AppKit
import SharingCore
import SwiftUI

struct DocumentView: View {
    let item: Item
    let items: [Item]
    let navigate: (Item) -> Void
    let edit: () -> Void
    let reveal: () -> Void
    let delete: () -> Void
    // The login appears with its server when the view can reach the library.
    var library: Library? = nil
    var working: Binding<Bool> = .constant(false)
    var configure: (Agent) -> Void = { _ in }

    @State private var copied = false
    @AppStorage("showServerSource") private var serverSource = false
    @AppStorage("showMemorySource") private var memorySource = false
    @AppStorage("showSkillSource") private var skillSource = false
    @Environment(\.accessibilityReduceMotion) private var reduced

    private var fileName: String {
        item.kind == .skills ? item.name + "/SKILL.md" : item.name + item.kind.suffix
    }

    private var source: Binding<Bool> {
        switch item.kind {
        case .skills: $skillSource
        case .memories: $memorySource
        case .mcps: $serverSource
        }
    }

    private var displayMode: some View {
        ChoiceBar(values: [false, true], selection: source) { raw in
            if item.kind == .mcps {
                Label(raw ? "JSON" : "Resumo", systemImage: raw ? "curlybraces" : "list.bullet")
            } else {
                Label(raw ? "Markdown" : "Leitura", systemImage: raw ? "chevron.left.forwardslash.chevron.right" : "book")
            }
        }
        .fixedSize()
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                displayMode
                Spacer(minLength: 0)
                Button {
                    let pasteboard = NSPasteboard.general
                    pasteboard.clearContents()
                    copied = pasteboard.setString(item.source, forType: .string)
                } label: {
                    Image(systemName: copied ? "checkmark" : "doc.on.doc")
                        .foregroundStyle(copied ? Color.connected : Color.muted)
                        .frame(width: 24, height: 24)
                        .contentShape(Rectangle())
                        .id(copied)
                        .transition(reduced ? .opacity : .scale(scale: 0.9).combined(with: .opacity))
                }
                .buttonStyle(.borderless)
                .animation(.easeOut(duration: 0.15), value: copied)
                .accessibilityLabel(copied ? "Copiado" : "Copiar conteúdo do arquivo")
                .help(copied ? "Copiado" : "Copiar conteúdo do arquivo")
                .task(id: copied) {
                    guard copied else { return }
                    try? await Task.sleep(for: .seconds(1.6))
                    if !Task.isCancelled { copied = false }
                }
                Menu {
                    Button("Mostrar no Finder", systemImage: "folder", action: reveal)
                    Divider()
                    Button("Excluir…", systemImage: "trash", role: .destructive, action: delete)
                } label: {
                    Label("Mais ações", systemImage: "ellipsis.circle")
                }
                .labelStyle(.iconOnly).menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                .help("Mais ações")
                Button(action: edit) {
                    ViewThatFits(in: .horizontal) {
                        Label("Editar", systemImage: "pencil").fixedSize()
                        Image(systemName: "pencil").accessibilityLabel("Editar")
                    }
                }
                .primaryActionStyle().keyboardShortcut("e")
                .help("Editar (⌘E)")
            }
            .padding(.horizontal, 14).frame(height: 62)
            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HStack(spacing: 14) {
                        if item.kind == .mcps {
                            ProviderIcon(endpoint: item.summary, size: 46)
                        }
                        VStack(alignment: .leading, spacing: 8) {
                            Text(item.title)
                                .font(.system(size: 25, weight: .semibold)).tracking(-0.5)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilityAddTraits(.isHeader)
                            Text(fileName)
                                .font(.callout.monospaced()).lineLimit(1)
                                .truncationMode(.middle).help(fileName)
                                .foregroundStyle(Color.muted)
                            Text(item.modified, format: .dateTime.day().month(.abbreviated).year().hour().minute())
                                .font(.callout).foregroundStyle(Color.muted)
                        }
                    }
                    Divider()
                    if let library, item.oauthEndpoint != nil {
                        ServerLogin(library: library, item: item, working: working, configure: configure)
                    }
                    if item.kind == .mcps && !serverSource,
                       let config = try? JSONDecoder().decode(ServerSummary.Configuration.self, from: Data(item.body.utf8)) {
                        ServerSummary(config: config)
                    } else if item.kind == .skills && !skillSource, let skill = try? SkillDocument(item.body) {
                        Text(verbatim: skill.description).foregroundStyle(Color.muted).lineSpacing(4)
                        MarkdownReader(source: skill.markdown)
                    } else if item.kind == .memories && !memorySource {
                        Text(verbatim: item.body)
                            .font(.system(size: 15)).lineSpacing(6)
                            .fixedSize(horizontal: false, vertical: true)
                    } else {
                        Text(verbatim: item.source)
                            .font(.system(size: 13, design: .monospaced)).lineSpacing(5)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if item.kind == .memories && !memorySource {
                        references
                    }
                }
                .textSelection(.enabled)
                .padding(28)
                .frame(maxWidth: 760, alignment: .leading)
                .animation(reduced ? nil : .easeOut(duration: 0.15), value: source.wrappedValue)
                .frame(maxWidth: .infinity)
            }
        }
        .background(Color.surface)
        .foregroundStyle(Color.ink)
    }

    @ViewBuilder private var references: some View {
        let memories = items.filter { $0.kind == .memories }
        let incoming = memories.filter { $0.links.contains(item.name) }
        let byName = Dictionary(uniqueKeysWithValues: memories.map { ($0.name, $0) })
        if !item.links.isEmpty || !incoming.isEmpty {
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                if !item.links.isEmpty {
                    Label("Nesta memória", systemImage: "link").font(.headline)
                    ForEach(item.links, id: \.self) { name in
                        if let target = byName[name] {
                            reference(target)
                        } else {
                            Text("[[\(name)]] · Memória ausente").foregroundStyle(Color.muted)
                        }
                    }
                }
                if !incoming.isEmpty {
                    Label("Mencionada em", systemImage: "arrow.turn.down.right").font(.headline)
                        .padding(.top, item.links.isEmpty ? 0 : 6)
                    ForEach(incoming) { reference($0) }
                }
            }.textSelection(.disabled)
        }
    }

    private func reference(_ target: Item) -> some View {
        Button { navigate(target) } label: {
            HStack(spacing: 8) {
                Text(verbatim: target.title).lineLimit(1)
                Spacer()
                Text(verbatim: target.name).font(.caption.monospaced()).lineLimit(1).foregroundStyle(Color.muted)
                Image(systemName: "chevron.right").font(.caption)
            }.contentShape(Rectangle())
        }.buttonStyle(.link).help(target.title)
    }
}

private struct ServerSummary: View {
    struct Configuration: Decodable {
        let url: String?
        let tokenEnv: String?
        let command: String?
        let args: [String]?
        let env: [String]?
    }

    let config: Configuration

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if let url = config.url {
                field("Endereço HTTP", value: url)
                if let token = config.tokenEnv {
                    field("Variável do token", value: token)
                }
            } else if let command = config.command {
                field("Comando local · stdio", value: command)
                if let args = config.args, !args.isEmpty {
                    field("Argumentos", value: args.joined(separator: "\n"))
                }
                if let variables = config.env, !variables.isEmpty {
                    field("Variáveis de ambiente", value: variables.joined(separator: "\n"))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func field(_ title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.callout.weight(.medium)).foregroundStyle(Color.muted)
            Text(verbatim: value).font(.body.monospaced()).lineSpacing(4)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
