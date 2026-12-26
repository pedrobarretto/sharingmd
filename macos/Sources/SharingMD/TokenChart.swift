import Charts
import SharingCore
import SwiftUI

private struct Segment: Identifiable {
    let id: String
    let amount: Int
    let color: Color
}

private extension UsageMetric {
    var color: Color {
        switch self {
        case .tokens: .vermilion
        case .calls: Color(red: 0.38, green: 0.39, blue: 0.9)
        case .skills: .connected
        case .errors: .critical
        }
    }

    func segments(_ stats: UsageTotals) -> [Segment] {
        switch self {
        case .tokens:
            [
                Segment(id: tr("Entrada", "Input"), amount: stats.tokens.input, color: .vermilion),
                Segment(id: tr("Cache", "Cached"), amount: stats.tokens.cached, color: .connected),
                Segment(id: tr("Saída", "Output"), amount: stats.tokens.output, color: .indigo)
            ]
        case .calls, .errors:
            [
                Segment(id: tr("Sucesso", "Succeeded"), amount: stats.known - stats.failures, color: .connected),
                Segment(id: tr("Falhas", "Failed"), amount: stats.failures, color: .critical),
                Segment(id: tr("Sem resultado", "Unknown"), amount: stats.calls - stats.known, color: .muted)
            ]
        case .skills:
            [
                Segment(id: tr("Invocações", "Invocations"), amount: stats.invocations, color: .connected),
                Segment(id: tr("Leituras", "File reads"), amount: stats.reads, color: .indigo)
            ]
        }
    }

    var explanation: String {
        switch self {
        case .tokens:
            tr("Os totais cobrem o período completo. Entrada inclui a criação de cache. Tokens lidos do cache são contados uma vez. As sessões não atribuem tokens a um MCP específico.",
               "Totals cover the entire period. Input includes cache creation. Cache reads are counted once. Session logs don’t attribute tokens to a specific MCP.")
        case .calls:
            tr("Cada chamada é contada uma vez. Algumas sessões não registram o resultado.",
               "Each call counts once. Some sessions don’t record the outcome.")
        case .errors:
            tr("Falhas divididas pelas chamadas com resultado conhecido. Dias sem resultado aparecem sem taxa.",
               "Failed calls divided by calls with known outcomes. Days without known outcomes have no rate.")
        case .skills:
            tr("Soma das invocações e leituras de SKILL.md. Uma leitura não confirma que a skill foi executada.",
               "Includes invocations and SKILL.md reads. A read alone doesn’t confirm execution.")
        }
    }
}

