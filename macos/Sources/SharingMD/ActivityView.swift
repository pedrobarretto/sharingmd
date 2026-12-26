import SharingCore
import SwiftUI

struct ActivityView: View {
    let library: Library
    let agent: Agent
    let servers: [Item]
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var calls: [GatewayCall] = []
    @State private var revision = 0
    @State private var busy = true
    @State private var problem: String?
    @State private var filter = ""
    @State private var selection = Result.all

    private enum Result: CaseIterable {
        case all, failed, cached
        var title: String {
            switch self {
            case .all: tr("Todas", "All calls")
            case .failed: tr("Falhas", "Failures")
            case .cached: tr("Em cache", "Cached")
            }
        }
    }

    private var matches: [GatewayCall] {
        calls.filter { call in
            if selection == .failed && call.ok { return false }
            if selection == .cached && !call.cached { return false }
            return filter.isEmpty || (call.server + " " + call.tool).localizedStandardContains(filter)
        }
    }

    var body: some View {
        VStack(spacing: 14) {
            HStack(spacing: 9) {
                SearchBox(placeholder: tr("Buscar servidor ou ferramenta", "Search servers or tools"), text: $filter)
                ChoiceBar(values: Result.allCases, selection: $selection) { Text($0.title) }
                Button { revision += 1 } label: {
                    if busy { BusyMark() } else { Image(systemName: "arrow.clockwise") }
                }
                .accessibilityLabel(tr("Atualizar", "Refresh")).help(tr("Atualizar", "Refresh"))
                .buttonStyle(ActionStyle()).keyboardShortcut("r").disabled(busy)
            }
            if let problem {
                Notice(text: problem, retry: { revision += 1 })
                Spacer()
            } else if !calls.isEmpty {
                log
            } else if busy {
                LoadingRows(label: tr("Lendo chamadas locais…", "Reading local calls…"), count: 4)
            } else {
                EmptyState(symbol: "waveform.path.ecg", title: tr("Nenhuma chamada recente", "No recent calls"),
                           detail: tr("Esta lista mostra chamadas pelo gateway. Confira a aba Conexão e reinicie \(agent.title) após aplicar mudanças.",
                                      "Only gateway calls appear here. Check the Connection tab and restart \(agent.title) after applying changes."))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.16), value: busy)
        .task(id: revision) {
            busy = true
            problem = nil
            let store = library, selected = agent
            do { calls = try await Task.detached { try store.recentCalls(selected) }.value }
            catch { problem = error.localizedDescription }
            busy = false
        }
    }

    private var log: some View {
        let results = matches
        let average = results.reduce(0.0) { $0 + $1.durationMs } / Double(max(1, results.count))
        return VStack(spacing: 12) {
            HStack {
                Text(tr("Últimos 7 dias (UTC) · até 100 chamadas", "Last 7 days (UTC) · up to 100 calls"))
                Spacer()
                Text(tr("\(results.count) de \(calls.count)", "\(results.count) of \(calls.count)")).monospacedDigit()
            }.foregroundStyle(Color.muted).font(.callout)
            if results.isEmpty {
                EmptyState(symbol: "line.3.horizontal.decrease", title: tr("Nenhuma chamada encontrada", "No matching calls"),
                           detail: tr("Mude o filtro ou limpe a busca.", "Change the filter or clear the search."))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                HStack(spacing: 14) {
                    metric(tr("Chamadas", "Calls"), "\(results.count)")
                    metric(tr("Tempo médio", "Average time"), average.formatted(.number.precision(.fractionLength(0))) + " ms")
                    metric(tr("Em cache", "Cached"), "\(results.filter(\.cached).count)")
                    metric(tr("Falhas", "Failures"), "\(results.filter { !$0.ok }.count)")
                }
                Divider()
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(Array(results.enumerated()), id: \.offset) { i, call in
                            if i > 0 { Divider().padding(.leading, 42) }
                            row(call)
                        }
                    }.padding(.trailing, 4)
                }
            }
        }
    }

    private func metric(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value).font(.title2.weight(.semibold)).monospacedDigit().contentTransition(.numericText())
            Text(title).font(.callout).foregroundStyle(Color.muted)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    private func row(_ call: GatewayCall) -> some View {
        HStack(spacing: 10) {
            if let item = servers.first(where: { $0.name == call.server }) {
                ProviderIcon(item: item, size: 32)
            } else if call.server == "sharingmd" {
                BrandMark(size: 32)
            } else {
                ProviderIcon(nil, size: 32, fallback: call.server)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: call.tool).font(.body.monospaced()).lineLimit(1).help(call.tool)
                Text(verbatim: call.server).font(.callout).foregroundStyle(Color.muted).lineLimit(1)
            }.textSelection(.enabled)
            Spacer()
            if !call.ok { Badge(tr("Falha", "Failed"), .error, dot: true) }
            else if call.cached { Badge(tr("Em cache", "Cached"), .neutral) }
            else { Badge(tr("Sucesso", "Success"), .success, dot: true) }
            Text(call.durationMs.formatted(.number.precision(.fractionLength(0))) + " ms")
                .frame(minWidth: 68, alignment: .trailing)
            Text(call.date, format: .dateTime.day().month(.abbreviated).hour().minute())
                .foregroundStyle(Color.muted).font(.callout).frame(minWidth: 134, alignment: .trailing)
        }.monospacedDigit().padding(.vertical, 10)
    }
}
