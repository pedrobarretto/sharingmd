import SharingCore
import SwiftUI

/// Native counterpart of the web memory graph: a paged overview of nine notes
/// at a time, a focused view of one note's connections and an inspector.
struct MemoryGraphView: View {
    let items: [Item]
    let loading: Bool
    let open: (String) -> Void
    let create: () -> Void
    let refresh: () -> Void

    @State private var graph = MemoryGraph([])
    @State private var query = ""
    @State private var status: MemoryGraph.Status?
    @State private var page = 0
    @State private var overviewPage = 0
    @State private var current: String?
    @State private var focus: Focus?
    @State private var showingList = false
    @State private var building = true
    @State private var graphRevision = 0
    @State private var results: [MemoryGraph.Node] = []

    private struct Filter: Equatable {
        let revision: Int
        let text: String
        let status: MemoryGraph.Status?
    }
    @Environment(\.accessibilityReduceMotion) private var reduced

    private struct Focus: Equatable {
        let id: String
        let direction: MemoryGraph.Direction?
    }

    private struct Screen {
        let visible: [MemoryGraph.Node]
        let total: Int, size: Int, start: Int
    }

    static let pageSize = 9

    init(items: [Item], loading: Bool, open: @escaping (String) -> Void,
         create: @escaping () -> Void, refresh: @escaping () -> Void, focus: String? = nil) {
        self.items = items
        self.loading = loading
        self.open = open
        self.create = create
        self.refresh = refresh
        _focus = State(initialValue: focus.map { Focus(id: $0, direction: nil) })
        _current = State(initialValue: focus)
    }

    /// The nodes on screen. In focus mode the selected note stays at the center.
    private var screen: Screen {
        if let focus, let center = graph.nodes[focus.id] {
            let list = graph.neighbors(of: focus.id, direction: focus.direction)
            let size = Self.pageSize - 1
            let start = min(page * size, max(0, list.count - 1))
            return Screen(visible: [center] + list.dropFirst(start).prefix(size), total: list.count, size: size, start: start)
        }
        let list = results
        if showingList { return Screen(visible: list, total: list.count, size: list.count, start: 0) }
        let start = min(page * Self.pageSize, max(0, list.count - 1))
        return Screen(visible: Array(list.dropFirst(start).prefix(Self.pageSize)), total: list.count,
                      size: Self.pageSize, start: start)
    }

    private var signature: [String] { items.filter { $0.kind == .memories }.map { $0.name + "@" + $0.version } }

