import SharingCore
import SwiftUI

struct UsageExplorer: View {
    let data: UsageMetrics
    let items: [Item]
    let metric: UsageMetric
    @Binding var tab: UsageList
    @Binding var filter: UsageFilter
    let open: ((Item) -> Void)?
    @State private var search = ""
    @State private var drilldown: String?
    @State private var sort = Sort.count
    @State private var ascending = false
    @State private var failedOnly = false
    @State private var recent: [UsageEvent]?

    private struct Query: Equatable {
        let tab: UsageList
        let text: String
        let failuresOnly: Bool
        let filter: UsageFilter
        let timestamp: Date
    }

    private enum Sort { case count, failures, date }

    private var lists: [UsageList] {
        filter.server.isEmpty ? UsageList.allCases : [.tools, .agents, .recent]
    }

    private var unused: [Item] {
        items.filter {
            switch $0.kind {
            case .memories: false
            case .skills: data.ranks[.skills]?[$0.name] == nil
            case .mcps: data.ranks[.servers]?[$0.name] == nil
            }
        }
    }

    private var results: [UsageRank] {
        let groups = data.ranks[tab] ?? [:]
        return groups.values.filter { matches($0.id) && (!failedOnly || $0.failed > 0) }.sorted {
            if sort == .failures && $0.failed != $1.failed { return ascending ? $0.failed < $1.failed : $0.failed > $1.failed }
            if sort == .date && $0.last != $1.last { return ascending ? $0.last < $1.last : $0.last > $1.last }
            if $0.count == $1.count { return $0.id < $1.id }
            return ascending ? $0.count < $1.count : $0.count > $1.count
        }
    }

