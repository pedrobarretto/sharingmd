import Foundation

/// The memory map shared with the web library (`public/memory-graph.js`):
/// each `[[id]]` is an edge, and an id without a file is a missing memory.
public struct MemoryGraph: Sendable {
    public enum Status: String, CaseIterable, Sendable {
        case linked, alone, missing

        public var title: String {
            switch self {
            case .linked: tr("Conectada", "Connected")
            case .alone: tr("Isolada", "Isolated")
            case .missing: tr("Ausente", "Missing")
            }
        }

        public var plural: String {
            switch self {
            case .linked: tr("Conectadas", "Connected")
            case .alone: tr("Isoladas", "Isolated")
            case .missing: tr("Ausentes", "Missing")
            }
        }
    }

    public enum Direction: Sendable { case outgoing, incoming }

    public struct Node: Identifiable, Sendable {
        public let id: String
        public fileprivate(set) var item: Item?
        public fileprivate(set) var outgoing: [String] = []
        public fileprivate(set) var incoming: [String] = []
        fileprivate var searchText = Data()

        public var title: String { item?.title ?? id }
        public var degree: Int { incoming.count + outgoing.count }
        public var status: Status { item == nil ? .missing : degree > 0 ? .linked : .alone }

        public func links(to other: String) -> Bool { outgoing.contains(other) }
    }

    public let nodes: [String: Node]
    /// Every node, starting with the biggest hub and keeping neighborhoods
    /// together so that each overview page shows related notes.
    public let overview: [Node]

    public init(_ items: [Item]) {
        var nodes: [String: Node] = [:]
        var order: [String] = []
        func touch(_ id: String) {
            if nodes[id] == nil {
                nodes[id] = Node(id: id)
                order.append(id)
            }
        }
        for item in items where item.kind == .memories {
            touch(item.name)
            guard nodes[item.name]?.item == nil else { continue }
            nodes[item.name]?.item = item
            nodes[item.name]?.outgoing = item.links
            nodes[item.name]?.searchText = Data(MemoryGraph.normalize(item.title + "\n" + item.body).utf8)
            for id in item.links {
                touch(id)
                nodes[id]?.incoming.append(item.name)
            }
        }
        self.nodes = nodes

        // Present memories first, then by degree; ties keep the library order.
        let rank = Dictionary(uniqueKeysWithValues: order.enumerated().map { ($1, $0) })
        let hubs = order.compactMap { nodes[$0] }.sorted {
            if ($0.item == nil) != ($1.item == nil) { return $0.item != nil }
            if $0.degree != $1.degree { return $0.degree > $1.degree }
            return rank[$0.id]! < rank[$1.id]!
        }
        // Breadth-first and iterative: long chains and cycles stay cheap.
        var seen = Set<String>(), ordered: [Node] = []
        for hub in hubs where seen.insert(hub.id).inserted {
            var index = ordered.count
            ordered.append(hub)
            while index < ordered.count {
                let node = ordered[index]
                for id in node.outgoing + node.incoming where seen.insert(id).inserted {
                    if let next = nodes[id] { ordered.append(next) }
                }
                index += 1
            }
        }
        overview = ordered
    }

    public var isEmpty: Bool { overview.isEmpty }

    public func count(_ status: Status) -> Int { overview.filter { $0.status == status }.count }

    /// Filters by status and by title, identifier or text, ignoring case and accents.
    public func search(_ query: String, status: Status? = nil) -> [Node] {
        let query = MemoryGraph.normalize(query.trimmingCharacters(in: .whitespacesAndNewlines))
        if query.isEmpty && status == nil { return overview }
        let bytes = Data(query.utf8)
        return overview.filter { node in
            if let status, node.status != status { return false }
            return query.isEmpty || node.id.contains(query) || node.searchText.range(of: bytes) != nil
        }
    }

    /// The notes linked to `id`, without the note itself.
    public func neighbors(of id: String, direction: Direction? = nil) -> [Node] {
        guard let node = nodes[id] else { return [] }
        let ids: [String] = switch direction {
        case .outgoing: node.outgoing
        case .incoming: node.incoming
        case nil: node.outgoing + node.incoming
        }
        var seen: Set<String> = [id]
        return ids.compactMap { seen.insert($0).inserted ? nodes[$0] : nil }
    }

    static func normalize(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "pt_BR"))
    }

    /// Shared with the web map. A single pair spans the map, larger groups orbit the hub.
    public static func positions(_ count: Int) -> [(x: Double, y: Double)] {
        guard count > 0 else { return [] }
        if count == 2 { return [(1, 3), (5, 3)] }
        var points = [(x: 3.0, y: 3.0)]
        for i in 0..<(count - 1) {
            let angle = 2 * Double.pi * Double(i) / Double(count - 1)
            points.append((3 + 2.14 * cos(angle), 3 + 2.03 * sin(angle)))
        }
        return points
    }
}