    var body: some View {
        let screen = screen
        let selected = screen.visible.first { $0.id == current } ?? screen.visible.first
        VStack(spacing: 0) {
            toolbar.padding(.horizontal, 14).frame(height: 62)
            Divider()
            if (building || loading) && graph.isEmpty {
                LoadingRows(label: tr("Ligando memórias…", "Connecting memories…")).padding(24)
            } else if graph.isEmpty {
                empty
            } else {
                HStack(spacing: 0) {
                    VStack(spacing: 0) {
                        navigation(screen)
                        if showingList && focus == nil && selected != nil {
                            allMemories(selected: selected?.id)
                        } else if let selected {
                            GraphMap(nodes: screen.visible, current: selected.id, focused: focus != nil) { node in
                                select(node.id, follow: focus != nil)
                            }
                            .id(mapKey(screen))
                            .transition(.opacity)
                            legend
                        } else {
                            noResults
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color.paper)
                    .animation(reduced ? nil : .easeOut(duration: 0.16), value: mapKey(screen))
                    if let selected {
                        Divider()
                        inspector(selected)
                            .frame(width: 300)
                            .background(Color.surface)
                    }
                }
            }
        }
        .background(Color.surface)
        .foregroundStyle(Color.ink)
        .task(id: signature) {
            let snapshot = items
            let built = await Task.detached(priority: .userInitiated) { MemoryGraph(snapshot) }.value
            guard !Task.isCancelled else { return }
            graph = built
            results = built.overview
            building = false
            graphRevision += 1
            if let id = focus?.id, graph.nodes[id] == nil { focus = nil; page = overviewPage }
            if let id = current, graph.nodes[id] == nil { current = nil }
        }
        .task(id: Filter(revision: graphRevision, text: query, status: status)) {
            let map = graph, search = query, state = status
            let matches = await Task.detached(priority: .userInitiated) { map.search(search, status: state) }.value
            guard !Task.isCancelled else { return }
            results = matches
            page = min(page, max(0, matches.count - 1) / Self.pageSize)
        }
        .onChange(of: query) { reset() }
        .onChange(of: status) { reset() }
        .onChange(of: showingList) {
            focus = nil
            if let current, let position = results.firstIndex(where: { $0.id == current }) { page = position / Self.pageSize }
        }
    }

    private func mapKey(_ screen: Screen) -> String {
        (focus.map { "focus:\($0.id):\(String(describing: $0.direction))" } ?? "all") + ":\(screen.start):\(screen.total)"
    }

    // MARK: Toolbar

    private var toolbar: some View {
        HStack(spacing: 10) {
            SearchBox(placeholder: tr("Buscar no grafo", "Search graph"), text: $query).frame(maxWidth: 460)
            OptionMenu(values: [nil] + MemoryGraph.Status.allCases.map(Optional.some), selection: $status) { value in
                if let value { return "\(value.plural) (\(graph.count(value)))" }
                return tr("Todas (\(graph.overview.count))", "All (\(graph.overview.count))")
            }.fixedSize()
            Spacer(minLength: 0)
            ChoiceBar(values: [false, true], selection: Binding(
                get: { showingList && focus == nil },
                set: { value in if focus != nil { leaveFocus() }; showingList = value }
            )) { list in
                let label = list ? tr("Lista", "List") : tr("Mapa", "Map")
                Image(systemName: list ? "list.bullet" : "point.3.connected.trianglepath.dotted")
                    .frame(width: 16).accessibilityLabel(label).help(label)
            }.fixedSize()
            Button(action: refresh) {
                if loading { BusyMark() } else { Image(systemName: "arrow.clockwise") }
            }
            .buttonStyle(ActionStyle(.quiet)).keyboardShortcut("r").disabled(loading)
            .accessibilityLabel(tr("Atualizar", "Refresh")).help(tr("Atualizar biblioteca (⌘R)", "Refresh library (⌘R)"))
            Button(action: create) { Label(tr("Nova memória", "New memory"), systemImage: "plus") }
                .primaryActionStyle().keyboardShortcut("n").help(tr("Nova memória (⌘N)", "New memory (⌘N)"))
                .fixedSize()
        }
    }

    private func allMemories(selected: String?) -> some View {
        ScrollViewReader { scroll in
            ScrollView {
                LazyVStack(spacing: 3) {
                    ForEach(results) { node in
                        Button { current = node.id } label: {
                            HStack(spacing: 10) {
                                NodeMark(status: node.status, size: 10)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(verbatim: node.title).fontWeight(.medium).lineLimit(1)
                                    Text(verbatim: node.id).font(.callout.monospaced())
                                        .foregroundStyle(Color.muted).lineLimit(1)
                                }
                                Spacer()
                                if node.item == nil { Badge(node.status.title, .warning) }
                                Label("\(node.degree)", systemImage: "link").foregroundStyle(Color.muted)
                                    .font(.callout.monospacedDigit())
                            }.padding(12).contentShape(Rectangle())
                        }
                        .buttonStyle(SidebarStyle(selected: selected == node.id))
                        .accessibilityAddTraits(selected == node.id ? .isSelected : [])
                        .id(node.id)
                    }
                }.padding(.horizontal, 12)
            }
            .onAppear { if let selected { scroll.scrollTo(selected) } }
            .onChange(of: selected) { if let selected { scroll.scrollTo(selected) } }
        }
    }