    private func matches(_ name: String) -> Bool { search.isEmpty || name.localizedStandardContains(search) }

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 10) {
            ChoiceBar(values: lists, selection: $tab) { Text($0.title) }.fixedSize()
            HStack(spacing: 10) {
                SearchBox(placeholder: tab == .servers ? tr("Buscar MCPs", "Search MCPs") : tr("Buscar em ", "Search ") + tab.title.lowercased(), text: $search)
                if tab != .unused && tab != .skills {
                    Button {
                        failedOnly.toggle()
                    } label: {
                        HStack(spacing: 6) {
                            if failedOnly { Image(systemName: "checkmark") }
                            Text(tr("Com falhas", "With failures"))
                        }
                    }.buttonStyle(ActionStyle(failedOnly ? .primary : .secondary))
                        .accessibilityAddTraits(failedOnly ? .isSelected : [])
                }
                if !data.servers.isEmpty && tab != .skills && tab != .unused {
                    OptionMenu(values: [""] + data.servers, selection: $filter.server, symbol: "powerplug",
                               brand: { Provider.usageServer($0, items: items) }) {
                        $0.isEmpty ? tr("Todos os MCPs", "All MCPs") : $0
                    }.layoutPriority(1)
                }
            }
            switch tab {
            case .unused: missing
            case .recent:
                if let recent { latest(recent) }
                else { BusyMark().frame(height: 30) }
            default: ranking
            }
        }
        .onChange(of: tab) { _, new in
            search = drilldown ?? ""
            drilldown = nil
            if new == .skills || new == .unused { failedOnly = false }
        }
        .onChange(of: metric, initial: true) { _, next in
            failedOnly = next == .errors && tab != .unused && tab != .skills
            sort = next == .errors ? .failures : .count
            ascending = false
            search = ""
        }
        .task(id: Query(tab: tab, text: search, failuresOnly: failedOnly, filter: data.filter, timestamp: data.timestamp)) {
            guard tab == .recent else { recent = nil; return }
            let events = await data.recent(matching: search, failuresOnly: failedOnly)
            if !Task.isCancelled { recent = events }
        }
    }

    @ViewBuilder private var ranking: some View {
        let rows = results
        let largest = Double(rows.map(\.count).max() ?? 1)
        if rows.isEmpty {
            empty
        } else {
            HStack(spacing: 14) {
                Text(tr("Nome", "Name")).frame(maxWidth: .infinity, alignment: .leading)
                order(.date, tr("Último uso", "Last used")).frame(width: 135, alignment: .trailing)
                order(.failures, tr("Falhas", "Failures")).frame(width: 76, alignment: .trailing)
                order(.count, tr("Usos", "Uses")).frame(width: 65, alignment: .trailing)
            }.font(.callout.weight(.medium)).foregroundStyle(Color.muted).padding(.leading, 8).padding(.trailing, 32)
            Divider()
            ForEach(rows) { row in
                rank(row, fraction: Double(row.count) / largest)
            }
            if tab == .servers || tab == .tools, data.total.known != data.total.calls {
                let unknown = data.total.calls - data.total.known
                let calls = unknown == 1 ? tr("1 chamada", "1 call") : tr("\(unknown) chamadas", "\(unknown) calls")
                Text(tr("A taxa de erro exclui \(calls) sem resultado registrado.",
                        "The error rate excludes \(calls) with no recorded outcome."))
                    .foregroundStyle(Color.muted).font(.callout).lineSpacing(2)
            }
        }
    }

    private func order(_ key: Sort, _ label: String) -> some View {
        Button {
            ascending = sort == key ? !ascending : false
            sort = key
        } label: {
            HStack(spacing: 4) {
                if key == sort { Image(systemName: ascending ? "arrow.up" : "arrow.down").font(.caption2.bold()) }
                Text(label).lineLimit(1)
            }.frame(height: 24).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityAddTraits(key == sort ? .isSelected : [])
    }

    private func rank(_ row: UsageRank, fraction: Double) -> some View {
        let agent = Agent.allCases.first { $0.title == row.id }
        let skill = tab == .skills
        let item = items.first { $0.kind == (skill ? .skills : .mcps) && $0.name == row.source }
        let label = tab == .tools && !filter.server.isEmpty ? String(row.id.dropFirst(row.source.count + 3)) : row.id
        return Button {
            if tab == .servers { filter.server = row.source; tab = .tools }
            else if tab == .agents { filter.agent = filter.agent == agent ? nil : agent }
            else if skill, let item, let open { open(item) }
            else { drilldown = row.id; tab = .recent }
        } label: {
            HStack(spacing: 14) {
                HStack(spacing: 10) {
                    if tab == .agents, let agent { ProviderIcon(agent: agent, size: 30) }
                    else if let item { ProviderIcon(item: item, size: 30) }
                    else if skill { ProviderIcon(skill: row.source, size: 30) }
                    else { ProviderIcon(Provider(rawValue: row.source), size: 30, fallback: row.source) }
                    VStack(alignment: .leading, spacing: 6) {
                        Text(verbatim: label).fontWeight(.medium).lineLimit(1).truncationMode(.middle).help(row.id)
                        GeometryReader { geo in
                            Capsule().fill(Color.ink.opacity(0.065))
                                .overlay(alignment: .leading) {
                                    Capsule().fill(Color.vermilion.opacity(0.72))
                                        .frame(width: max(3, geo.size.width * fraction))
                                }
                        }.frame(maxWidth: 255).frame(height: 4).accessibilityHidden(true)
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
                Text(row.last, format: .dateTime.day().month(.abbreviated).hour().minute()).font(.callout)
                    .foregroundStyle(Color.muted).frame(width: 135, alignment: .trailing)
                Text(row.failed > 0 ? "\(row.failed)" : "–")
                    .foregroundStyle(row.failed > 0 ? Color.critical : Color.muted)
                    .frame(width: 76, alignment: .trailing)
                Text(row.count, format: .number).fontWeight(.semibold).frame(width: 65, alignment: .trailing)
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(Color.muted).frame(width: 10)
            }
            .monospacedDigit().padding(.horizontal, 8).frame(height: 40).contentShape(Rectangle())
        }
        .buttonStyle(SidebarStyle(selected: false))
        .help(tab == .servers ? tr("Ver ferramentas de ", "View tools for ") + row.source :
                tab == .agents ? tr("Filtrar por agente", "Filter by agent") :
                !skill || item == nil ? tr("Ver atividade recente", "View recent activity") : tr("Abrir na biblioteca", "Open in library"))
    }

    @ViewBuilder private func latest(_ events: [UsageEvent]) -> some View {
        if events.isEmpty { empty }
        else {
            Text(tr("Até os 300 eventos mais recentes deste filtro.", "Up to 300 recent events matching these filters."))
                .font(.callout).foregroundStyle(Color.muted)
            ForEach(Array(events.enumerated()), id: \.offset) { _, event in
                HStack(spacing: 12) {
                    ProviderIcon(agent: event.agent, size: 28)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: event.title).lineLimit(1).fontWeight(.medium).help(event.title)
                        Text(event.agent.title + " · " + (event.kind == .mcp ? "MCP" : event.kind == .read ? tr("Leitura", "File read") : "Skill"))
                            .foregroundStyle(Color.muted).font(.callout)
                    }.textSelection(.enabled)
                    Spacer()
                    if let failed = event.failed {
                        Badge(failed ? tr("Falha", "Failed") : tr("Sucesso", "Success"), failed ? .error : .success, dot: true)
                    } else if event.kind == .mcp { Badge(tr("Sem resultado", "Unknown")) }
                    Text(event.date, format: .dateTime.day().month(.abbreviated).hour().minute())
                        .font(.callout.monospacedDigit()).foregroundStyle(Color.muted).frame(width: 135, alignment: .trailing)
                }.padding(.vertical, 3)
            }
        }
    }

    @ViewBuilder private var missing: some View {
        let entries = unused.filter { matches($0.name + " " + $0.title) }
        Text(tr("Sem uso detectado pelo nome nas sessões analisadas. Abra um item para revisar o acesso.",
                "No usage by name in the sessions analyzed. Open an item to review access."))
            .font(.callout).foregroundStyle(Color.muted)
        if entries.isEmpty { empty }
        ForEach(entries) { item in
            Button { open?(item) } label: {
                HStack(spacing: 10) {
                    ProviderIcon(item: item, size: 28)
                    Text(item.title).lineLimit(1).fontWeight(.medium)
                    Spacer()
                    Badge(item.kind == .skills ? "Skill" : "MCP")
                    Image(systemName: "chevron.right").font(.caption).foregroundStyle(Color.muted)
                }.padding(.horizontal, 8).frame(height: 38).contentShape(Rectangle())
            }.buttonStyle(SidebarStyle(selected: false)).disabled(open == nil)
        }
    }

    private var empty: some View {
        HStack {
            Text(tr("Nenhum item para este filtro.", "No items match these filters.")).foregroundStyle(Color.muted)
            Spacer()
            if !search.isEmpty || failedOnly {
                Button(tr("Limpar filtros", "Clear filters")) { search = ""; failedOnly = false }
                    .buttonStyle(ActionStyle(.secondary, compact: true))
            }
        }.padding(.vertical, 10)
    }
}
