import SharingCore
import SwiftUI

struct Listing: Identifiable, Sendable {
    let id: String
    let title: String
    let description: String
    let source: String
    var folder: String?
    var tokenEnv = ""

    var brand: Provider? {
        if folder != nil { return Provider.skill(id) }
        return Provider.server(source) ?? Provider.localServer(source)
    }

    var publisher: Provider? {
        switch source {
        case "openai/skills": .openai
        case "anthropics/skills": .anthropic
        case "vercel-labs/agent-skills": .vercel
        default: nil
        }
    }

    private struct Skill: Decodable {
        let id, title, pt, en, repository, folder: String
    }

    private struct Connector: Decodable {
        let id, title, pt, en, url: String
        let tokenEnv: String?
    }

    private static let curated: [Skill] = {
        let file = Provider.directory.appendingPathComponent("skills.json")
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([Skill].self, from: data)) ?? []
    }()

    private static let connectors: [Connector] = {
        #if SHARINGMD_APP
        guard let file = Bundle.main.resourceURL?.appendingPathComponent("Gateway/official-connectors.json") else { return [] }
        #else
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../src/official-connectors.json").standardizedFileURL
        #endif
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([Connector].self, from: data)) ?? []
    }()

    static var skills: [Listing] {
        curated.map {
            Listing(id: $0.id, title: $0.title, description: tr($0.pt, $0.en), source: $0.repository, folder: $0.folder)
        }
    }

    static var servers: [Listing] {
        connectors.map {
            Listing(id: $0.id, title: $0.title, description: tr($0.pt, $0.en), source: $0.url, tokenEnv: $0.tokenEnv ?? "")
        } + [Listing(id: "playwright", title: "Playwright",
                    description: tr("Automatize o navegador com Node.js.", "Automate the browser with Node.js."),
                    source: "npx -y @playwright/mcp@latest")]
    }

    static func resolve(_ selected: [Listing]) async throws -> (choices: [ImportChoice], sources: [RepositoryImport]) {
        let repos = Set(selected.filter { $0.folder != nil }.map(\.source))
        // One checkout per publisher, capped by the three repositories in the curated catalog.
        let sources = try await withThrowingTaskGroup(of: RepositoryImport.self) { group in
            for repo in repos {
                group.addTask { try await RepositoryImport(GitHubSource(repo), kind: .skills) }
            }
            var results: [RepositoryImport] = []
            for try await repo in group { results.append(repo) }
            return results
        }
        let choices = try selected.map { entry -> ImportChoice in
            guard let folder = entry.folder else {
                return .server(try ServerDefinition(input: entry.source, identifier: entry.id, variables: entry.tokenEnv))
            }
            guard let repo = sources.first(where: { $0.source.repository == entry.source }),
                  let choice = repo.choices.first(where: { $0.name == entry.id && repo.folder(of: $0) == folder }) else {
                throw Failure(tr("Não encontramos \(entry.title) em \(entry.source). Confira a pasta no GitHub.",
                                 "We couldn’t find \(entry.title) in \(entry.source). Check the folder on GitHub."))
            }
            return choice
        }
        return (choices, sources)
    }
}

struct Catalog: View {
    let entries: [Listing]
    let installed: Set<String>
    @Binding var selection: Set<String>
    let browse: (String) -> Void
    let open: (String) -> Void
    @State private var filter = ""

    var body: some View {
        let matches = entries.filter {
            filter.isEmpty || [$0.title, $0.id, $0.description, $0.source].joined(separator: " ").localizedStandardContains(filter)
        }
        let available = Set(matches.map(\.id)).subtracting(installed)
        VStack(spacing: 9) {
            SearchBox(placeholder: tr("Buscar por nome, empresa ou tecnologia", "Search by name, company or technology"),
                      text: $filter, autofocus: true)
            HStack(spacing: 12) {
                SelectVisible(ids: available, selection: $selection, filtered: !filter.isEmpty)
                Spacer()
                if !selection.isEmpty {
                    Button(tr("Limpar seleção", "Clear selection")) { selection = [] }
                        .buttonStyle(ActionStyle(.quiet, compact: true))
                }
                Text(availableLabel(available.count)).foregroundStyle(Color.muted)
            }.padding(.horizontal, 4)
            if matches.isEmpty {
                EmptyState(symbol: "magnifyingglass", title: tr("Nenhum resultado", "No matches"),
                           detail: tr("Tente outro nome ou adicione um endereço diretamente.", "Try another name or add a link directly."))
                    .frame(maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 5) {
                        ForEach(matches) { entry in
                            CatalogRow(entry: entry, installed: installed.contains(entry.id), selected: selection.contains(entry.id),
                                       browse: { browse(entry.source) }, toggle: {
                                if installed.contains(entry.id) { open(entry.id) }
                                else if !selection.insert(entry.id).inserted { selection.remove(entry.id) }
                            })
                        }
                    }.padding(.bottom, 4)
                }
            }
        }
    }
}

private struct CatalogRow: View {
    let entry: Listing
    let installed: Bool
    let selected: Bool
    let browse: () -> Void
    let toggle: () -> Void
    @State private var hovering = false

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Button(action: toggle) {
                HStack(alignment: .top, spacing: 10) {
                    ProviderIcon(entry.brand, size: 38, fallback: entry.title)
                        .overlay(alignment: .bottomTrailing) {
                            if entry.id == "vercel-react-best-practices" {
                                ProviderIcon(.nextjs, size: 19).offset(x: 4, y: 3)
                            }
                        }
                    VStack(alignment: .leading, spacing: 5) {
                        HStack(spacing: 6) {
                            Text(entry.title).font(.system(size: 14, weight: .semibold)).tracking(-0.15).lineLimit(1)
                            Spacer(minLength: 0)
                            if installed {
                                Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.connected).font(.system(size: 17))
                            } else { CheckBox(checked: selected) }
                        }
                        Text(entry.description).font(.system(size: 13)).lineSpacing(2)
                            .lineLimit(2, reservesSpace: true).foregroundStyle(Color.muted)
                    }
                }.contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(selected ? .isSelected : [])
            .help(installed ? tr("Abrir na biblioteca", "Open in library") : entry.description)
            HStack(spacing: 5) {
                if let publisher = entry.publisher {
                    Button(action: browse) {
                        HStack(spacing: 5) {
                            ProviderIcon(publisher, size: 17)
                            Text(entry.source).lineLimit(1).truncationMode(.middle)
                            Image(systemName: "arrow.up.right").font(.caption2)
                        }.contentShape(Rectangle())
                    }.buttonStyle(.plain).help(tr("Ver repositório", "Browse repository"))
                } else {
                    let source = entry.tokenEnv.isEmpty ? entry.source : entry.tokenEnv
                    Text(source).font(.system(size: 11.5, design: .monospaced)).lineLimit(1)
                        .truncationMode(.middle).help(entry.source)
                }
                Spacer(minLength: 0)
                if installed { Text(tr("Na biblioteca", "In library")).foregroundStyle(Color.connected) }
            }
            .frame(height: 20).font(.system(size: 11.5, weight: .medium))
            .foregroundStyle(Color.muted).padding(.leading, 48)
        }
        .padding(.horizontal, 12).padding(.vertical, 11)
        .background {
            let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
            shape.fill(selected ? Color.selectedRow : hovering ? Color.well : Color.clear)
            if selected { shape.strokeBorder(Color.ink.opacity(0.15)) }
        }
        .onHover { hovering = $0 }
    }
}
