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
    var revision = 0
    var checks = ConnectionChecks()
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

    private func displayMode(compact: Bool) -> some View {
        ChoiceBar(values: [false, true], selection: source) { raw in
            if item.kind == .mcps {
                Label(raw ? "JSON" : tr("Resumo", "Summary"), systemImage: raw ? "curlybraces" : "list.bullet")
            } else {
                Label(raw ? "Markdown" : tr("Leitura", "Reading"), systemImage: raw ? "chevron.left.forwardslash.chevron.right" : "book")
            }
        }
        .labelStyle(ModeLabel(compact: compact)).fixedSize()
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                ViewThatFits(in: .horizontal) {
                    displayMode(compact: false)
                    displayMode(compact: true)
                }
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
                .buttonStyle(ActionStyle(.quiet))
                .animation(.easeOut(duration: 0.15), value: copied)
                .accessibilityLabel(copied ? tr("Copiado", "Copied") : tr("Copiar conteúdo do arquivo", "Copy file contents"))
                .help(copied ? tr("Copiado", "Copied") : tr("Copiar conteúdo do arquivo", "Copy file contents"))
                .task(id: copied) {
                    guard copied else { return }
                    try? await Task.sleep(for: .seconds(1.6))
                    if !Task.isCancelled { copied = false }
                }
                PillMenu(title: tr("Mais ações", "More actions"), symbol: "ellipsis", iconOnly: true) {
                    Button(tr("Mostrar no Finder", "Show in Finder"), systemImage: "folder", action: reveal)
                    Divider()
                    Button(tr("Excluir…", "Delete…"), systemImage: "trash", role: .destructive, action: delete)
                }
                Button(action: edit) {
                    ViewThatFits(in: .horizontal) {
                        Label(tr("Editar", "Edit"), systemImage: "pencil").fixedSize()
                        Image(systemName: "pencil").accessibilityLabel(tr("Editar", "Edit"))
                    }
                }
                .primaryActionStyle().keyboardShortcut("e")
                .help(tr("Editar (⌘E)", "Edit (⌘E)"))
            }
            .padding(.horizontal, 15).frame(height: 64)
            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HStack(spacing: 14) {
                        if item.kind != .memories {
                            ProviderIcon(item: item, size: 48)
                        }
                        VStack(alignment: .leading, spacing: 5) {
                            Text(verbatim: item.title)
                                .font(.system(size: 24, weight: .semibold)).tracking(-0.5)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilityAddTraits(.isHeader)
                            Text(verbatim: fileName)
                                .font(.callout.monospaced()).lineLimit(1)
                                .truncationMode(.middle).help(fileName)
                                .foregroundStyle(Color.muted)

                        }
                    }
                    if let library, item.kind == .skills {
                        SkillAccess(library: library, item: item, configure: configure)
                            .id(revision)
                            .textSelection(.disabled)
                    }
                    Divider()
                    if let library, item.kind == .mcps {
                        ServerLogin(library: library, item: item, working: working, configure: configure, checks: checks,
                                    libraryRevision: revision)
                    }
                    if item.kind == .mcps && !serverSource,
                       let config = try? JSONDecoder().decode(ServerSummary.Configuration.self, from: Data(item.body.utf8)) {
                        ServerSummary(config: config)
                    } else if item.kind == .skills && !skillSource, let skill = try? SkillDocument(item.body) {
                        Text(verbatim: skill.description).foregroundStyle(Color.muted).lineSpacing(4)
                        MarkdownReader(source: skill.markdown)
                    } else if item.kind == .memories && !memorySource {
                        let links = Set(item.links)
                        let targets = items.filter { $0.kind == .memories && links.contains($0.name) }
                        let names = Dictionary(uniqueKeysWithValues: targets.map { ($0.name, $0.title) })
                        MarkdownReader(source: item.body, titles: names) { id in
                            if let target = targets.first(where: { $0.name == id }) { navigate(target) }
                        }
                    } else {
                        Text(verbatim: item.source)
                            .font(.system(size: 13, design: .monospaced)).lineSpacing(5)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if item.kind == .memories && !memorySource {
                        references
                    }
                    HStack(spacing: 6) {
                        Image(systemName: "clock")
                        Text(item.modified, format: .dateTime.day().month(.abbreviated).year().hour().minute())
                    }.font(.callout).foregroundStyle(Color.muted)
                }
                .textSelection(.enabled)
                .padding(.horizontal, 25).padding(.vertical, 24)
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
                    Label(tr("Nesta memória", "In this memory"), systemImage: "link").font(.headline)
                    ForEach(item.links, id: \.self) { name in
                        if let target = byName[name] {
                            reference(target)
                        } else {
                            Text(tr("[[\(name)]] · Memória ausente", "[[\(name)]] · Missing memory")).foregroundStyle(Color.muted)
                        }
                    }
                }
                if !incoming.isEmpty {
                    Label(tr("Mencionada em", "Mentioned in"), systemImage: "arrow.turn.down.right").font(.headline)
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
        }.buttonStyle(ActionStyle(.quiet)).help(target.title)
    }
}

