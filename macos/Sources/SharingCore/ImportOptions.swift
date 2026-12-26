import Foundation

/// A shared identifier can occur in several folders. Only a user can choose a variant.
public struct ImportOptions: Sendable {
    public let choices: [ImportChoice]
    public let installed: Set<String>
    private let variants: [String: [Int]]
    private let searchTerms: [String]

    public init(_ choices: [ImportChoice], installed: Set<String>) {
        self.choices = choices
        self.installed = installed
        variants = Dictionary(grouping: choices.indices, by: { choices[$0].id })
        searchTerms = choices.map { MemoryGraph.normalize($0.name + " " + $0.detail) }
    }

    public func matching(_ filter: String) -> [Int] {
        let words = MemoryGraph.normalize(filter).split(whereSeparator: \.isWhitespace)
        return choices.indices.filter { i in words.allSatisfy { searchTerms[i].contains($0) } }
    }

    public func ambiguous(_ index: Int) -> Bool {
        (variants[choices[index].id]?.count ?? 0) > 1
    }

    public func selectable(_ indices: [Int]) -> Set<Int> {
        Set(indices.filter { !installed.contains(choices[$0].name) && !ambiguous($0) })
    }

    public func initial(_ requested: Set<String>) -> Set<Int> {
        let wanted = choices.indices.filter {
            requested.isEmpty ? choices.count == 1 : requested.contains(choices[$0].name)
        }
        return selectable(wanted)
    }

    public func toggle(_ index: Int, in selected: inout Set<Int>) {
        guard choices.indices.contains(index), !installed.contains(choices[index].name) else { return }
        if selected.remove(index) != nil { return }
        selected.subtract(variants[choices[index].id] ?? [])
        selected.insert(index)
    }
}