    // MARK: Map chrome

    private func navigation(_ screen: Screen) -> some View {
        let paged = screen.total > screen.size
        return HStack(spacing: 8) {
            if focus != nil {
                Button { leaveFocus() } label: { Label(tr("Visão geral", "Overview"), systemImage: "chevron.left") }
                    .buttonStyle(ActionStyle()).keyboardShortcut(.escape, modifiers: [])
                    .help(tr("Voltar à visão geral (Esc)", "Back to overview (Esc)"))
            }
            Text(statusText(screen)).font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
                .accessibilityAddTraits(.updatesFrequently)
            Spacer(minLength: 0)
            if paged {
                Button { turn(-1) } label: { Image(systemName: "chevron.left").frame(width: 14) }
                    .buttonStyle(ActionStyle()).disabled(page == 0)
                    .keyboardShortcut("[", modifiers: .command)
                    .accessibilityLabel(tr("Página anterior", "Previous page")).help(tr("Página anterior (⌘[)", "Previous page (⌘[)"))
                Button { turn(1) } label: { Image(systemName: "chevron.right").frame(width: 14) }
                    .buttonStyle(ActionStyle()).disabled(screen.start + screen.size >= screen.total)
                    .keyboardShortcut("]", modifiers: .command)
                    .accessibilityLabel(tr("Próxima página", "Next page")).help(tr("Próxima página (⌘])", "Next page (⌘])"))
            }
        }
        .padding(.horizontal, 16).frame(height: 52)
    }

    private func statusText(_ screen: Screen) -> String {
        if focus != nil && screen.total == 0 { return tr("Link para si mesma", "Self-link") }
        let range = screen.total > screen.size
            ? "\(screen.start + 1)–\(min(screen.start + screen.size, screen.total))" + tr(" de ", " of ") : ""
        let unit = focus != nil ? (screen.total == 1 ? tr("conexão", "connection") : tr("conexões", "connections")) : (screen.total == 1 ? tr("memória", "memory") : tr("memórias", "memories"))
        let prefix = switch focus?.direction {
        case .outgoing: tr("Aponta para · ", "Links to · ")
        case .incoming: tr("Citada por · ", "Referenced by · ")
        case nil: ""
        }
        return prefix + range + "\(screen.total) " + unit
    }

    private var legend: some View {
        HStack(spacing: 18) {
            Text(tr("Número de links", "Link count")).fontWeight(.medium)
            ForEach(MemoryGraph.Status.allCases, id: \.self) { value in
                HStack(spacing: 6) {
                    NodeMark(status: value, size: 9)
                    Text(value.title)
                }
            }
        }
        .font(.caption).foregroundStyle(Color.muted)
        .padding(.bottom, 14).padding(.top, 4)
        .accessibilityElement(children: .combine)
    }

