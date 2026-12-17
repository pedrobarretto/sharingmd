import Foundation
import XCTest
@testable import SharingCore

final class SharingCoreTests: XCTestCase {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    var library: Library { Library(home: base.appendingPathComponent(".sharingmd"), user: base) }
    let skill = "---\nname: build\ndescription: Compile\n---\n\nRun the tests."
    let helper = URL(fileURLWithPath: "/usr/bin/true")

    override func tearDownWithError() throws {
        if fm.fileExists(atPath: base.path) { try fm.removeItem(at: base) }
    }

    func testMemoryLockConflictAndTrash() throws {
        let note = try library.save(.memories, name: "texto", title: "Língua", body: "Português")
        XCTAssertEqual(try String(contentsOf: library.file(for: note), encoding: .utf8), "# Língua\n\nPortuguês\n")
        XCTAssertThrowsError(try library.save(.memories, name: "../bad", title: "A", body: "B"))
        XCTAssertThrowsError(try library.save(.memories, name: "texto", title: "A", body: "B"))
        let updated = try library.save(.memories, name: "texto", title: "A", body: "B", version: note.version)
        XCTAssertThrowsError(try library.remove(note))
        XCTAssertThrowsError(try library.locked { try library.items() })
        try library.remove(updated)
        XCTAssertNil(try library.memory("texto"))
        XCTAssertTrue(fm.fileExists(atPath: library.home.appendingPathComponent("trash").path))
    }

    func testMemoryReferences() throws {
        let body = #"""
        [[ola-mundo]] [[ola-mundo]] [[a_2]] [[123]] [[invalid--id]] [[constructor]]
        \[[literal]] \\[[real]] ``[[code]] ` inner``
        `span
        [[hidden]]`
          ````md
        [[example]]
        ```
        [[still-code]]
        `````
        ` unmatched [[visible]]
        ~~~
        [[missing-end]]
        """#
        let memory = try library.save(.memories, name: "test", title: "Test", body: body)
        XCTAssertEqual(memory.links, ["ola-mundo", "a_2", "123", "real", "visible"])
    }

    func testValidationAndSkillAssets() throws {
        XCTAssertThrowsError(try library.save(.skills, name: "other", body: skill))
        XCTAssertThrowsError(try library.save(.mcps, name: "secret", body: #"{"type":"http","url":"https://foo.org/?key=123"}"#))
        XCTAssertThrowsError(try library.save(.mcps, name: "cli", body: #"{"type":"stdio","command":"cli","env":{"SECRET":"bad"}}"#))
        let item = try library.save(.skills, name: "build", body: skill)
        let path = try library.file(for: item).deletingLastPathComponent().appendingPathComponent("run.sh")
        try writeFile(Data("run".utf8), to: path)
        XCTAssertThrowsError(try library.remove(item))
        let current = try XCTUnwrap(library.items().first)
        try library.save(.skills, name: "build", body: skill + " Updated", version: current.version)
        XCTAssertEqual(try readFile(path), Data("run".utf8))
        try fm.createSymbolicLink(at: path.deletingLastPathComponent().appendingPathComponent("link"), withDestinationURL: path)
        XCTAssertThrowsError(try library.items())
    }

    func testAgentCycleKeepsPersonalSettings() throws {
        let toml = base.appendingPathComponent(".codex/config.toml")
        let json = base.appendingPathComponent(".claude.json")
        try writeFile(Data("model = \"custom\"\n".utf8), to: toml)
        try writeFile(Data(#"{"theme":"dark"}"#.utf8), to: json)
        try library.save(.skills, name: "build", body: skill)
        try library.save(.mcps, name: "docs", body: #"{"type":"http","url":"https://example.org/mcp","tokenEnv":"DOCS"}"#)
        try library.save(.mcps, name: "cli", body: #"{"type":"stdio","command":"binary","env":["CLI_KEY"]}"#)
        for agent in Agent.allCases {
            let plan = try library.plan(agent, helper: helper)
            XCTAssertFalse(plan.paths.isEmpty)
            try library.apply(plan)
            XCTAssertTrue(library.connected(agent))
            XCTAssertTrue(try library.plan(agent, helper: helper).paths.isEmpty)
            let config = try String(contentsOf: agent == .claude ? json : toml, encoding: .utf8)
            XCTAssertTrue(config.contains("CLI_KEY"))
            XCTAssertTrue(config.contains("DOCS"))
            try library.apply(library.plan(agent, helper: helper, disconnect: true))
            XCTAssertFalse(library.connected(agent))
        }
        XCTAssertEqual(try String(contentsOf: toml, encoding: .utf8), "model = \"custom\"\n")
        XCTAssertTrue(try String(contentsOf: json, encoding: .utf8).contains("dark"))
    }

    func testDoesNotReplaceExistingAgentChanges() throws {
        let config = base.appendingPathComponent(".codex/config.toml")
        let plan = try library.plan(.codex, helper: helper)
        try writeFile(Data("[mcp_servers.sharingmd]\ncommand = \"mine\"\n".utf8), to: config)
        XCTAssertThrowsError(try library.apply(plan))
        XCTAssertThrowsError(try library.plan(.codex, helper: helper))
        XCTAssertFalse(library.connected(.codex))
    }

    func testSync() throws {
        let remote = base.appendingPathComponent("private.git")
        try directory(base)
        let git = Process()
        git.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        git.arguments = ["init", "--bare", "-b", "main", remote.path]
        try git.run()
        git.waitUntilExit()
        XCTAssertEqual(git.terminationStatus, 0)
        let second = Library(home: base.appendingPathComponent("second"), user: base)
        try library.save(.memories, name: "abc", title: "ABC", body: "One")
        XCTAssertFalse(try library.syncIfNeeded())
        try library.sync(remote.path)
        XCTAssertFalse(try library.syncIfNeeded())
        try second.sync(remote.path)
        let envelope = "logins/" + String(repeating: "a", count: 64) + ".enc"
        try writeFile(Data("encrypted".utf8), to: library.root.appendingPathComponent(envelope))
        XCTAssertTrue(try library.syncIfNeeded())
        XCTAssertTrue(try second.syncIfNeeded())
        XCTAssertEqual(try readFile(second.root.appendingPathComponent(envelope)), Data("encrypted".utf8))
        let note = try XCTUnwrap(second.memory("abc"))
        try second.save(.memories, name: "abc", title: "ABC", body: "Two", version: note.version)
        XCTAssertTrue(try second.syncIfNeeded())
        XCTAssertTrue(try library.syncIfNeeded())
        XCTAssertFalse(try library.syncIfNeeded())
        XCTAssertEqual(try library.memory("abc")?.body, "Two")
        try library.save(.skills, name: "build", body: skill)
        try library.save(.mcps, name: "docs", body: #"{"type":"http","url":"https://example.org/mcp"}"#)
        XCTAssertTrue(try library.syncIfNeeded())
        XCTAssertTrue(try second.syncIfNeeded())
        XCTAssertEqual(Set(try second.items().map(\.name)), ["abc", "docs", "build"])
        try second.remove(XCTUnwrap(second.memory("abc")))
        XCTAssertTrue(try second.syncIfNeeded())
        XCTAssertTrue(try library.syncIfNeeded())
        XCTAssertNil(try library.memory("abc"))
        XCTAssertThrowsError(try library.sync("https://user:token@example.org/secret.git"))
    }
}
