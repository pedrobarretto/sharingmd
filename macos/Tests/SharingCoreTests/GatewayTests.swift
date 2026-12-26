import Foundation
import XCTest
@testable import SharingCore

final class GatewayTests: XCTestCase {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    var library: Library { Library(home: base.appendingPathComponent(".sharingmd"), user: base) }
    var cli: URL { base.appendingPathComponent("bin/sharingmd") }
    let helper = URL(fileURLWithPath: "/usr/bin/true")
    let skill = "---\nname: build\ndescription: Compile\n---\n\nRun the tests."

    override func setUpWithError() throws {
        try directory(cli.deletingLastPathComponent())
        try fm.createSymbolicLink(at: cli, withDestinationURL: helper)
    }

    override func tearDownWithError() throws { try fm.removeItem(at: base) }

    private func manifest(_ agent: Agent) throws -> Object {
        let path = library.home.appendingPathComponent(agent.id + ".json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: path)) as? Object)
    }

    func testReviewAndSwitchModes() throws {
        let build = try library.save(.skills, name: "build", body: skill)
        try library.save(.mcps, name: "docs", body: #"{"type":"http","url":"https://example.org","tokenEnv":"DOCS"}"#)
        try library.save(.mcps, name: "local", body: #"{"type":"stdio","command":"tool","args":["start"],"env":["KEY"]}"#)
        for agent in Agent.allCases {
            let other: Agent = agent == .claude ? .codex : .claude
            let unchanged = try library.access(other).settings
            let config = base.appendingPathComponent(agent == .claude ? ".claude.json" : ".codex/config.toml")
            let target = base.appendingPathComponent(agent == .claude ? ".claude/skills/build" : ".agents/skills/build")
            try library.apply(library.plan(agent, helper: helper))
            let original = try readFile(config)
            let previous = try readFile(library.accessFile)
            XCTAssertTrue(fm.fileExists(atPath: target.path))
            var draft = try library.access(agent)
            draft.settings.gateway = true
            draft.settings.disabledServers = ["docs"]
            draft.settings.denied = ["local": ["delete"]]
            draft.settings.cacheSeconds = 60
            let plan = try library.plan(agent, helper: helper, draft: draft, gatewayCLI: cli.path)
            XCTAssertEqual(plan.previousGateway, false)
            XCTAssertEqual(try readFile(library.accessFile), previous)
            XCTAssertEqual(try readFile(config), original)
            XCTAssertEqual(plan.servers.map(\.name), ["local"])
            XCTAssertEqual(plan.fileChanges.first { $0.path == target.path }?.action, .remove)
            XCTAssertEqual(plan.fileChanges.first { $0.path == config.path }?.action, .update)
            XCTAssertEqual(plan.skills, ["build"])
            try library.apply(plan)
            XCTAssertFalse(fm.fileExists(atPath: target.path))
            XCTAssertEqual(try library.access(agent).settings, draft.settings)
            XCTAssertEqual(try library.access(other).settings, unchanged)
            let state = try manifest(agent)
            XCTAssertEqual(state["managed"] as? [String], ["sharingmd"])
            XCTAssertEqual(state["skills"] as? [String: String], [:])
            XCTAssertEqual(state["gatewaySkills"] as? [String: String], ["build": build.version])
            let approved = try XCTUnwrap(state["gatewayServers"] as? [String: Object])
            XCTAssertEqual(Array(approved.keys), ["local"])
            let item = try XCTUnwrap(library.items([.mcps]).first { $0.name == "local" })
            XCTAssertEqual(approved["local"] as? NSDictionary, try serverConfig(item.body) as NSDictionary)
            let text = try String(contentsOf: config, encoding: .utf8)
            XCTAssertTrue(text.contains(cli.path))
            XCTAssertTrue(text.contains("gateway"))
            XCTAssertFalse(text.contains("DOCS"))
            XCTAssertEqual(text.contains("KEY"), agent == .codex)
            XCTAssertEqual(text.contains("env_vars"), agent == .codex)
            if agent == .claude {
                let servers = try XCTUnwrap(state["servers"] as? [String: Object])
                XCTAssertEqual(servers["sharingmd"]?["args"] as? [String], ["gateway", agent.id, "--home", library.home.path])
            }
            XCTAssertThrowsError(try library.plan(agent, helper: helper))
            XCTAssertTrue(try library.plan(agent, helper: helper, gatewayCLI: cli.path).paths.isEmpty)
            draft = try library.access(agent)
            draft.settings.gateway = false
            let direct = try library.plan(agent, helper: helper, draft: draft)
            XCTAssertEqual(direct.previousGateway, true)
            XCTAssertEqual(direct.fileChanges.first { $0.path == target.path }?.action, .create)
            try library.apply(direct)
            XCTAssertTrue(try library.loginRoutes([], paths: [:]).configured.contains(agent))
            XCTAssertNil(try manifest(agent)["gatewayServers"])
            XCTAssertNil(try manifest(agent)["gatewaySkills"])
            XCTAssertEqual(try readFile(target.appendingPathComponent("SKILL.md")), Data(skill.utf8))
            let directText = try String(contentsOf: config, encoding: .utf8)
            XCTAssertTrue(directText.contains("KEY"))
            XCTAssertFalse(directText.contains("DOCS") || directText.contains("gateway"))
            try library.apply(library.plan(agent, helper: helper, disconnect: true))
        }
    }

    func testNativeEquivalentsAndAdoptedSkillsStayLocal() throws {
        try library.save(.skills, name: "build", body: skill)
        try library.save(.mcps, name: "outside", body: #"{"type":"stdio","command":"tool","env":["KEY"]}"#)
        for agent in Agent.allCases {
            let config = base.appendingPathComponent(agent == .claude ? ".claude.json" : ".codex/config.toml")
            let text = agent == .claude
                ? #"{"mcpServers":{"outside":{"command":"tool","env":{"KEY":"private"}}}}"#
                : "[mcp_servers.outside]\ncommand = \"tool\"\nenv = { KEY = \"private\" }\n"
            try writeFile(Data(text.utf8), to: config)
            let file = base.appendingPathComponent(agent == .claude ? ".claude/skills/build/SKILL.md" : ".agents/skills/build/SKILL.md")
            try writeFile(Data(skill.utf8), to: file)
            try library.apply(library.plan(agent, helper: helper))
            var draft = try library.access(agent)
            draft.settings.gateway = true
            draft.settings.disabledSkills = ["build"]
            let plan = try library.plan(agent, helper: helper, draft: draft, gatewayCLI: cli.path)
            XCTAssertTrue(plan.servers.isEmpty)
            XCTAssertTrue(plan.preserved.contains("outside"))
            try library.apply(plan)
            XCTAssertEqual((try manifest(agent)["gatewayServers"] as? Object)?.count, 0)
            XCTAssertFalse(try encodeJSON(manifest(agent)).contains(Data("private".utf8)))
            try library.apply(library.plan(agent, helper: helper, disconnect: true))
            XCTAssertEqual(try readFile(file), Data(skill.utf8))
            XCTAssertTrue(try String(contentsOf: config, encoding: .utf8).contains("private"))
        }
    }

    func testStalePolicyLibraryAndUntrustedCLI() throws {
        let server = try library.save(.mcps, name: "example", body: #"{"type":"stdio","command":"first"}"#)
        var draft = try library.access(.claude)
        draft.settings.gateway = true
        let synced = library.root.appendingPathComponent("sharingmd")
        try fm.copyItem(at: helper, to: synced)
        let alias = base.appendingPathComponent("alias/sharingmd")
        try directory(alias.deletingLastPathComponent())
        try fm.createSymbolicLink(at: alias, withDestinationURL: synced)
        for path in ["sharingmd", synced.path, alias.path, helper.path] {
            XCTAssertThrowsError(try library.plan(.claude, helper: helper, draft: draft, gatewayCLI: path))
        }
        try fm.removeItem(at: synced)
        let plan = try library.plan(.claude, helper: helper, draft: draft, gatewayCLI: cli.path)
        try library.save(.mcps, name: "example", body: #"{"type":"stdio","command":"second"}"#, version: server.version)
        XCTAssertThrowsError(try library.apply(plan))
        let pending = try library.plan(.claude, helper: helper, draft: draft, gatewayCLI: cli.path)
        try writeFile(try JSONEncoder().encode(["claude": draft.settings]), to: library.accessFile)
        XCTAssertThrowsError(try library.apply(pending))
        XCTAssertThrowsError(try library.plan(.claude, helper: helper, draft: draft, gatewayCLI: cli.path))
        XCTAssertFalse(library.connected(.claude))
        try writeFile(Data(#"{"claude":{}}"#.utf8), to: library.accessFile)
        XCTAssertThrowsError(try library.plan(.claude, helper: helper))
    }

    func testGatewayNeverFallsBackAfterPolicyOrExecutableChanges() throws {
        var draft = try library.access(.codex)
        draft.settings.gateway = true
        let plan = try library.plan(.codex, helper: helper, draft: draft, gatewayCLI: cli.path)
        try fm.removeItem(at: cli)
        try writeFile(Data("changed".utf8), to: cli)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: cli.path)
        XCTAssertThrowsError(try library.apply(plan))
        XCTAssertNil(try readFile(library.accessFile))
        try fm.removeItem(at: cli)
        try fm.createSymbolicLink(at: cli, withDestinationURL: helper)
        try library.apply(plan)
        try fm.removeItem(at: library.accessFile)
        XCTAssertThrowsError(try library.plan(.codex, helper: helper))
        let disconnect = try library.plan(.codex, helper: helper, disconnect: true)
        try library.apply(disconnect)
        XCTAssertFalse(library.connected(.codex))
    }

    func testRollbackRestoresPolicyAndAgentFiles() throws {
        try library.save(.skills, name: "build", body: skill)
        var draft = try library.access(.claude)
        draft.settings.gateway = false
        let plan = try library.plan(.claude, helper: helper, draft: draft)
        let path = base.appendingPathComponent(".claude/skills/build/SKILL.md")
        try writeFile(Data("personal".utf8), to: path)
        XCTAssertThrowsError(try library.apply(plan))
        XCTAssertNil(try readFile(library.accessFile))
        XCTAssertNil(try readFile(base.appendingPathComponent(".claude.json")))
        XCTAssertNil(try readFile(base.appendingPathComponent(".claude/CLAUDE.md")))
        XCTAssertEqual(try readFile(path), Data("personal".utf8))
        XCTAssertFalse(library.connected(.claude))
    }

    func testActivityUTCAndPerAgentFiltering() throws {
        let now = Date(timeIntervalSince1970: 86401)
        let log = library.home.appendingPathComponent("activity/1970-01-01.jsonl")
        let row = #"{"at":86399000,"agent":"claude","server":"docs","tool":"fetch","durationMs":10,"ok":true,"cached":true}"#
        let other = row.replacingOccurrences(of: "claude", with: "codex")
        try writeFile(Data((row + "\n" + other + "\n{").utf8), to: log)
        let calls = try library.recentCalls(.claude, now: now)
        XCTAssertEqual(calls.count, 1)
        XCTAssertEqual(calls.first?.cached, true)
        XCTAssertEqual(calls.first?.durationMs, 10)
        XCTAssertTrue(try library.recentCalls(.claude, now: now.addingTimeInterval(86400 * 7)).isEmpty)
    }

    func testGatewayShowsLiveDuplicatesAndDetectsRemovedLauncher() throws {
        let item = try library.save(.mcps, name: "docs", body: #"{"type":"http","url":"https://example.org/mcp"}"#)
        let config = base.appendingPathComponent(".codex/config.toml")
        let direct = "[mcp_servers.docs]\nurl = \"https://example.org/mcp\"\n"
        try writeFile(Data(direct.utf8), to: config)
        let draft = try library.access(.codex, suggestGateway: true)
        let plan = try library.plan(.codex, helper: helper, draft: draft, gatewayCLI: cli.path)
        XCTAssertEqual(plan.preserved, ["docs"])
        XCTAssertEqual(plan.servers.count, 1)
        try library.apply(plan)
        func routes() throws -> LoginRoutes { try library.loginRoutes([item], paths: [.codex: cli.path]) }
        XCTAssertEqual(try routes().shared["docs"], [.codex])
        XCTAssertEqual(try routes().configured, [.codex])
        XCTAssertEqual(try routes().direct[.codex]?.first?.name, "docs")
        let text = try String(contentsOf: config, encoding: .utf8)
        try writeFile(Data(text.replacingOccurrences(of: direct, with: "").utf8), to: config)
        XCTAssertTrue(try routes().direct.isEmpty)
        let changed = text.replacingOccurrences(of: cli.path, with: "/usr/bin/true")
        try writeFile(Data(changed.utf8), to: config)
        XCTAssertTrue(try routes().configured.isEmpty)
        XCTAssertTrue(try routes().clients.isEmpty)
        try writeFile(Data(direct.utf8), to: config)
        XCTAssertTrue(try routes().shared.isEmpty)
    }

    func testSharedLoginRoutesAndCLI() throws {
        let item = try library.save(.mcps, name: "docs", body: #"{"type":"http","url":"https://example.org/mcp"}"#)
        let script = #"""
        #!/bin/sh
        test "$1" = oauth && test "$3" = docs || exit 1
        case "$2" in
          status)
            test "$4" = --home && test "$5" -ef "$PWD/.sharingmd" || exit 2
            echo '{"id":"docs","status":"disconnected"}' ;;
          verify)
            test "$4" = https://example.org/mcp || exit 3
            echo '{"id":"docs","status":"verified"}' ;;
          login-app)
            test "$4" = https://example.org/mcp || exit 3
            echo '{"authorize":"https://example.org/authorize"}'
            echo '{"id":"docs","status":"connected"}' ;;
        esac
        """#
        try fm.removeItem(at: cli)
        try writeFile(Data(script.utf8), to: cli)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: cli.path)
        let paths: [Agent: String] = [.claude: cli.path, .codex: cli.path]
        var direct = try library.access(.claude, suggestGateway: true)
        XCTAssertTrue(direct.settings.gateway)
        direct.settings.gateway = false
        try library.apply(library.plan(.claude, helper: helper, draft: direct))
        XCTAssertFalse(try library.access(.claude, suggestGateway: true).settings.gateway)
        let codex = try library.access(.codex, suggestGateway: true)
        try library.apply(library.plan(.codex, helper: helper, draft: codex, gatewayCLI: cli.path))
        let mixed = try library.loginRoutes([item], paths: paths)
        XCTAssertEqual(mixed.shared["docs"], [.codex])
        XCTAssertEqual(mixed.direct[.claude]?.first?.name, "docs")
        var migration = try library.access(.claude)
        migration.settings.gateway = true
        try library.apply(library.plan(.claude, helper: helper, draft: migration, gatewayCLI: cli.path))
        let shared = try library.loginRoutes([item], paths: paths)
        XCTAssertEqual(shared.shared["docs"], Agent.allCases)
        XCTAssertTrue(shared.direct.isEmpty)
        let client = try XCTUnwrap(shared.clients["docs"])
        XCTAssertEqual(try client.status(item), .disconnected)
        XCTAssertEqual(try client.verify(item), .verified)
        XCTAssertEqual(try client.login(item) { $0.absoluteString == "https://example.org/authorize" }, .connected)
        XCTAssertThrowsError(try client.login(item) { _ in false })
        let changed = try library.save(.mcps, name: "docs", body: #"{"type":"http","url":"https://other.example/mcp"}"#,
                                       version: item.version)
        XCTAssertTrue(try library.loginRoutes([changed], paths: paths).shared.isEmpty)
        try writeFile(Data((script + "\n# changed").utf8), to: cli)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: cli.path)
        XCTAssertThrowsError(try client.status(item))
    }
}
