import Foundation
import XCTest
@testable import SharingCore

final class LibraryWorkflowTests: XCTestCase {
    private let base = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private var library: Library { Library(home: base, user: base) }

    override func tearDownWithError() throws {
        if fm.fileExists(atPath: base.path) { try fm.removeItem(at: base) }
    }

    func testWaitsForLockWithoutReplayingFailedWrites() async throws {
        let library = library
        _ = try library.items()
        let lock = base.appendingPathComponent(".lock")
        try Data("1234".utf8).write(to: lock)
        let waiting = Task {
            try await library.perform { try $0.save(.memories, name: "note", title: "Title", body: "Text") }
        }
        try await Task.sleep(for: .milliseconds(55))
        XCTAssertEqual(try String(contentsOf: lock, encoding: .utf8), "1234")
        try fm.removeItem(at: lock)
        let saved = try await waiting.value
        XCTAssertEqual(try library.memory("note")?.version, saved.version)
        do {
            _ = try await library.perform { try $0.save(.memories, name: "note", title: "Revision", body: "New") }
            XCTFail("Expected a collision")
        } catch is Failure {}
        XCTAssertEqual(try library.memory("note")?.title, "Title")
    }

    func testStaleMemberPreventsAnyBatchDeletion() throws {
        let first = try library.save(.memories, name: "first", title: "First", body: "One")
        let second = try library.save(.memories, name: "second", title: "Second", body: "Two")
        let updated = try library.save(.memories, name: "second", title: "Edited", body: "Three", version: second.version)
        XCTAssertThrowsError(try library.remove([first, second]))
        XCTAssertEqual(try library.items().count, 2)
        try library.remove([first, updated])
        XCTAssertTrue(try library.items().isEmpty)
        let trash = base.appendingPathComponent("trash")
        let group = try XCTUnwrap(fm.contentsOfDirectory(at: trash, includingPropertiesForKeys: nil).first)
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: group.path).sorted(), ["first.md", "second.md"])
    }

    func testLocalSearchRanksExactTitlesAndMatchesAcrossFields() async throws {
        let notes = [
            try library.save(.memories, name: "project", title: "Decisão do projeto", body: "Ação no próximo mês"),
            try library.save(.memories, name: "another", title: "Outra", body: "Uma decisão sobre o projeto"),
            try library.save(.memories, name: "exact", title: "Decisão", body: "Resultados"),
            try library.save(.mcps, name: "project-docs", body: ServerDefinition(input: "https://example.org/mcp").json),
        ]
        let index = LibrarySearch(notes)
        let found = await index.search("decisao")
        XCTAssertEqual(found.map(\.name), ["exact", "project", "another"])
        XCTAssertEqual(index.results("  PROJECT próXimo  ").map(\.name), ["project"])
        XCTAssertEqual(index.results("project", kind: .mcps).map(\.name), ["project-docs"])
        XCTAssertEqual(index.results(" ", kind: .memories).count, 3)
    }

    func testDeepSearchResultProvidesContextAndOmitsServerJSON() throws {
        let note = try library.save(.memories, name: "team", title: "Team",
                                    body: String(repeating: "Team ", count: 95) + "Decisão do semestre.")
        XCTAssertTrue(note.excerpt(matching: ["decisao"]).hasSuffix("Decisão do semestre."))
        let config = try ServerDefinition(input: "npx example-server", variables: "SENSITIVE_ENV_NAME")
        let server = try library.save(.mcps, name: "example", body: config.json)
        XCTAssertFalse(server.excerpt(matching: ["sensitive_env_name"]).contains("SENSITIVE_ENV_NAME"))
    }

    func testSelectionExcludesInstalledAndAmbiguousIdentifiers() throws {
        func server(_ name: String) throws -> ImportChoice {
            .server(try ServerDefinition(input: "https://example.org/mcp", identifier: name))
        }
        let options = try ImportOptions(["ready", "new", "other", "dup", "dup"].map(server), installed: ["ready"])
        XCTAssertEqual(options.initial(["ready", "new", "dup"]), [1])
        XCTAssertEqual(options.selectable(options.matching("")), [1, 2])
        var selected: Set<Int> = [2]
        selected.formUnion(options.selectable(options.matching("NEW")))
        options.toggle(0, in: &selected)
        options.toggle(3, in: &selected)
        options.toggle(4, in: &selected)
        XCTAssertEqual(selected, [1, 2, 4])
        selected.subtract(options.selectable(options.matching("new")))
        XCTAssertEqual(selected, [2, 4])
    }

    func testGitHubScopesStayOnTheReviewedCommit() throws {
        let commit = String(repeating: "a", count: 40)
        func document(_ repo: String, _ revision: String) -> URL {
            URL(string: "https://github.com/\(repo)/blob/\(revision)/skills/a/SKILL.md")!
        }
        let file = document("user/repo", commit)
        XCTAssertEqual(try GitHubSource(documents: [file]).repository, "user/repo")
        XCTAssertThrowsError(try GitHubSource(documents: [file, document("user/other", commit)]))
        XCTAssertThrowsError(try GitHubSource(documents: [document("user/repo", "main")]))
        XCTAssertEqual(try GitHubSource("https://github.com/owner/repo/?tab=readme#intro").repository, "owner/repo")
    }
}
