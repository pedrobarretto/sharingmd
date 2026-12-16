import SwiftUI
import Charts
import SharingCore

struct UsageView: View {
    let library: Library
    let items: [Item]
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
                    Text("\(count) dias").monospacedDigit()
                }
                .accessibilityElement(children: .contain).accessibilityLabel("Período")
                Menu {
                    Picker("Agente", selection: $agent) {
                        Text("Todos os agentes").tag(nil as Agent?)
                        ForEach(Agent.allCases) { key in Text(key.title).tag(Optional(key)) }
                    }
                    .pickerStyle(.inline)
                } label: {
                    Label(agent?.title ?? "Todos os agentes", systemImage: "person.2")
                }
                .fixedSize().controlSize(.large)
                Spacer()
                Button(report == nil ? "Analisar uso" : "Atualizar",
                       systemImage: report == nil ? "play.fill" : "arrow.clockwise", action: analyze)
                    .primaryActionStyle()
            }
            .disabled(scan != nil)
            .onChange(of: days) { report = nil; server = "" }
            .onChange(of: agent) { report = nil; server = "" }
            if scan != nil {
                ProgressView("Lendo sessões locais…").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let report {
                results(report)
            } else {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Atividade neste Mac").font(.title2.weight(.semibold))
                    Text("Veja quais skills e servidores MCP você usou, quantas chamadas falharam e como o uso variou por dia.")
                        .lineSpacing(3)
                    Divider()
                    Label {
                        Text("A análise lê as sessões locais dos agentes escolhidos em todos os projetos. O relatório fica apenas na memória e não inclui conversas nem argumentos.")
                            .lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                    } icon: { Image(systemName: "lock") }
                    .foregroundStyle(Color.muted).font(.callout)
                }
                .padding(22).raisedSurface()
            }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.18), value: scan != nil)
        .onDisappear {
            scan?.cancel()
            scan = nil
        }
    }

    private func analyze() {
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
            Text("Arquivos de sessão · \(report.files)").foregroundStyle(Color.muted)
            Spacer()
            if !servers.isEmpty {
                Picker("Exibir", selection: $server) {
                    Text("Todos os MCPs e skills").tag("")
                    ForEach(servers, id: \.self) { Text($0).tag($0) }
                }.controlSize(.large).frame(maxWidth: 310)
            }
        }
        if report.partial { Notice(text: "Análise parcial. Alguns arquivos ou registros foram ignorados.") }
        if events.isEmpty {
            ContentUnavailableView("Nenhuma atividade encontrada", systemImage: "tray",
                description: Text("Confira o período e se o agente salva sessões nesta máquina."))
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        if server.isEmpty { metric("Usos de skills", String(skills.count)) }
                        else { metric("Ferramentas", String(Set(calls.map(\.title)).count)) }
                        metric("Chamadas MCP", String(calls.count))
                        metric("Taxa de erro MCP", rate)
                    }
                    VStack(alignment: .leading, spacing: 16) {
                        Text("Atividade diária").font(.headline)
                        activity(events, days: report.days)
                    }
                    .padding(18).raisedSurface()
                    Text("\(failures) erros em \(known.count) chamadas com resultado conhecido. \(calls.count - known.count) sem resultado.")
                        .foregroundStyle(Color.muted)
                    if server.isEmpty {
                        let reads = skills.filter { $0.kind == .read }.count
                        Text("Skills incluem \(skills.count - reads) invocações e \(reads) leituras de SKILL.md. Ler o arquivo não confirma a execução.")
                            .foregroundStyle(Color.muted)
                        ranking("Skills", skills, by: \.name)
                        ranking("Servidores MCP", calls, by: \.name)
                    }
                    ranking("Ferramentas MCP", calls, by: \.title)
                    ranking("Atividade por agente", events, by: \.agent.title)
                    if server.isEmpty { unusedItems(skills, calls) }
                    Text("Atividade recente").font(.headline)
                    ForEach(Array(events.prefix(30).enumerated()), id: \.offset) { _, event in
                        HStack {
                            ProviderIcon(agent: event.agent, size: 24)
                            VStack(alignment: .leading) {
                                Text(event.title).lineLimit(1)
                                Text(event.agent.title + " · " + (event.kind == .mcp ? "MCP" : event.kind == .read ? "Leitura" : "Skill"))
                                    .foregroundStyle(Color.muted)
                            }
                            Spacer()
                            if let failed = event.failed {
                                Text(failed ? "Erro" : "Sucesso").foregroundStyle(failed ? Color.actionInk : Color.connected)
                            }
                            Text(event.date, format: .dateTime.day().month().hour().minute())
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
            DisclosureGroup("Sem uso detectado na biblioteca (\(unused.count))") {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Comparação por nome, limitada às sessões analisadas.").foregroundStyle(Color.muted)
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
            BarMark(x: .value("Dia", day, unit: .day), y: .value("Chamadas", calls))
                .foregroundStyle(by: .value("Tipo", "MCP"))
            BarMark(x: .value("Dia", day, unit: .day), y: .value("Usos", rows.count - calls))
                .foregroundStyle(by: .value("Tipo", "Skills"))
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
                        if errors > 0 { Text("\(errors) erros").foregroundStyle(Color.actionInk) }
                        if let last = rows.first { Text(last.date, format: .dateTime.day().month().hour().minute()).foregroundStyle(Color.muted) }
                        Text("\(rows.count)").bold().monospacedDigit().frame(minWidth: 32, alignment: .trailing)
                    }
                }
            }
            .padding(14).raisedSurface()
        }
    }
}