    private var empty: some View {
        VStack(spacing: 14) {
            EmptyState(symbol: "point.3.connected.trianglepath.dotted",
                       title: tr("Crie a primeira conexão", "Create your first connection"),
                       detail: tr("Use [[meu-projeto]] no texto de uma memória para ligá-la a outra.",
                                  "Type [[my-project]] in a memory to link it to another one."))
            Button(action: create) { Label(tr("Nova memória", "New memory"), systemImage: "plus") }.primaryActionStyle()
        }
        .padding(26).frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var noResults: some View {
        VStack(spacing: 14) {
            EmptyState(symbol: "magnifyingglass", title: tr("Nenhum resultado", "No matches"),
                       detail: tr("Tente outro nome ou trecho do texto.", "Try another name or phrase from the file."))
            Button(tr("Limpar filtros", "Clear filters")) { query = ""; status = nil }.buttonStyle(ActionStyle())
        }.frame(maxHeight: .infinity)
    }

    // MARK: Inspector

    private func inspector(_ node: MemoryGraph.Node) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(verbatim: node.title)
                        .font(.system(size: 20, weight: .semibold)).tracking(-0.3)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let note = node.item {
                        Text(verbatim: note.summary.replacingOccurrences(of: "[[", with: "").replacingOccurrences(of: "]]", with: "")).lineLimit(3).lineSpacing(2).foregroundStyle(Color.muted)
                    }
                    Text(verbatim: "[[\(node.id)]]").font(.callout.monospaced()).foregroundStyle(Color.muted)
                        .textSelection(.enabled)
                }
                VStack(spacing: 8) {
                    if node.item != nil {
                        Button { open(node.id) } label: {
                            Label(tr("Abrir memória", "Open memory"), systemImage: "arrow.up.right.square").frame(maxWidth: .infinity)
                        }
                        .primaryActionStyle().keyboardShortcut(.return, modifiers: .command)
                        .help(tr("Abrir memória (⌘↩)", "Open memory (⌘↩)"))
                    } else {
                        Text(tr("Esta memória não existe. Abra uma das memórias abaixo para corrigir o link.", "This memory is missing. Open a reference below to fix the link."))
                            .foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                    }
                    if node.degree > 0 && focus?.id != node.id {
                        Button { enterFocus(node.id, direction: nil) } label: {
                            Label(tr("Ver conexões", "View connections"), systemImage: "scope").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(ActionStyle())
                    }
                }
                if node.degree == 0 {
                    Text(tr("Memória isolada. Adicione um link como [[outra-memoria]] ao texto para conectá-la.", "Isolated memory. Add a link like [[another-memory]] to connect it."))
                        .foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                } else {
                    references(tr("Aponta para", "Links to"), ids: node.outgoing, of: node, direction: .outgoing)
                    references(tr("Citada por", "Referenced by"), ids: node.incoming, of: node, direction: .incoming)
                }
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .id(node.id)
    }

    @ViewBuilder
    private func references(_ heading: String, ids: [String], of node: MemoryGraph.Node,
                            direction: MemoryGraph.Direction) -> some View {
        if !ids.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                Divider().padding(.bottom, 10)
                HStack {
                    Text(heading).font(.headline)
                    Spacer()
                    Text(ids.count, format: .number).font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
                }
                .padding(.bottom, 4)
                .accessibilityElement(children: .combine)
                ForEach(ids.prefix(Self.pageSize), id: \.self) { id in
                    if let target = graph.nodes[id] { ReferenceRow(node: target) { select(id, follow: true) } }
                }
                if ids.count > Self.pageSize {
                    Button(tr("Ver no grafo (\(ids.count))", "View on graph (\(ids.count))")) { enterFocus(node.id, direction: direction) }
                        .buttonStyle(ActionStyle()).padding(.top, 6)
                }
            }
        }
    }

    // MARK: State

    private func reset() {
        focus = nil
        page = 0
        overviewPage = 0
        current = nil
    }

    private func turn(_ delta: Int) {
        page = max(0, page + delta)
        current = nil
    }

    private func enterFocus(_ id: String, direction: MemoryGraph.Direction?) {
        if focus == nil { overviewPage = page }
        focus = Focus(id: id, direction: direction)
        current = id
        page = 0
    }

    private func leaveFocus() {
        let id = focus?.id
        focus = nil
        page = overviewPage
        // Keep the note selected when it is on the overview page we return to.
        current = id
    }

    /// In focus mode, clicking another note follows it; in the overview it only selects.
    private func select(_ id: String, follow: Bool) {
        if follow && id != focus?.id { enterFocus(id, direction: nil) } else { current = id }
    }
}

// MARK: - Map

private struct GraphMap: View {
    let nodes: [MemoryGraph.Node]
    let current: String
    let focused: Bool
    let select: (MemoryGraph.Node) -> Void

    private struct Edge {
        let from: Int, to: Int, active: Bool, broken: Bool
    }