struct TokenChart: View {
    let data: UsageMetrics
    @Binding var metric: UsageMetric
    let filterAgent: (Agent?) -> Void
    @State private var explaining = false
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Namespace private var underline

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 2) {
                ForEach(data.metrics, id: \.self) { key in
                    Button { metric = key } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 7) {
                                Circle().fill(key.color).frame(width: 7, height: 7)
                                Text(key.title).fontWeight(.medium).foregroundStyle(Color.muted).lineLimit(1)
                            }
                            Text(data.total.formatted(key))
                                .font(.system(size: 25, weight: .semibold)).tracking(-0.55)
                                .monospacedDigit().contentTransition(.numericText())
                                .lineLimit(1).minimumScaleFactor(0.65)
                        }.padding(.vertical, 14).padding(.horizontal, 12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .overlay(alignment: .bottom) {
                                if metric == key {
                                    Capsule().fill(key.color).frame(height: 2.5).padding(.horizontal, 6)
                                        .matchedGeometryEffect(id: "metric", in: underline)
                                }
                            }
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(SidebarStyle(selected: false))
                    .accessibilityAddTraits(metric == key ? .isSelected : [])
                    .help(key.explanation)
                }
            }
            .padding(.horizontal, 6).padding(.top, 3)
            Divider()
            HStack(spacing: 18) {
                DailyPlot(days: data.days, metric: metric).id(metric)
                Divider()
                breakdown.frame(minWidth: 156, idealWidth: 200, maxWidth: 210).layoutPriority(-1)
            }
            .frame(height: 181).padding(.vertical, 18).padding(.horizontal, 18)
            Divider()
            HStack(spacing: 7) {
                ForEach(Agent.allCases) { key in
                    if let values = data.agents[key] {
                        Button { filterAgent(data.filter.agent == key ? nil : key) } label: {
                            HStack(spacing: 6) {
                                ProviderIcon(agent: key, size: 21)
                                Text(key.title).foregroundStyle(Color.muted)
                                Text(values.formatted(metric)).fontWeight(.semibold).monospacedDigit()
                                if data.filter.agent == key {
                                    Image(systemName: "xmark").font(.caption2).foregroundStyle(Color.muted)
                                }
                            }.font(.callout).padding(.horizontal, 8).frame(height: 32).contentShape(Rectangle())
                        }
                        .buttonStyle(SidebarStyle(selected: data.filter.agent == key))
                        .help(data.filter.agent == key ? tr("Todos os agentes", "All agents") :
                            tr("Filtrar por ", "Filter by ") + key.title)
                    }
                }
                Spacer(minLength: 0)
                Button { explaining.toggle() } label: {
                    Image(systemName: "info.circle").frame(width: 28, height: 30)
                }.buttonStyle(.plain).foregroundStyle(Color.muted)
                    .accessibilityLabel(tr("Entender os números", "About these numbers"))
                    .help(metric.explanation)
                    .popover(isPresented: $explaining) {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(metric.title).font(.headline)
                            Text(metric.explanation)
                            Text(tr("Passe o mouse para ver um dia. Clique para fixar e use ← → para navegar. Esc libera a seleção.",
                                    "Hover to inspect a day. Click to pin it, use ← → to move and Esc to release.")).foregroundStyle(Color.muted)
                        }.lineSpacing(3).padding(16).frame(width: 305).fixedSize(horizontal: false, vertical: true)
                    }
            }.padding(.horizontal, 10).padding(.vertical, 7)
        }
        .raisedSurface(radius: 16)
        .animation(reduced ? nil : .easeOut(duration: 0.17), value: metric)
    }

    private var breakdown: some View {
        let stats = data.total
        let segments = metric.segments(stats)
        let title: String
        let number: Int
        switch metric {
        case .tokens:
            title = tr("Requisições", "Requests")
            number = stats.tokens.requests
        case .calls, .errors:
            title = tr("Com resultado", "Known outcomes")
            number = stats.known
        case .skills:
            title = tr("Skills distintas", "Distinct skills")
            number = data.ranks[.skills]?.count ?? 0
        }
        return VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.callout.weight(.medium)).foregroundStyle(Color.muted)
            Text(number, format: .number).font(.system(size: 21, weight: .semibold)).monospacedDigit()
            SegmentBar(segments: segments)
            ForEach(segments) { segment in
                HStack(spacing: 6) {
                    Circle().fill(segment.color).frame(width: 7, height: 7)
                    Text(segment.id).foregroundStyle(Color.muted)
                    Spacer(minLength: 0)
                    Text(segment.amount, format: .number).fontWeight(.medium).monospacedDigit()
                }.lineLimit(1).font(.callout).minimumScaleFactor(0.85).accessibilityElement(children: .combine)
            }
            if metric == .tokens && stats.tokens.total > 0 {
                let share = Double(stats.tokens.cached) / Double(stats.tokens.total)
                HStack(spacing: 4) {
                    Text(share, format: .percent.precision(.fractionLength(0...1))).fontWeight(.semibold)
                    Text(tr("em cache", "from cache"))
                }.font(.callout).foregroundStyle(Color.connected)
            }
        }
    }
}

private struct SegmentBar: View {
    let segments: [Segment]

    var body: some View {
        GeometryReader { geo in
            let visible = segments.filter { $0.amount > 0 }
            let sum = visible.reduce(0) { $0 + $1.amount }
            let room = max(0, geo.size.width - CGFloat(visible.count * 4 - 2))
            HStack(spacing: 2) {
                ForEach(visible) { segment in
                    RoundedRectangle(cornerRadius: 2).fill(segment.color)
                        .frame(width: 2 + room * CGFloat(segment.amount) / CGFloat(max(sum, 1)))
                }
            }
        }.frame(height: 9).background(Color.well, in: Capsule()).clipShape(Capsule()).accessibilityHidden(true)
    }
}

