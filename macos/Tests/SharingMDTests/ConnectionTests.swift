import Foundation
import SharingCore
import XCTest
@testable import SharingMD

final class ConnectionTests: XCTestCase {
    @MainActor
    func testOneProbeAcrossViewsAndFreshCheckAfterSignInChange() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let library = Library(home: folder, user: folder)
        defer { try? FileManager.default.removeItem(at: folder) }
        let server = try library.save(.mcps, name: "test", body: ServerDefinition(input: "https://mcp.example.org/mcp").json)
        let gateway = folder.appendingPathComponent("sharingmd")
        let script = #"""
        #!/bin/sh
        test "$1 $2" = "oauth verify" || exit 1
        echo check >> checks
        sleep 0.15
        echo '{"id":"test","saved":"paired","status":"verified","tools":"8","codex":"7"}'
        """#
        try Data(script.utf8).write(to: gateway)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: gateway.path)
        var draft = try library.access(.codex)
        draft.settings.gateway = true
        let plan = try library.plan(.codex, helper: gateway, draft: draft, gatewayCLI: gateway.path)
        guard plan.paths.allSatisfy({ $0.hasPrefix(folder.path + "/") }) else { throw XCTSkip("Needs an isolated Codex directory") }
        try library.apply(plan)
        func route() throws -> GatewayAuthentication {
            try XCTUnwrap(library.loginRoutes([server], paths: [.codex: gateway.path]).clients[server.name])
        }
        func calls() throws -> Int {
            try String(contentsOf: folder.appendingPathComponent("checks"), encoding: .utf8).split(separator: "\n").count
        }
        let checks = ConnectionChecks()
        let client = try route()
        async let a = checks.check(server, client: client)
        async let b = checks.check(server, client: client)
        let pair = await (a, b)
        XCTAssertTrue(pair.0.verified && pair.1.verified)
        XCTAssertEqual(pair.0.report?.toolCount, 8)
        XCTAssertEqual(pair.0.report?.allowed[.codex], 7)
        XCTAssertEqual(pair.0.report?.local, .paired)
        await checks.check(server, client: client)
        XCTAssertEqual(try calls(), 1)
        await checks.check(server, client: client, force: true)
        XCTAssertEqual(try calls(), 2)
        let login = folder.appendingPathComponent("oauth/test.json")
        try FileManager.default.createDirectory(at: login.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("{}".utf8).write(to: login)
        let changed = try route()
        XCTAssertNil(checks.previous(server, client: changed))
        await checks.check(server, client: changed)
        XCTAssertEqual(try calls(), 3)
        var updated = try library.access(.codex)
        updated.settings.denied["test"] = ["create"]
        try library.apply(library.plan(.codex, helper: gateway, draft: updated, gatewayCLI: gateway.path))
        XCTAssertNil(checks.previous(server, client: try route()))
        try Data((script + "\n# changed").utf8).write(to: gateway)
        XCTAssertTrue(try library.loginRoutes([server], paths: [.codex: gateway.path]).configured.isEmpty)
        let invalid = await checks.check(server, client: try route(), force: true)
        XCTAssertNotNil(invalid.issue)
        XCTAssertFalse(invalid.verified)
        XCTAssertEqual(try calls(), 3)
    }

    @MainActor
    func testManualProbesAreNeverRunOnOverviewRefresh() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let library = Library(home: folder, user: folder)
        defer { try? FileManager.default.removeItem(at: folder) }
        let server = try library.save(.mcps, name: "local", body: ServerDefinition(input: "npx local-example").json)
        let gateway = folder.appendingPathComponent("sharingmd")
        let script = """
        #!/bin/sh
        echo check >> checks
        test "$1 $2 $3 $4" = "probe codex local \(server.version)" || exit 2
        echo '{"id":"local","status":"verified","tools":"5"}'
        """
        try Data(script.utf8).write(to: gateway)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: gateway.path)
        var draft = try library.access(.codex)
        draft.settings.gateway = true
        let plan = try library.plan(.codex, helper: gateway, draft: draft, gatewayCLI: gateway.path)
        guard plan.paths.allSatisfy({ $0.hasPrefix(folder.path + "/") }) else { throw XCTSkip("Needs an isolated Codex directory") }
        try library.apply(plan)
        let routes = try library.loginRoutes([server], paths: [.codex: gateway.path])
        XCTAssertTrue(server.startsProcess)
        let client = try XCTUnwrap(routes.manual["local"])
        XCTAssertNil(routes.clients["local"])
        let checks = ConnectionChecks()
        await checks.checkGateways([server], routes: routes)
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.appendingPathComponent("checks").path))
        let result = await checks.check(server, client: client, force: true, probe: true)
        XCTAssertEqual(result.report?.toolCount, 5)
        XCTAssertTrue(result.verified)
    }

    func testCatalogHasKnownArtworkAndValidServerDefinitions() async throws {
        XCTAssertEqual(Listing.skills.count, 12)
        XCTAssertEqual(Listing.servers.count, 13)
        for entry in Listing.skills + Listing.servers { XCTAssertNotNil(entry.brand, entry.id) }
        let local = try await Listing.resolve(Listing.servers)
        XCTAssertEqual(local.choices.map(\.name), Listing.servers.map(\.id))
        XCTAssertTrue(local.sources.isEmpty)
        XCTAssertEqual(Provider.skill("nextjs-dashboard"), .nextjs)
        XCTAssertEqual(Provider.skill("vercel-react-best-practices"), .react)
        XCTAssertNil(Provider.server("https://user@mcp.figma.com/mcp"))
        XCTAssertNil(Provider.server("https://mcp.figma.com:8080"))
    }

    func testLiveCatalogGroupingAndSkillFolders() async throws {
        guard ProcessInfo.processInfo.environment["SHARINGMD_LIVE"] == "1" else { throw XCTSkip("GitHub offline") }
        let batch = try await Listing.resolve(Listing.skills)
        XCTAssertEqual(batch.sources.count, 3)
        XCTAssertEqual(batch.choices.map(\.name), Listing.skills.map(\.id))
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let library = Library(home: folder, user: folder)
        try withExtendedLifetime(batch.sources) { try library.install(batch.choices) }
        XCTAssertEqual(try library.items().count, batch.choices.count)
    }
}
