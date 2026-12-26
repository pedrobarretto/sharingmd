import Foundation
import XCTest
@testable import SharingCore

final class InstalledTests: XCTestCase {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    var library: Library { Library(home: base.appendingPathComponent(".sharingmd"), user: base) }
    var claude: URL { base.appendingPathComponent(".claude.json") }
    var codex: URL { base.appendingPathComponent(".codex/config.toml") }
    var project: URL { base.appendingPathComponent("app") }

    let toml = """
    model = "o3"

    # SharingMD begin
    [mcp_servers.sharingmd]
    command = "node"
    args = ["mcp"]
    # SharingMD end

    [mcp_servers.expo]
    url = "https://mcp.expo.dev/mcp?token=private"

    [mcp_servers.expo.tools.search]
    enabled = false

    # Trusted folders
    [projects."/work"]
    trust_level = "trusted"

    [mcp_servers.playwright]
    command = "npx"
    args = ["-y", "@playwright/mcp", "--api-key", "private-value"]

    """

    override func setUpWithError() throws {
        try directory(project)
        let document: Object = [
            "numStartups": 3,
            "mcpServers": [
                "sharingmd": ["type": "stdio", "command": "node", "args": ["mcp"]],
                "docs": ["type": "stdio", "command": "docs-mcp", "args": ["--token=abc"], "env": ["KEY": "literal"]],
            ],
            "projects": [project.path: ["allowedTools": [String](), "mcpServers": [
                "expo": ["type": "http", "url": "https://mcp.expo.dev/mcp"],
            ]]],
        ]
        try writeFile(encodeJSON(document, pretty: true), to: claude)
        try writeFile(Data(toml.utf8), to: codex)
        let claudeState: Object = ["servers": ["sharingmd": ["type": "stdio", "command": "node", "args": ["mcp"]]]]
        try writeFile(encodeJSON(claudeState), to: library.home.appendingPathComponent("claude.json"))
        let codexState: Object = ["toml": "# SharingMD begin\n[mcp_servers.sharingmd]\ncommand = \"node\"\nargs = [\"mcp\"]\n# SharingMD end"]
        try writeFile(encodeJSON(codexState), to: library.home.appendingPathComponent("codex.json"))
    }

    override func tearDownWithError() throws { try fm.removeItem(at: base) }

    func testListsEveryScopeWithoutSecrets() throws {
        let (servers, problems) = library.installedServers()
        XCTAssertEqual(problems, [])
        XCTAssertEqual(servers.map(\.id), [
            "claude//docs", "claude//sharingmd", "claude/" + project.path + "/expo",
            "codex//expo", "codex//playwright", "codex//sharingmd",
        ])
        XCTAssertEqual(servers.map(\.remote), [false, false, true, true, false, false])
        XCTAssertEqual(servers.map(\.managed), [false, true, false, false, false, true])
        XCTAssertEqual(servers.map(\.summary), [
            "docs-mcp --token=•••", "node mcp", "https://mcp.expo.dev/mcp",
            "https://mcp.expo.dev/mcp", "npx -y @playwright/mcp --api-key •••", "node mcp",
        ])
        XCTAssertFalse(servers.map(\.summary).joined().contains("private"))
        // Fixed in test/installed.test.js too: the CLI on another device checks the same digest.
        XCTAssertEqual(servers[2].fingerprint, "24157863e7c94f738ceeb33fa539500e1f22626813f3e003ab94049ee6e43d5f")
        XCTAssertEqual(servers[4].fingerprint, "7ebb9957880850cce9fe3b29e07ee6cc9ee2178d4d65fd6278cb17bcd5af3372")
    }

