import Foundation
import XCTest
@testable import SharingCore

final class MemoryGraphTests: XCTestCase {
    private func memory(_ name: String, _ title: String, _ body: String) -> Item {
        Item(kind: .memories, name: name, title: title, body: body, summary: "", version: name,
             links: memoryLinks(body), modified: Date())
    }

    func testNodesLinksAndMissingMemories() {
        let graph = MemoryGraph([
            memory("style", "Guia de estilo", "Veja [[onboarding]]."),
            memory("onboarding", "Onboarding", "[[project]] [[security]] [[agents]]"),
            memory("project", "Plano do projeto", "[[onboarding]]"),
            memory("security", "Segurança de dados", "[[project]] [[team]]"),
            memory("meetings", "Reuniões", "Sem links."),
            Item(kind: .skills, name: "build", title: "Build", body: "[[style]]", summary: "", version: "",
                 links: [], modified: Date()),
        ])
        XCTAssertEqual(graph.overview.first?.id, "onboarding")
        XCTAssertEqual(graph.nodes["onboarding"]?.outgoing, ["project", "security", "agents"])
        XCTAssertEqual(graph.nodes["onboarding"]?.incoming, ["style", "project"])
        XCTAssertEqual(graph.nodes["agents"]?.status, .missing)
        XCTAssertEqual(graph.nodes["meetings"]?.status, .alone)
        XCTAssertEqual(graph.nodes["style"]?.status, .linked)
        XCTAssertNil(graph.nodes["build"])
        XCTAssertEqual(graph.overview.count, 7)
        XCTAssertEqual(graph.overview.last?.id, "meetings")
        XCTAssertEqual(graph.count(.missing), 2)
        XCTAssertEqual(graph.neighbors(of: "onboarding").map(\.id), ["project", "security", "agents", "style"])
        XCTAssertEqual(graph.neighbors(of: "onboarding", direction: .incoming).map(\.id), ["style", "project"])
    }

    func testSearchIgnoresAccentsAndFiltersStatus() {
        let graph = MemoryGraph([
            memory("security", "Segurança de dados", "Chaves ficam no [[cofre]]."),
            memory("notes", "Anotações", "Texto sobre AVIÃO."),
        ])
        XCTAssertEqual(graph.search("seguranca").map(\.id), ["security"])
        XCTAssertEqual(graph.search("aviao").map(\.id), ["notes"])
        XCTAssertEqual(graph.search("cofre").map(\.id), ["security", "cofre"])
        XCTAssertEqual(graph.search("", status: .missing).map(\.id), ["cofre"])
        XCTAssertEqual(graph.search("  ").count, 3)
    }

    func testSelfLinksAndCyclesStayFinite() {
        let graph = MemoryGraph([
            memory("a", "A", "[[a]] [[b]]"),
            memory("b", "B", "[[c]]"),
            memory("c", "C", "[[a]]"),
        ])
        XCTAssertEqual(graph.overview.map(\.id), ["a", "b", "c"])
        XCTAssertEqual(graph.neighbors(of: "a").map(\.id), ["b", "c"])
    }

    func testPositionsMatchWebLayout() {
        XCTAssertTrue(MemoryGraph.positions(0).isEmpty)
        XCTAssertEqual(MemoryGraph.positions(2).map { [$0.x, $0.y] }, [[1, 3], [5, 3]])
        let trio = MemoryGraph.positions(3)
        XCTAssertEqual(trio[0].x, 3)
        XCTAssertEqual(trio[1].x + trio[2].x, 6, accuracy: 0.01)
        XCTAssertEqual(trio[1].y, trio[2].y, accuracy: 0.01)
        XCTAssertEqual(Set(MemoryGraph.positions(9).map { "\($0.x),\($0.y)" }).count, 9)
    }
}