private struct DailyPlot: View {
    let days: [UsageDay]
    let metric: UsageMetric
    @State private var hover: Int?
    @State private var pinned: Int?
    @FocusState private var focus: Bool
    @Environment(\.accessibilityReduceMotion) private var reduced
    private var selected: Int? { pinned ?? hover }
    private var labels: [Int] { days.count == 7 ? Array(days.indices) : [0, 6, 12, 18, 24, 29] }

    var body: some View {
        let top = days.compactMap { $0.stats.value(metric) }.max() ?? 0
        let limit = metric == .errors ? min(1, max(0.01, top * 1.14)) : max(1, top * 1.14)
        let values = Array(days.indices)
        let width = days.count == 7 ? 22.0 : 8.0
        return Chart(values, id: \.self) { index in
            let day = days[index]
            let x = PlottableValue.value(tr("Dia", "Day"), Double(index))
            let y = PlottableValue.value(metric.title, day.stats.value(metric) ?? 0)
            if metric == .tokens {
                AreaMark(x: x, y: y).interpolationMethod(.monotone)
                    .foregroundStyle(LinearGradient(colors: [metric.color.opacity(0.24), metric.color.opacity(0.015)],
                                                    startPoint: .top, endPoint: .bottom))
                    .accessibilityHidden(true)
                LineMark(x: x, y: y).interpolationMethod(.monotone)
                    .lineStyle(StrokeStyle(lineWidth: 2.35, lineCap: .round))
                    .foregroundStyle(metric.color)
                    .accessibilityLabel(Text(day.id, format: .dateTime.day().month()))
                    .accessibilityValue(Text(day.stats.formatted(metric)))
            } else if day.stats.value(metric) != nil {
                BarMark(x: x, y: y, width: .fixed(width))
                    .cornerRadius(4)
                    .foregroundStyle(metric.color.opacity(selected == nil || selected == index ? 0.9 : 0.36).gradient)
                    .accessibilityLabel(Text(day.id, format: .dateTime.day().month()))
                    .accessibilityValue(Text(day.stats.formatted(metric)))
            }
            if selected == index {
                RuleMark(x: x).foregroundStyle(Color.muted.opacity(0.65))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 4])).accessibilityHidden(true)
            }
            if metric == .tokens && (selected == index || days.count == 7) {
                PointMark(x: x, y: y).symbolSize(selected == index ? 108 : 42)
                    .foregroundStyle(Color.surface).accessibilityHidden(true)
                PointMark(x: x, y: y).symbolSize(selected == index ? 55 : 17)
                    .foregroundStyle(metric.color).accessibilityHidden(true)
            }
        }
        .chartYScale(domain: 0...limit)
        .chartXScale(domain: 0...Double(max(1, days.count - 1)), range: .plotDimension(startPadding: 18, endPadding: 18))
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { axis in
                AxisGridLine(stroke: StrokeStyle(dash: [3, 4])).foregroundStyle(Color.hairline)
                if let value = axis.as(Double.self) {
                    AxisValueLabel(anchor: .trailing) {
                        if metric == .errors {
                            Text(value, format: .percent.precision(.fractionLength(0...1))).font(.caption)
                        } else if value.rounded() == value {
                            Text(value, format: .number.notation(.compactName)).font(.caption)
                        }
                    }
                }
            }
        }
        .chartXAxis(.hidden)
        .chartOverlay { proxy in
            GeometryReader { geometry in
                if let anchor = proxy.plotFrame {
                    interaction(proxy: proxy, frame: geometry[anchor])
                }
            }
        }
        .padding(.bottom, 18)
        .focusable().focusEffectDisabled().focused($focus)
        .onKeyPress(.leftArrow) { move(-1) }
        .onKeyPress(.rightArrow) { move(1) }
        .onKeyPress(.escape) { pinned = nil; hover = nil; focus = false; return .handled }
        .onChange(of: focus) { if !focus { pinned = nil } }
        .accessibilityLabel(metric.title)
        .accessibilityHint(tr("Use as setas para inspecionar cada dia.", "Use the arrow keys to inspect individual days."))
    }

    private func move(_ delta: Int) -> KeyPress.Result {
        guard !days.isEmpty else { return .ignored }
        pinned = max(0, min(days.count - 1, (selected ?? (delta < 0 ? days.count : -1)) + delta))
        return .handled
    }

    private func interaction(proxy: ChartProxy, frame: CGRect) -> some View {
        let first = proxy.position(forX: 0.0) ?? 0
        let spacing = (proxy.position(forX: 1.0) ?? first) - first
        return ZStack(alignment: .topLeading) {
            ForEach(days.indices, id: \.self) { index in
                let x = frame.minX + (proxy.position(forX: Double(index)) ?? 0)
                let left = index == 0 ? frame.minX : x - spacing / 2
                let right = index + 1 == days.count ? frame.maxX : x + spacing / 2
                let day = days[index]
                Button {
                    focus = true
                    pinned = pinned == index ? nil : index
                } label: {
                    Color.clear.frame(width: max(right - left, 1), height: frame.height)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain).focusable(false)
                .onHover { inside in
                    if inside { hover = index }
                    else if hover == index { hover = nil }
                }
                .accessibilityLabel(Text(day.id, format: .dateTime.day().month(.abbreviated)))
                .accessibilityValue(day.stats.formatted(metric))
                .position(x: (left + right) / 2, y: frame.midY)
                if labels.contains(index) {
                    Text(day.id, format: .dateTime.day().month(.twoDigits))
                        .font(.caption).foregroundStyle(selected == index ? Color.actionInk : Color.muted)
                        .fixedSize().position(x: x, y: frame.maxY + 11).accessibilityHidden(true)
                }
            }
            if let index = selected, days.indices.contains(index),
               let x = proxy.position(forX: Double(index)) {
                let day = days[index]
                let y = proxy.position(forY: day.stats.value(metric) ?? 0) ?? frame.midY
                let width = min(200, max(156, frame.width * 0.48))
                let half = width / 2
                let ideal = x > frame.width * 0.5 ? x - half - 12 : x + half + 12
                let center = min(frame.maxX - half, max(frame.minX + half, frame.minX + ideal))
                DayPopover(day: day, metric: metric, pinned: pinned != nil)
                    .frame(width: width).fixedSize(horizontal: false, vertical: true)
                    .position(x: center, y: min(frame.maxY - 65, max(frame.minY + 65, frame.minY + y - 22)))
                    .allowsHitTesting(false)
                    .transition(reduced ? .identity : .opacity)
            }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.1), value: selected != nil)
    }
}