    func testRemovesProjectServerFromClaude() throws {
        let servers = library.installedServers().servers
        let expo = try XCTUnwrap(servers.first { $0.agent == .claude && $0.name == "expo" })
        let backup = try library.removeInstalled(expo)
        let document = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: claude)) as? Object)
        let settings = try XCTUnwrap((document["projects"] as? Object)?[project.path] as? Object)
        XCTAssertEqual((settings["mcpServers"] as? Object)?.count, 0)
        XCTAssertEqual(document["numStartups"] as? Int, 3)
        XCTAssertEqual(((document["mcpServers"] as? Object)?["docs"] as? Object)?["env"] as? [String: String], ["KEY": "literal"])
        XCTAssertTrue(try String(contentsOf: backup, encoding: .utf8).contains("mcp.expo.dev"))
        XCTAssertThrowsError(try library.removeInstalled(expo))
        let managed = try XCTUnwrap(servers.first { $0.agent == .claude && $0.name == "sharingmd" })
        let protected = try Data(contentsOf: claude)
        XCTAssertThrowsError(try library.removeInstalled(managed))
        XCTAssertEqual(try Data(contentsOf: claude), protected)
    }

    func testRemovesCodexTableAndKeepsTheRest() throws {
        let servers = library.installedServers().servers
        let expo = try XCTUnwrap(servers.first { $0.agent == .codex && $0.name == "expo" })
        try library.removeInstalled(expo)
        let removed = "[mcp_servers.expo]\nurl = \"https://mcp.expo.dev/mcp?token=private\"\n\n[mcp_servers.expo.tools.search]\nenabled = false\n\n"
        XCTAssertEqual(try String(contentsOf: codex, encoding: .utf8), toml.replacingOccurrences(of: removed, with: ""))
        let stale = try XCTUnwrap(servers.first { $0.agent == .codex && $0.name == "playwright" })
        let edited = try String(contentsOf: codex, encoding: .utf8).replacingOccurrences(of: "@playwright/mcp", with: "@playwright/mcp@2")
        try writeFile(Data(edited.utf8), to: codex)
        XCTAssertThrowsError(try library.removeInstalled(stale))
        XCTAssertEqual(try String(contentsOf: codex, encoding: .utf8), edited)
        let playwright = try XCTUnwrap(library.installedServers().servers.first { $0.name == "playwright" })
        try library.removeInstalled(playwright)
        XCTAssertTrue(try String(contentsOf: codex, encoding: .utf8).hasSuffix("trust_level = \"trusted\"\n"))
    }

    func testLeavesUnusualTOMLToTheCLI() {
        XCTAssertNil(withoutTable("mcp_servers.expo = { url = \"u\" }\n", "expo"))
        XCTAssertNil(withoutTable("[mcp_servers]\nexpo = { url = \"u\" }\n", "expo"))
        XCTAssertEqual(withoutTable("[mcp_servers.\"expo\"]\nurl = \"u\"\n\n[mcp_servers.other]\nurl = \"v\"\n", "expo"),
                       "[mcp_servers.other]\nurl = \"v\"\n")
        XCTAssertEqual(redactArguments(["--api-key", "x", "--port", "3000", "--auth=y", "https://a.dev/m?k=1"]),
                       ["--api-key", "•••", "--port", "3000", "--auth=•••", "https://a.dev/m"])
    }

    func testLoginStatusFromAgentCLI() throws {
        let servers = library.installedServers().servers
        for agent in Agent.allCases {
            let path = base.appendingPathComponent(".local/bin/" + agent.id)
            let script = """
            #!/bin/sh
            case "$*" in
              "mcp list --json") printf '[{"name":"expo","auth_status":"not_logged_in"}]' ;;
              "mcp get expo")
                test "$(pwd -P)" = "$(cd '\(project.path)' && pwd -P)" || exit 3
                echo "Status: ⚠ Needs authentication" ;;
              *) exit 1 ;;
            esac
            """
            try writeFile(Data(script.utf8), to: path)
            try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: path.path)
            let statuses = AgentAuthentication(agent: agent, library: library).statuses(servers)
            let expo = try XCTUnwrap(servers.first { $0.agent == agent && $0.name == "expo" })
            XCTAssertEqual(statuses, [expo.id: .signedOut])
        }
        XCTAssertEqual(AgentAuthentication.codexLoginStatus(Data(#"[{"name":"docs","auth_status":"bearer_token"}]"#.utf8), name: "docs"), .token)
        XCTAssertEqual(AgentAuthentication.claudeLoginStatus(Data("Status: ✗ Failed to connect".utf8)), .unreachable)
        XCTAssertEqual(AgentAuthentication.codexLoginStatus(Data(#"[{"name":"a","auth_status":"o_auth"}]"#.utf8), name: "a"), .oauth)
    }

    func testRemovesOnAnotherDeviceThroughTheLibrary() throws {
        let remote = base.appendingPathComponent("library.git")
        let git = Process()
        git.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        git.arguments = ["init", "--bare", "-b", "main", remote.path]
        try git.run()
        git.waitUntilExit()
        XCTAssertEqual(git.terminationStatus, 0)
        _ = try library.items()
        XCTAssertEqual(try library.checkRemote(remote.path), .empty)
        XCTAssertFalse(fm.fileExists(atPath: library.root.appendingPathComponent(".git").path))
        XCTAssertNil(try library.syncDetails())
        XCTAssertThrowsError(try library.checkRemote("https://user:secret@example.org/repo.git"))
        let server = base.appendingPathComponent("vps")
        let vps = Library(home: server.appendingPathComponent(".sharingmd"), user: server)
        let app = server.appendingPathComponent("app").path
        let document: Object = ["projects": [app: ["mcpServers": ["expo": ["type": "http", "url": "https://mcp.expo.dev/mcp"]]]],
                                "mcpServers": ["docs": ["command": "docs-mcp"]]]
        try writeFile(encodeJSON(document), to: server.appendingPathComponent(".claude.json"))
        try vps.sync(remote.path)
        try library.sync(remote.path)
        let info = try XCTUnwrap(library.syncDetails())
        XCTAssertNotNil(info.lastSync)
        XCTAssertEqual(try library.checkRemote(remote.path), .main(info.revision))
        XCTAssertFalse(try library.syncIfNeeded())

        let other = try XCTUnwrap(library.devices().first)
        XCTAssertEqual(try library.devices().count, 1)
        XCTAssertEqual(other.servers.map(\.id), ["claude//docs", "claude/" + app + "/expo"])
        let expo = try XCTUnwrap(other.servers.last)
        try library.requestRemoval(expo, on: other)
        XCTAssertThrowsError(try library.requestRemoval(expo, on: other))
        XCTAssertEqual(try library.devices().first?.pending, [expo.id])
        XCTAssertTrue(try library.syncIfNeeded())
        XCTAssertTrue(try vps.syncIfNeeded())

        let applied = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: server.appendingPathComponent(".claude.json"))) as? Object)
        XCTAssertEqual((((applied["projects"] as? Object)?[app] as? Object)?["mcpServers"] as? Object)?.count, 0)
        XCTAssertNotNil((applied["mcpServers"] as? Object)?["docs"])
        XCTAssertTrue(try library.syncIfNeeded())
        let after = try XCTUnwrap(library.devices().first)
        XCTAssertEqual(after.servers.map(\.name), ["docs"])
        XCTAssertEqual(after.pending, [])
        XCTAssertEqual(after.results.map(\.removed), [true])
        XCTAssertFalse(try vps.syncIfNeeded())
        XCTAssertFalse(try library.syncIfNeeded())
    }
}