    var body: some View {
        let points = MemoryGraph.positions(nodes.count)
        let edges = makeEdges()
        GeometryReader { geometry in
            let size = geometry.size
            ZStack {
                RadialGradient(colors: [Color.vermilion.opacity(0.10), .clear], center: .center,
                               startRadius: 10, endRadius: min(size.width, size.height) * 0.58)
                Canvas { context, size in
                    drawGrid(context, size)
                    for edge in edges {
                        draw(edge, points, in: context, size: size)
                    }
                }
                .accessibilityHidden(true)
                ForEach(Array(nodes.enumerated()), id: \.element.id) { index, node in
                    GraphNode(node: node, current: node.id == current, width: min(142, size.width * 0.27)) { select(node) }
                        .position(x: CGFloat(points[index].x) / 6 * size.width,
                                  y: CGFloat(points[index].y) / 6 * size.height + GraphNode.centerOffset)
                }
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 304)
    }

    private func makeEdges() -> [Edge] {
        var highlighted: [Edge] = [], background: [Edge] = []
        for (i, node) in nodes.enumerated() {
            for (j, target) in nodes.enumerated() where node.links(to: target.id) {
                let edge = Edge(from: i, to: j, active: node.id == current || target.id == current,
                                broken: target.item == nil)
                if edge.active { highlighted.append(edge) } else { background.append(edge) }
            }
        }
        // Keep the selected neighborhood legible on dense pages.
        return focused || highlighted.count + background.count > 18 ? highlighted : background + highlighted
    }

    private func drawGrid(_ context: GraphicsContext, _ size: CGSize) {
        var dots = Path()
        let step: CGFloat = 18
        var y = step / 2
        while y < size.height {
            var x = step / 2
            while x < size.width {
                dots.addEllipse(in: CGRect(x: x - 0.9, y: y - 0.9, width: 1.8, height: 1.8))
                x += step
            }
            y += step
        }
        context.fill(dots, with: .color(Color.ink.opacity(0.11)))
    }

    /// Edges bow around the nodes between them, with an arrow halfway along.
    private func draw(_ edge: Edge, _ points: [(x: Double, y: Double)], in context: GraphicsContext, size: CGSize) {
        let sx = size.width / 600, sy = size.height / 600
        let (x, y) = (CGFloat(points[edge.from].x), CGFloat(points[edge.from].y))
        let (a, b) = (CGFloat(points[edge.to].x), CGFloat(points[edge.to].y))
        let start = CGPoint(x: x * 100 * sx, y: y * 100 * sy)
        let color = edge.broken ? Color.red.opacity(0.75) : edge.active ? Color.actionInk : Color.muted.opacity(0.55)
        var path = Path()
        path.move(to: start)
        if edge.from == edge.to {
            path.addCurve(to: start, control1: CGPoint(x: start.x - 94 * sx, y: start.y - 90 * sy),
                          control2: CGPoint(x: start.x + 94 * sx, y: start.y - 90 * sy))
            context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 1.4, lineCap: .round))
            return
        }
        let bend: CGFloat = hypot(x - a, y - b) > 3.5 ? 22 : nodes[edge.to].links(to: nodes[edge.from].id) ? 15 : 7
        let mid = CGPoint(x: ((x + a) * 50 + (y - b) * bend) * sx, y: ((y + b) * 50 + (a - x) * bend) * sy)
        let end = CGPoint(x: a * 100 * sx, y: b * 100 * sy)
        path.addQuadCurve(to: end, control: mid)
        context.stroke(path, with: .color(color), style: StrokeStyle(
            lineWidth: edge.active ? 1.6 : 1.3, lineCap: .round, dash: edge.broken ? [4, 5] : []))

