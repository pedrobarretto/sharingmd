import Foundation
import XCTest
@testable import SharingCore

final class ImportTests: XCTestCase {
    let base = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    var library: Library { Library(home: base.appendingPathComponent("home"), user: base) }

    override func tearDownWithError() throws {
        if fm.fileExists(atPath: base.path) { try fm.removeItem(at: base) }
    }

    func testGitHub() throws {
        let source = try GitHubSource("npx skills add https://github.com/acme/demo.git --skill abc -y")
        XCTAssertEqual(source.repository, "acme/demo")
        XCTAssertEqual(source.requested, ["abc"])
        for bad in ["https://github.com.evil/a/b", "-c/evil", "owner/..", "a/b/c", "a/b; echo", "a/b --skill"] {
            XCTAssertThrowsError(try GitHubSource(bad))
        }
    }

    func testNestedSelection() throws {
        let root = base.appendingPathComponent("repo")
        let folder = root.appendingPathComponent("skills/.curated/different")
        let skill = "---\r\nname: build\r\ndescription: Compile\r\n---\r\n# Usage\r\n"
        try writeFile(Data(skill.utf8), to: folder.appendingPathComponent("SKILL.md"))
        try writeFile(Data("run".utf8), to: folder.appendingPathComponent("run.sh"))
        try writeFile(Data("bad".utf8), to: root.appendingPathComponent("other/SKILL.md"))
        let choices = try RepositoryImport.discover(in: root, kind: .skills)
        XCTAssertEqual(choices.map(\.name), ["build"])
        XCTAssertEqual(try RepositoryImport.discover(in: root, kind: .skills,
                        allowed: ["skills/.curated/different/SKILL.md"]).map(\.name), ["build"])
        XCTAssertTrue(try RepositoryImport.discover(in: root, kind: .skills, allowed: ["other/SKILL.md"]).isEmpty)
        XCTAssertThrowsError(try library.install(choices + choices))
        XCTAssertTrue(try library.items().isEmpty)
        try library.install(choices)
        XCTAssertThrowsError(try library.install(choices))
        let item = try XCTUnwrap(library.items().first)
        XCTAssertEqual(item.source, skill)
        XCTAssertEqual(try SkillDocument(item.source).markdown, "# Usage\n")
        XCTAssertEqual(try readFile(library.root.appendingPathComponent("skills/build/run.sh")), Data("run".utf8))
    }

    func testLocalFolderSelectionIncludesReferencesAndRejectsTheEntireConflictingBatch() throws {
        func folder(_ name: String) throws -> URL {
            let path = base.appendingPathComponent("downloads/" + name)
            let source = "---\nname: \(name)\ndescription: Sample\n---\n\nRead notes.md"
            try writeFile(Data(source.utf8), to: path.appendingPathComponent("SKILL.md"))
            try writeFile(Data(name.utf8), to: path.appendingPathComponent("notes.md"))
            return path
        }
        let folders = try ["first", "second", "third"].map(folder)
        XCTAssertEqual(try library.importSkills([folders[0], folders[2]]), ["first", "third"])
        XCTAssertThrowsError(try library.importSkills([folders[1], folders[2]]))
        XCTAssertEqual(try library.items().map(\.name).sorted(), ["first", "third"])
        XCTAssertEqual(try readFile(library.root.appendingPathComponent("skills/third/notes.md")), Data("third".utf8))
    }

    func testCommand() throws {
        let server = try ServerDefinition(input: #"npx -y @org/my-server@3 "two words" 'three words'"#, variables: "FOO, BAR")
        XCTAssertEqual(server.name, "my-server")
        let config = try serverConfig(server.json)
        XCTAssertEqual(config["args"] as? [String], ["-y", "@org/my-server@3", "two words", "three words"])
        XCTAssertEqual(config["env"] as? [String], ["FOO", "BAR"])
        XCTAssertEqual(try ServerDefinition(input: "claude mcp add demo -- uvx server").name, "demo")
        let url = try ServerDefinition(input: "codex mcp add docs --url https://example.com/mcp", variables: "TOKEN")
        XCTAssertEqual(try serverConfig(url.json)["tokenEnv"] as? String, "TOKEN")
        XCTAssertEqual(try ServerDefinition(input: "https://mcp.figma.com/mcp").name, "figma")
        for bad in ["npx foo | bar", "npx 'test", "https://a.com/?api=key", "npx foo --token secret", "TOKEN=bad npx foo"] {
            XCTAssertThrowsError(try ServerDefinition(input: bad))
        }
    }

    func testManifests() throws {
        let config = #"{"mcpServers":{"Docs":{"url":"https://example.org/mcp"},"bad":{"command":"abc","env":{"SECRET":"bad"}}}}"#
        XCTAssertEqual(ServerDefinition.discover(Data(config.utf8)).map(\.name), ["docs"])
        let registry = #"{"name":"org/server","packages":[{"registryType":"npm","identifier":"@org/server","transport":{"type":"stdio"},"version":"1.0"}]}"#
        XCTAssertEqual(ServerDefinition.discover(Data(registry.utf8)).first?.summary, "npx -y @org/server@1.0")
    }

    func testOAuthEndpoint() throws {
        let item = try library.save(.mcps, name: "docs", body: #"{"type":"http","url":"https://example.org/mcp"}"#)
        let token = try library.save(.mcps, name: "private", body: #"{"type":"http","url":"https://example.org/mcp","tokenEnv":"KEY"}"#)
        XCTAssertEqual(item.oauthEndpoint, "https://example.org/mcp")
        XCTAssertNil(token.oauthEndpoint)
    }

    func testLiveExamples() async throws {
        guard ProcessInfo.processInfo.environment["SHARINGMD_LIVE"] == "1" else { throw XCTSkip("GitHub offline") }
        for (repo, names) in [("anthropics/skills", ["frontend-design", "pdf", "docx"]),
                              ("openai/skills", ["figma", "gh-fix-ci"]),
                              ("vercel-labs/agent-skills", ["web-design-guidelines", "vercel-react-best-practices"]),
                              ("modelcontextprotocol/servers", ["server-fetch", "mcp-docs"])] {
            let discovery = try await RepositoryImport(GitHubSource(repo), kind: repo.hasSuffix("servers") ? .mcps : .skills)
            try withExtendedLifetime(discovery) {
                let found = discovery.choices.filter { names.contains($0.name) }
                XCTAssertEqual(Set(found.map(\.name)), Set(names))
                try library.install(found)
            }
        }
    }
}
