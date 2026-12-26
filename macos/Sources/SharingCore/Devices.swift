import Foundation

// Devices share their agent MCP lists through the private library repository.
// Another device may only ask for a removal. The owner applies it on its next sync.
public struct RemovalResult: Identifiable, Sendable {
    public let id: String
    public let agent: String
    public let name: String
    public let project: String?
    public let removed: Bool
    public let reason: String?
}

public struct DeviceInventory: Identifiable, Sendable {
    public let id: String
    public let name: String
    public let updated: Date?
    public let servers: [InstalledServer]
    /// `InstalledServer.id` of servers with a removal request not yet applied.
    public let pending: Set<String>
    public let results: [RemovalResult]
}

let devicePaths = "devices/[a-f0-9]{32}/(inventory|requests/[a-f0-9]{32})[.]json"

private func randomID() -> String {
    (0..<16).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
}

private let isoDate: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
}()

private func date(_ text: Any?) -> Date? {
    guard let text = text as? String else { return nil }
    return isoDate.date(from: text) ?? ISO8601DateFormatter().date(from: text)
}

private func text(_ value: Any?, _ limit: Int) -> String? {
    guard let value = value as? String, value.count <= limit else { return nil }
    return value
}

extension Library {
    private var devicesFolder: URL { root.appendingPathComponent("devices") }
    private func inventoryFile(_ id: String) -> URL { devicesFolder.appendingPathComponent(id + "/inventory.json") }
    private func requestsFolder(_ id: String) -> URL { devicesFolder.appendingPathComponent(id + "/requests") }

    private func readObject(_ path: URL, limit: Int) -> Object? {
        guard let data = try? readFile(path), data.count <= limit else { return nil }
        return try? JSONSerialization.jsonObject(with: data) as? Object
    }

    /// This device's identity, shared with the CLI through the same SharingMD home. It is never synced.
    public func device() throws -> (id: String, name: String) {
        let file = home.appendingPathComponent("device.json")
        if let saved = readObject(file, limit: 4096), let id = saved["id"] as? String,
           matches(id, "^[a-f0-9]{32}$"), let name = saved["name"] as? String { return (id, name) }
        #if os(macOS)
        let host = Host.current().localizedName ?? ProcessInfo.processInfo.hostName
        #else
        let host = ProcessInfo.processInfo.hostName
        #endif
        let created = (randomID(), String((host.isEmpty ? "Dispositivo" : host).prefix(80)))
        try writeFile(encodeJSON(["id": created.0, "name": created.1], pretty: true) + Data([10]), to: file)
        return created
    }

    private func entry(_ server: InstalledServer) -> Object {
        ["agent": server.agent.id, "name": server.name, "project": server.project ?? NSNull(),
         "remote": server.remote, "summary": server.summary, "enabled": server.enabled,
         "managed": server.managed, "fingerprint": server.fingerprint]
    }

    private func server(_ value: Any) -> InstalledServer? {
        guard let value = value as? Object, let agent = Agent(rawValue: value["agent"] as? String ?? ""),
              let name = text(value["name"], 200), let summary = text(value["summary"], 8192),
              let fingerprint = value["fingerprint"] as? String, matches(fingerprint, "^[a-f0-9]{64}$") else { return nil }
        let project = text(value["project"], 4096)
        guard project != nil || value["project"] is NSNull || value["project"] == nil else { return nil }
        return InstalledServer(agent: agent, name: name, project: project, remote: value["remote"] as? Bool == true,
                               summary: summary, enabled: value["enabled"] as? Bool != false,
                               managed: value["managed"] as? Bool == true, fingerprint: fingerprint)
    }

    private func result(_ value: Any) -> Object? {
        guard let value = value as? Object, let request = value["request"] as? String,
              matches(request, "^[a-f0-9]{32}$"), let status = value["status"] as? String,
              ["removed", "failed"].contains(status) else { return nil }
        var result: Object = ["request": request, "agent": text(value["agent"], 20) ?? "", "name": text(value["name"], 200) ?? "",
                              "project": text(value["project"], 4096) ?? NSNull(), "status": status]
        if let reason = text(value["reason"], 1000) { result["reason"] = reason }
        if let at = text(value["at"], 40) { result["at"] = at }
        return result
    }

    // Rewrite only on a real change, so periodic syncs do not create empty commits. Callers hold the lock.
    @discardableResult
    func publishInventory(_ results: [Object] = []) throws -> Bool {
        let me = try device()
        let path = inventoryFile(me.id)
        let previous = readObject(path, limit: 1 << 20)
        #if os(macOS)
        let os = "darwin"
        #else
        let os = "linux"
        #endif
        let history = results + (previous?["results"] as? [Any] ?? [])
        let next: Object = [
            "version": 1, "name": me.name, "os": os,
            "servers": installedServers().servers.map(entry),
            "results": Array(history.compactMap(result).prefix(20)),
        ]
        if var old = previous {
            old.removeValue(forKey: "updated")
            // Compare parsed JSON on both sides. Swift values and NSNumber differ in type.
            let fresh = try JSONSerialization.jsonObject(with: encodeJSON(next)) as? Object ?? [:]
            if (old as NSDictionary).isEqual(to: fresh) { return false }
        }
        var stamped = next
        stamped["updated"] = isoDate.string(from: Date())
        try writeFile(encodeJSON(stamped, pretty: true) + Data([10]), to: path)
        return true
    }