        // The curve's midpoint, pointing along the chord.
        let center = CGPoint(x: (start.x + end.x) / 4 + mid.x / 2, y: (start.y + end.y) / 4 + mid.y / 2)
        let angle = atan2(end.y - start.y, end.x - start.x)
        var arrow = Path()
        arrow.move(to: CGPoint(x: -5, y: -6))
        arrow.addLine(to: CGPoint(x: 3, y: 0))
        arrow.addLine(to: CGPoint(x: -5, y: 6))
        let transform = CGAffineTransform(translationX: center.x, y: center.y).rotated(by: angle)
        context.stroke(arrow.applying(transform), with: .color(color),
                       style: StrokeStyle(lineWidth: 1.4, lineCap: .round, lineJoin: .round))
    }
}

private struct GraphNode: View {
    let node: MemoryGraph.Node
    let current: Bool
    let width: CGFloat
    let action: () -> Void
    @State private var hovering = false
    @Environment(\.accessibilityReduceMotion) private var reduced

    static let dot: CGFloat = 39
    static let labelHeight: CGFloat = 36
    /// The button is taller than the dot; shift it so the dot sits on its slot.
    static let centerOffset = (labelHeight + 6) / 2

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                ZStack {
                    let size: CGFloat = current ? 34 : 28
                    Circle().fill(Color.paper).frame(width: size + 8, height: size + 8)
                    Circle().stroke(current ? Color.actionInk : Color.connected.opacity(0.18), lineWidth: current ? 2 : 4)
                        .frame(width: size + 8, height: size + 8)
                    NodeMark(status: node.status, size: size)
                    if node.degree > 0 {
                        Text(node.degree, format: .number.notation(.compactName))
                            .font(.system(size: 12, weight: .semibold, design: .rounded))
                            .foregroundStyle(node.item == nil ? Color.red : Color.paper)
                            .lineLimit(1).minimumScaleFactor(0.65).frame(width: size - 4)
                    }
                }
                .scaleEffect(hovering ? 1.09 : 1)
                .frame(width: Self.dot, height: Self.dot)
                Text(verbatim: node.title)
                    .font(.system(size: 12, weight: current ? .semibold : .regular))
                    .foregroundStyle(Color.ink)
                    .multilineTextAlignment(.center).lineLimit(2)
                    .padding(.horizontal, 6).padding(.vertical, 3)
                    .background {
                        RoundedRectangle(cornerRadius: 6).fill(Color.surface)
                                .overlay(RoundedRectangle(cornerRadius: 6).stroke(current ? Color.actionInk : Color.hairline))
                    }
                    .frame(width: width, height: Self.labelHeight, alignment: .top)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
        .animation(reduced ? nil : .easeOut(duration: 0.12), value: hovering)
        .animation(reduced ? nil : .easeOut(duration: 0.2), value: current)
        .help("\(node.title) · [[\(node.id)]]")
        .accessibilityLabel("\(node.title), \(node.id), \(node.status.title)")
        .accessibilityAddTraits(current ? .isSelected : [])
    }
}

private struct ReferenceRow: View {
    let node: MemoryGraph.Node
    let action: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                NodeMark(status: node.status, size: 9)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: node.title).lineLimit(1)
                    Text(verbatim: node.item == nil ? tr("Memória ausente", "Missing memory") : node.id)
                        .font(.caption.monospaced()).foregroundStyle(Color.muted).lineLimit(1)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(Color.muted)
            }
            .padding(.vertical, 7).padding(.horizontal, 8)
            .background(Color.ink.opacity(hovering ? 0.055 : 0), in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.horizontal, -8)
        .onHover { hovering = $0 }
        .help(node.title)
    }
}

/// Filled for connected notes, hollow for isolated ones, dashed for missing ones.
private struct NodeMark: View {
    let status: MemoryGraph.Status
    let size: CGFloat

    var body: some View {
        Group {
            switch status {
            case .linked: Circle().fill(Color.connected)
            case .alone: Circle().strokeBorder(Color.muted, lineWidth: 1.5)
            case .missing:
                RoundedRectangle(cornerRadius: 2)
                    .strokeBorder(Color.red.opacity(0.8), style: StrokeStyle(lineWidth: 1.5, dash: [3, 2.5]))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
