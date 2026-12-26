import SharingCore
import SwiftUI

private extension UsageMetrics {
    var sessionLabel: String {
        files == 1 ? tr("1 sessão local", "1 local session") : tr("\(files) sessões locais", "\(files) local sessions")
    }
}

struct UsageView: View {
    let library: Library
    let items: [Item]
    var cache = UsageCache()
    var setup: (() -> Void)?
    var open: ((Item) -> Void)?
    @State private var filter = UsageFilter()
    @State private var metric = UsageMetric.tokens
    @State private var tab = UsageList.servers
    @State private var data: UsageMetrics?
    @State private var period: UsagePeriod?
    @State private var loading = true
    @State private var revision = 0
    @State private var loadedRevision = 0
    @State private var problem: String?
    @State private var showingDetails = false
    @Environment(\.accessibilityReduceMotion) private var reduced

    private struct Request: Equatable {
        let filter: UsageFilter
        let revision: Int
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            controls
            if let problem { Notice(text: problem, retry: { revision += 1 }) }
            if let data, data.filter == filter {
                if data.isEmpty {
                    empty
                } else {
                    report(data)
                }
            } else if problem == nil {
                UsagePlaceholder()
            }
        }
        .task(id: Request(filter: filter, revision: revision)) { await analyze() }
        .animation(reduced ? nil : .easeOut(duration: 0.16), value: data == nil)
    }

    private var controls: some View {
        HStack(spacing: 12) {
            ChoiceBar(values: [7, 30], selection: $filter.days) { count in
                Text(tr("\(count) dias", "\(count) days")).monospacedDigit()
            }
            .fixedSize().accessibilityElement(children: .contain).accessibilityLabel(tr("Período", "Period"))
            OptionMenu(values: [nil] + Agent.allCases.map(Optional.some), selection: $filter.agent,
                       symbol: "person.2", brand: { agent in agent.map { $0 == .claude ? .claude : .codex } }) {
                $0?.title ?? tr("Todos os agentes", "All agents")
            }.fixedSize()
            Spacer(minLength: 0)
            if let data, data.filter == filter {
                Button { showingDetails.toggle() } label: {
                    HStack(spacing: 6) {
                        Image(systemName: data.partial ? "exclamationmark.circle" : "lock")
                        Text(data.partial ? tr("Dados parciais", "Partial data") : data.sessionLabel)
                            .lineLimit(1).monospacedDigit()
                        Image(systemName: "chevron.down").font(.caption2)
                    }
                    .font(.callout.weight(.medium)).foregroundStyle(data.partial ? Color.caution : Color.muted)
                    .padding(.horizontal, 9).frame(height: 32)
                    .background(Color.caution.opacity(data.partial ? 0.09 : 0), in: Capsule())
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .help(tr("Ver origem e limites da análise", "View data sources and scan limits"))
                .popover(isPresented: $showingDetails) { ScanDetails(data: data) }
            }
            Button { revision += 1 } label: {
                HStack(spacing: 7) {
                    if loading { BusyMark() } else { Image(systemName: "arrow.clockwise") }
                    Text(tr("Atualizar", "Refresh"))
                }
            }
            .buttonStyle(ActionStyle()).fixedSize().keyboardShortcut("r").disabled(loading)
        }
    }

    private func report(_ data: UsageMetrics) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 19) {
                if !filter.server.isEmpty { scope }
                TokenChart(data: data, metric: $metric, filterAgent: { filter.agent = $0 })
                    .id(data.filter.days)
                UsageExplorer(data: data, items: items, metric: metric, tab: $tab, filter: $filter, open: open)
            }
            .padding(.horizontal, 2).padding(.top, 2).padding(.bottom, 16)
        }
        .onChange(of: metric) {
            switch metric {
            case .tokens: tab = filter.server.isEmpty ? .servers : .tools
            case .calls: tab = filter.server.isEmpty ? .servers : .tools
            case .errors: tab = .tools
            case .skills: tab = .skills
            }
        }
    }

    private var scope: some View {
        HStack(spacing: 10) {
            Button { filter.server = "" } label: {
                Label(tr("Todos os MCPs", "All MCPs"), systemImage: "chevron.left")
            }.buttonStyle(ActionStyle(.secondary, compact: true))
            ProviderIcon(Provider.usageServer(filter.server, items: items), size: 26, fallback: filter.server)
            Text(verbatim: filter.server).font(.headline).lineLimit(1).truncationMode(.middle).help(filter.server)
            Text(tr("O consumo de tokens é registrado por agente.", "Token totals are recorded per agent."))
                .font(.callout).foregroundStyle(Color.muted)
        }
    }

    private var empty: some View {
        VStack(alignment: .leading) {
            if !filter.server.isEmpty { scope }
            VStack(spacing: 16) {
                EmptyState(symbol: "chart.xyaxis.line", title: tr("Nenhuma atividade encontrada", "No activity found"),
                           detail: tr("Ajuste os filtros ou confira se o agente salva sessões neste Mac.",
                                      "Check your filters and whether the agent saves sessions on this Mac."))
                if !filter.server.isEmpty || filter.agent != nil {
                    Button(tr("Limpar filtros", "Clear filters")) {
                        filter.server = ""
                        filter.agent = nil
                    }.buttonStyle(ActionStyle())
                } else if let setup {
                    Button(tr("Configurar agentes", "Set up agents"), action: setup).primaryActionStyle()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func analyze() async {
        let query = filter, force = revision != loadedRevision
        loading = true
        problem = nil
        defer { if !Task.isCancelled { loading = false } }
        do {
            let report: UsagePeriod
            if !force, let period, period.all.days.count == query.days, Calendar.current.isDateInToday(period.date) {
                report = period
            } else {
                report = try await cache.load(library, days: query.days, force: force)
            }
            try Task.checkCancellation()
            period = report
            loadedRevision = revision
            let updated = await Task.detached(priority: .userInitiated) {
                UsageMetrics(period: report, filter: query)
            }.value
            try Task.checkCancellation()
            if !updated.metrics.contains(metric) || (metric == .tokens && updated.total.tokens.requests == 0) {
                metric = updated.total.calls > 0 || !query.server.isEmpty ? .calls : .skills
            }
            if !query.server.isEmpty && ![.tools, .recent, .agents].contains(tab) { tab = .tools }
            data = updated
        } catch is CancellationError {}
        catch { problem = error.localizedDescription }
    }
}

struct ScanDetails: View {
    let data: UsageMetrics
    var body: some View {
        let issues = data.issues
        VStack(alignment: .leading, spacing: 11) {
            Label(data.sessionLabel, systemImage: "lock")
                .font(.headline)
            HStack {
                Text(tr("Análise", "Scanned"))
                Text(verbatim: data.timestamp.formatted(.dateTime.day().month(.abbreviated).hour().minute().second().locale(AppLanguage.preferred.locale)))
            }.font(.callout).foregroundStyle(Color.muted)
            if data.partial {
                Divider()
                issue(issues.inaccessible, tr("Arquivos ou pastas sem acesso", "Unreadable files or folders"))
                issue(issues.truncatedFiles, tr("Arquivos lidos parcialmente", "Files read in part"))
                issue(issues.skippedFiles, tr("Arquivos além do limite de leitura", "Files beyond the scan limit"))
                issue(issues.malformed, tr("Registros incompletos", "Incomplete records"))
                issue(issues.oversized, tr("Registros acima de 2 MB", "Records over 2 MB"))
                issue(issues.invalidCounts, tr("Contagens inválidas de tokens", "Invalid token counts"))
                if issues.inaccessible + issues.malformed > 0 {
                    Text(tr("Arquivos em uso podem estar incompletos. Atualize após encerrar a sessão.",
                            "Active sessions can have incomplete entries. Refresh after the session ends."))
                }
            }
            Divider()
            Text(tr("O app lê até 512 MB por agente, começando pelos arquivos mais recentes. O relatório fica na memória e exclui conversas e argumentos.",
                    "SharingMD reads up to 512 MB per agent, newest files first. The report stays in memory and excludes conversations and arguments."))
                .font(.callout).foregroundStyle(Color.muted)
        }.lineSpacing(3).padding(17).frame(width: 320).fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private func issue(_ count: Int, _ label: String) -> some View {
        if count > 0 {
            HStack {
                Text(label)
                Spacer()
                Text(count, format: .number).monospacedDigit().fontWeight(.medium)
            }
        }
    }
}

struct UsagePlaceholder: View {
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var moving = false

    var body: some View {
        VStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 18) {
                    ForEach(0..<4, id: \.self) { _ in
                        VStack(alignment: .leading, spacing: 10) {
                            Capsule().frame(width: 69, height: 9)
                            Capsule().frame(maxWidth: 116).frame(height: 20)
                        }.frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                Divider()
                HStack(alignment: .bottom, spacing: 9) {
                    ForEach(0..<28, id: \.self) { index in
                        let phase = Double(index) * 0.53
                        RoundedRectangle(cornerRadius: 4)
                            .frame(height: 90 + sin(phase) * 32 + cos(phase * 0.48) * 19)
                    }
                }.frame(height: 152, alignment: .bottom)
                Divider()
                Capsule().frame(width: 240, height: 13)
            }
            .foregroundStyle(Color.ink.opacity(moving && !reduced ? 0.055 : 0.105))
            .animation(reduced ? nil : .easeInOut(duration: 0.85).repeatForever(), value: moving)
            .onAppear { moving = true }.padding(19).raisedSurface(radius: 16).accessibilityHidden(true)
            LoadingRows(label: tr("Lendo sessões locais de Claude Code e Codex…", "Reading local Claude Code and Codex sessions…"), count: 5)
        }.padding(.horizontal, 2).padding(.top, 2)
    }
}
