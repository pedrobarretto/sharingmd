import Foundation
import XCTest
@testable import SharingCore

final class ContextTests: XCTestCase {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    var library: Library { Library(home: base.appendingPathComponent(".sharingmd"), user: base) }
    let index = ContextIndex()

    override func tearDownWithError() throws {
        if fm.fileExists(atPath: base.path) { try fm.removeItem(at: base) }
    }

    private func search(_ items: [Item], _ query: String, offset: Int = 0) throws -> [Object] {
        try XCTUnwrap(index.search(items, query: query, offset: offset)["items"] as? [Object])
    }

    func testRankingAndLinksAcrossVersions() throws {
        let intro = "Publicação " + String(repeating: "Outro tópico. ", count: 100)
        let other = try library.save(.memories, name: "other", title: "Outro", body: intro + "canário")
        let recipe = try library.save(.memories, name: "recipe", title: "Guia",
                                      body: intro + "\n## Procedimento\nPublicação    canário: 5%.")
        let title = try library.save(.memories, name: "rollout", title: "Publicação canário",
                                     body: "[[recipe]] [[missing]] `[[other]]`")
        let items = [other, recipe, title]
        let query = "PUBLICACAO canario"
        let results = try search(items, query)
        XCTAssertEqual(results.compactMap { $0["id"] as? String }, ["rollout", "recipe", "other"])
        XCTAssertEqual(results[0]["links"] as? [String], ["recipe"])
        XCTAssertEqual(results[1]["backlinks"] as? [String], ["rollout"])
        XCTAssertEqual(results[1]["excerpt"] as? String, "## Procedimento Publicação canário: 5%.")
        XCTAssertEqual(try search(items, query, offset: 2).first?["id"] as? String, "other")
        XCTAssertNil(try search([recipe], "").first?["backlinks"])
        let update = try library.save(.memories, name: "recipe", title: "Guia", body: "Novo", version: recipe.version)
        XCTAssertTrue(try search([update], query).isEmpty)
    }

    func testOnlyAppliedSkillsAreIndexed() throws {
        let source = "---\nname: build\ndescription: Check\n---\n" + String(repeating: "x", count: 159)
            + "🌿" + String(repeating: "y", count: 75) + "smoke tests " + String(repeating: "🌿", count: 400)
        let skill = try library.save(.skills, name: "build", body: source)
        try library.apply(library.plan(.codex, helper: URL(fileURLWithPath: "/usr/bin/true")))
        XCTAssertTrue(try library.approvedSkills(.claude).isEmpty)
        let result = try search(library.approvedSkills(.codex), "smoke tests")
        let excerpt = try XCTUnwrap(result.first?["excerpt"] as? String)
        XCTAssertTrue(excerpt.contains("smoke tests"))
        XCTAssertLessThanOrEqual(excerpt.utf16.count, 240)
        XCTAssertFalse(excerpt.contains("�"))
        try library.save(.skills, name: "build", body: source + "new", version: skill.version)
        XCTAssertTrue(try library.approvedSkills(.codex).isEmpty)
    }
}
