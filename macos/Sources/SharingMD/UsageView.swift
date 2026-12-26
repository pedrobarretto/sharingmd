import SwiftUI
import Charts
import SharingCore

struct UsageView: View {
    let library: Library
    let items: [Item]
    var setup: (() -> Void)? = nil
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var days = 7
    @State private var agent: Agent?
    @State private var server = ""
    @State private var report: UsageReport?
    @State private var scan: Task<UsageReport, Never>?

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 12) {
                ChoiceBar(values: [7, 30], selection: $days) { count in
                    Text(tr("\(count) dias", "\(count) days")).monospacedDigit()
                }
                .accessibilityElement(children: .contain).accessibilityLabel(tr("Período", "Period"))
                Menu {
                    Picker(tr("Agente", "Agent"), selection: $agent) {
                        Text(tr("Todos os agentes", "All agents")).tag(nil as Agent?)
                        ForEach(Agent.allCases) { key in Text(key.title).tag(Optional(key)) }
                    }
                    .pickerStyle(.inline)
                } label: {
                    Label(agent?.title ?? tr("Todos os agentes", "All agents"), systemImage: "person.2")
                }
                .fixedSize().controlSize(.large)
                Spacer()
                Button(tr("Atualizar", "Refresh"), systemImage: "arrow.clockwise", action: analyze)
                    .buttonStyle(ActionStyle()).disabled(scan != nil)
            }
            .onChange(of: days) { analyze() }
            .onChange(of: agent) { analyze() }
            if let report {
                results(report)
                    .opacity(scan == nil ? 1 : 0.55)
                    .disabled(scan != nil)
            } else {
                ProgressView(tr("Lendo sessões locais…", "Reading local sessions…"))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .onAppear { analyze() }
        .animation(reduced ? nil : .easeOut(duration: 0.18), value: scan != nil)
        .onDisappear {
            scan?.cancel()
            scan = nil
        }
    }

    private func analyze() {
        scan?.cancel()
        let task = Task.detached(priority: .userInitiated) { [library, agent, days] in
            library.usage(days: days, agent: agent)
        }
        scan = task
        Task { @MainActor in
            let result = await task.value
            guard !task.isCancelled else { return }
            report = result
            server = ""
            scan = nil
        }
    }

    @ViewBuilder private func results(_ report: UsageReport) -> some View {
        let servers = Set(report.events.filter { $0.kind == .mcp }.map(\.name)).sorted()
        let events = report.events.filter { server.isEmpty || ($0.kind == .mcp && $0.name == server) }
        let skills = events.filter { $0.kind != .mcp }
        let calls = events.filter { $0.kind == .mcp }
        let known = calls.compactMap(\.failed)
        let failures = known.filter { $0 }.count
        let rate = known.isEmpty ? "—" : (Double(failures) / Double(known.count)).formatted(.percent.precision(.fractionLength(0...1)))
        HStack {
            Label(tr("\(report.files) sessões locais", "\(report.files) local sessions"), systemImage: "lock")
                .font(.callout).foregroundStyle(Color.muted)
                .help(tr("Todos os projetos deste Mac. O relatório fica na memória e exclui conversas e argumentos.", "All projects on this Mac. The report stays in memory and excludes conversations and arguments."))
            if scan != nil { ProgressView().controlSize(.small) }
            Spacer()
            if !servers.isEmpty {
                Picker(tr("Exibir", "Show"), selection: $server) {
                    Text(tr("Todos os MCPs e skills", "All MCP servers and skills")).tag("")
                    ForEach(servers, id: \.self) { Text($0).tag($0) }
                }.controlSize(.large).frame(maxWidth: 310)
            }
        }
        if report.partial { Notice(text: tr("Análise parcial. Alguns arquivos ou registros foram ignorados.", "Partial analysis. Some files or records were skipped.")) }
        let showTokens = server.isEmpty && !report.tokens.isEmpty
        if events.isEmpty && !showTokens {
            ContentUnavailableView {
                Label(tr("Nenhuma atividade encontrada", "No activity found"), systemImage: "chart.xyaxis.line")
            } description: {
                Text(tr("Confira o período e se o agente salva sessões nesta máquina.", "Check the date range and whether the agent saves sessions on this machine."))
            } actions: {
                if let setup { Button(tr("Configurar agentes", "Set up agents"), action: setup).buttonStyle(ActionStyle()) }
            }
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if showTokens { TokenChart(report: report) }
                    if !events.isEmpty {
                        HStack {
                            if server.isEmpty { metric(tr("Usos de skills", "Skill uses"), String(skills.count)) }
                            else { metric(tr("Ferramentas", "Tools"), String(Set(calls.map(\.title)).count)) }
                            metric(tr("Chamadas MCP", "MCP calls"), String(calls.count))
                            metric(tr("Taxa de erro MCP", "MCP error rate"), rate)
                        }
                        VStack(alignment: .leading, spacing: 16) {
                            Text(tr("Atividade diária", "Daily activity")).font(.headline)
                            activity(events, days: report.days)
                        }
                        .padding(18).raisedSurface()
                        Text(tr("\(failures) erros em \(known.count) chamadas com resultado conhecido. \(calls.count - known.count) sem resultado.", "\(failures) errors in \(known.count) calls with known outcomes. \(calls.count - known.count) without an outcome."))
                            .foregroundStyle(Color.muted)
                        if server.isEmpty {
                            let reads = skills.filter { $0.kind == .read }.count
                            Text(tr("Skills incluem \(skills.count - reads) invocações e \(reads) leituras de SKILL.md. Ler o arquivo não confirma a execução.", "Skills include \(skills.count - reads) invocations and \(reads) SKILL.md reads. Reading a file doesn’t confirm execution."))
                                .foregroundStyle(Color.muted)
                            ranking("Skills", skills, by: \.name)
                            ranking(tr("Servidores MCP", "MCP servers"), calls, by: \.name)
                        }
                        ranking(tr("Ferramentas MCP", "MCP tools"), calls, by: \.title)
                        ranking(tr("Atividade por agente", "Activity by agent"), events, by: \.agent.title)
                        if server.isEmpty { unusedItems(skills, calls) }
                        Text(tr("Atividade recente", "Recent activity")).font(.headline)
                        ForEach(Array(events.prefix(30).enumerated()), id: \.offset) { _, event in
                            HStack {
                                ProviderIcon(agent: event.agent, size: 24)
                                VStack(alignment: .leading) {
                                    Text(event.title).lineLimit(1)
                                    Text(event.agent.title + " · " + (event.kind == .mcp ? "MCP" : event.kind == .read ? tr("Leitura", "Reading") : "Skill"))
                                        .foregroundStyle(Color.muted)
                                }
                                Spacer()
                                if let failed = event.failed {
                                    Text(failed ? tr("Erro", "Error") : tr("Sucesso", "Success")).foregroundStyle(failed ? Color.actionInk : Color.connected)
                                }
                                Text(event.date, format: .dateTime.day().month().hour().minute())
                            }
                        }
                    }
                }
                .padding(2)
            }
        }
    }

    @ViewBuilder private func unusedItems(_ skills: [UsageEvent], _ calls: [UsageEvent]) -> some View {
        let usedSkills = Set(skills.map(\.name))
        let usedServers = Set(calls.map(\.name))
        let unused = items.filter {
            ($0.kind == .skills && !usedSkills.contains($0.name)) || ($0.kind == .mcps && !usedServers.contains($0.name))
        }
        if !unused.isEmpty {
            DisclosureGroup(tr("Sem uso detectado na biblioteca (\(unused.count))", "No detected usage in the library (\(unused.count))")) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(tr("Comparação por nome, limitada às sessões analisadas.", "Names are compared only within analyzed sessions.")).foregroundStyle(Color.muted)
                    ForEach(unused) { item in Text(item.kind.title + " · " + item.name) }
                }.frame(maxWidth: .infinity, alignment: .leading).padding(.top, 8)
            }.padding(14).raisedSurface()
        }
    }

    private func metric(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(label).foregroundStyle(Color.muted)
            Text(value).font(.title.bold()).monospacedDigit().contentTransition(.numericText())
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(14).raisedSurface()
    }

    private func activity(_ events: [UsageEvent], days: [Date]) -> some View {
        let grouped = Dictionary(grouping: events) { Calendar.current.startOfDay(for: $0.date) }
        return Chart(days, id: \.self) { day in
            let rows = grouped[day] ?? []
            let calls = rows.filter { $0.kind == .mcp }.count
            BarMark(x: .value(tr("Dia", "Day"), day, unit: .day), y: .value(tr("Chamadas", "Calls"), calls))
                .foregroundStyle(by: .value(tr("Tipo", "Type"), "MCP"))
            BarMark(x: .value(tr("Dia", "Day"), day, unit: .day), y: .value(tr("Usos", "Uses"), rows.count - calls))
                .foregroundStyle(by: .value(tr("Tipo", "Type"), "Skills"))
        }
        .chartForegroundStyleScale(["MCP": Color.vermilion, "Skills": Color.connected])
        .frame(height: 175)
    }

    @ViewBuilder private func ranking(_ title: String, _ events: [UsageEvent], by key: KeyPath<UsageEvent, String>) -> some View {
        let groups = Dictionary(grouping: events, by: { $0[keyPath: key] })
        let names = groups.keys.sorted { (groups[$0]?.count ?? 0) > (groups[$1]?.count ?? 0) }
        if !names.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.headline)
                ForEach(names, id: \.self) { name in
                    let rows = groups[name] ?? []
                    let errors = rows.filter { $0.failed == true }.count
                    HStack {
                        Text(name).lineLimit(1)
                        Spacer()
                        if errors > 0 { Text(tr("\(errors) erros", "\(errors) errors")).foregroundStyle(Color.actionInk) }
                        if let last = rows.first { Text(last.date, format: .dateTime.day().month().hour().minute()).foregroundStyle(Color.muted) }
                        Text("\(rows.count)").bold().monospacedDigit().frame(minWidth: 32, alignment: .trailing)
                    }
                }
            }
            .padding(14).raisedSurface()
        }
    }
}