private struct DayPopover: View {
    let day: UsageDay
    let metric: UsageMetric
    let pinned: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(day.id, format: .dateTime.weekday(.abbreviated).day().month(.abbreviated))
                    .font(.callout.weight(.medium)).foregroundStyle(Color.muted)
                Spacer()
                if pinned { Image(systemName: "pin.fill").font(.caption).foregroundStyle(Color.muted) }
            }
            Text(day.stats.formatted(metric)).font(.system(size: 18, weight: .semibold)).monospacedDigit()
            ForEach(metric.segments(day.stats)) { segment in
                HStack(spacing: 6) {
                    Circle().fill(segment.color).frame(width: 6, height: 6)
                    Text(segment.id).foregroundStyle(Color.muted)
                    Spacer(minLength: 0)
                    Text(segment.amount, format: .number).monospacedDigit()
                }.font(.system(size: 11.5)).lineLimit(1)
            }
            if metric == .tokens {
                HStack {
                    Text(tr("Requisições", "Requests")).foregroundStyle(Color.muted)
                    Spacer()
                    Text(day.stats.tokens.requests, format: .number).monospacedDigit()
                }.font(.system(size: 11.5))
            }
        }
        .padding(11).raisedSurface(radius: 12)
        .shadow(color: Color.black.opacity(0.11), radius: 8, y: 4)
        .accessibilityElement(children: .combine)
    }
}