    private func requestFiles(_ id: String) -> [(id: String, path: URL, data: Object?)] {
        let folder = requestsFolder(id)
        guard (try? fileType(folder)) == .typeDirectory,
              let names = try? fm.contentsOfDirectory(atPath: folder.path) else { return [] }
        return names.filter { $0.hasSuffix(".json") }.sorted().map { name in
            let path = folder.appendingPathComponent(name)
            return (String(name.dropLast(5)), path, readObject(path, limit: 8192))
        }
    }

    // Apply removals other devices asked for. Each request is consumed exactly once. Callers hold the lock.
    @discardableResult
    func processRequests() throws -> [Object] {
        let me = try device()
        var results: [Object] = []
        for request in requestFiles(me.id) {
            let data = request.data
            var entry: Object = ["request": request.id, "agent": data?["agent"] as? String ?? "",
                                 "name": data?["name"] as? String ?? "", "project": data?["project"] ?? NSNull(),
                                 "at": isoDate.string(from: Date())]
            do {
                guard matches(request.id, "^[a-f0-9]{32}$"), let data,
                      let agent = Agent(rawValue: data["agent"] as? String ?? ""),
                      let name = text(data["name"], 200),
                      let fingerprint = data["fingerprint"] as? String, matches(fingerprint, "^[a-f0-9]{64}$")
                else { throw Failure(tr("Pedido inválido.", "Invalid request.")) }
                let project = text(data["project"], 4096)
                guard let target = try entries(agent).first(where: { $0.name == name && $0.project == project }) else {
                    throw Failure(tr("MCP não encontrado em \(agent.title).", "MCP not found in \(agent.title)."))
                }
                guard target.fingerprint == fingerprint else {
                    throw Failure(tr("A configuração mudou. Atualize a lista antes de remover.", "The configuration changed. Refresh the list before removing this server."))
                }
                _ = try removeEntry(target)
                entry["status"] = "removed"
            } catch {
                entry["status"] = "failed"
                entry["reason"] = error.localizedDescription
            }
            results.append(entry)
            try? fm.removeItem(at: request.path)
        }
        if !results.isEmpty { try publishInventory(results) }
        return results
    }

    /// The other devices that published their list through the library.
    public func devices() throws -> [DeviceInventory] {
        try locked {
            let ownID = readObject(home.appendingPathComponent("device.json"), limit: 4096)?["id"] as? String
            guard let ids = try? fm.contentsOfDirectory(atPath: devicesFolder.path) else { return [] }
            var list: [DeviceInventory] = []
            for id in ids.sorted() where id != ownID && matches(id, "^[a-f0-9]{32}$") {
                guard let data = readObject(inventoryFile(id), limit: 1 << 20),
                      let entries = data["servers"] as? [Any] else { continue }
                let servers = entries.prefix(1000).compactMap(server)
                var pending = Set<String>()
                for request in requestFiles(id) {
                    guard let data = request.data, let agent = data["agent"] as? String, let name = data["name"] as? String
                    else { continue }
                    pending.insert(agent + "/" + (data["project"] as? String ?? "") + "/" + name)
                }
                let results = (data["results"] as? [Any] ?? []).compactMap(result).compactMap { value -> RemovalResult? in
                    guard let request = value["request"] as? String else { return nil }
                    return RemovalResult(id: request, agent: value["agent"] as? String ?? "", name: value["name"] as? String ?? "",
                                         project: value["project"] as? String, removed: value["status"] as? String == "removed",
                                         reason: value["reason"] as? String)
                }
                list.append(DeviceInventory(id: id, name: text(data["name"], 80) ?? "Dispositivo", updated: date(data["updated"]),
                                            servers: servers, pending: pending, results: results))
            }
            return list.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        }
    }

    /// Asks another device to remove one of its servers on its next sync.
    public func requestRemoval(_ server: InstalledServer, on target: DeviceInventory) throws {
        try locked {
            guard try target.id != device().id, matches(target.id, "^[a-f0-9]{32}$") else {
                throw Failure(tr("Escolha outro dispositivo.", "Choose a different device."))
            }
            guard let data = readObject(inventoryFile(target.id), limit: 1 << 20),
                  let current = (data["servers"] as? [Any] ?? []).compactMap(self.server).first(where: { $0.id == server.id }),
                  current.fingerprint == server.fingerprint else {
                throw Failure(tr("A lista de \(target.name) mudou. Atualize e tente de novo.", "The list on \(target.name) changed. Refresh and try again."))
            }
            guard !current.managed else {
                throw Failure(tr("O SharingMD gerencia este MCP em \(target.name). Ajuste o acesso naquele dispositivo.", "SharingMD manages this MCP on \(target.name). Edit access on that device."))
            }
            let pending = requestFiles(target.id).contains { request in
                guard let data = request.data else { return false }
                return data["agent"] as? String == server.agent.id && data["name"] as? String == server.name
                    && data["project"] as? String == server.project
            }
            guard !pending else { throw Failure(tr("Já existe um pedido de remoção para \(server.name).", "A removal request for \(server.name) is already pending.")) }
            let request: Object = ["agent": server.agent.id, "name": server.name, "project": server.project ?? NSNull(),
                                   "fingerprint": server.fingerprint, "from": try device().name,
                                   "created": isoDate.string(from: Date())]
            try writeFile(encodeJSON(request, pretty: true) + Data([10]),
                          to: requestsFolder(target.id).appendingPathComponent(randomID() + ".json"))
        }
    }
}