struct ServerSummary: View {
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
                field(tr("Endereço HTTP", "HTTP address"), value: url)
                if let token = config.tokenEnv {
                    field(tr("Variável do token", "Token variable"), value: token)
                }
            } else if let command = config.command {
                field(tr("Comando local · stdio", "Local command · stdio"), value: command)
                if let args = config.args, !args.isEmpty {
                    field(tr("Argumentos", "Arguments"), value: args.joined(separator: "\n"))
                }
                if let variables = config.env, !variables.isEmpty {
                    field(tr("Variáveis de ambiente", "Environment variables"), value: variables.joined(separator: "\n"))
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

private struct ModeLabel: LabelStyle {
    let compact: Bool

    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 6) {
            configuration.icon
            if !compact { configuration.title }
        }
        .accessibilityRepresentation { configuration.title }
    }
}

private struct SkillAccess: View {
    let library: Library
    let item: Item
    let configure: (Agent) -> Void
    @State private var records: [AgentRecord]?
    @State private var problem: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(tr("Acesso dos agentes", "Agent access")).font(.callout.weight(.medium)).foregroundStyle(Color.muted)
            if let problem {
                Notice(text: problem)
            } else if let records {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { actions(records) }.fixedSize()
                    VStack(alignment: .leading, spacing: 6) { actions(records) }
                }
            } else { BusyMark() }
        }
        .task(id: item.version) {
            do { records = try await library.perform { try $0.agentRecords() } }
            catch { if !Task.isCancelled { problem = error.localizedDescription } }
        }
    }

    @ViewBuilder private func actions(_ records: [AgentRecord]) -> some View {
        ForEach(Agent.allCases) { agent in
            let record = records.first { $0.agent == agent }
            let status = status(record)
            Button { configure(agent) } label: {
                HStack(spacing: 6) {
                    ProviderIcon(agent: agent, size: 21)
                    Text(agent.title)
                    Text(status.title).foregroundStyle(status.tone.color)
                    Image(systemName: "chevron.right").font(.caption2).foregroundStyle(Color.muted)
                }
            }.buttonStyle(ActionStyle(.secondary, compact: true))
                .help(tr("Ver a última configuração aplicada e revisar permissões", "Review the last configuration applied and update access"))
        }
    }

    private func status(_ record: AgentRecord?) -> (title: String, tone: Severity) {
        guard let record else { return (tr("Configurar", "Set up"), .neutral) }
        if record.disabledSkills.contains(item.name) { return (tr("Desativada", "Disabled"), .neutral) }
        if record.skills[item.name] == item.version { return (tr("Aplicada", "Applied"), .success) }
        return (tr("Pendente", "Pending"), .warning)
    }
}
