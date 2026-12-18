import Foundation

public struct GatewayCall: Decodable, Sendable {
    public let at: Double
    public let agent: String
    public let server: String
    public let tool: String
    public let durationMs: Double
    public let ok: Bool
    public let cached: Bool
    public var date: Date { Date(timeIntervalSince1970: at / 1000) }
}

extension Library {
    // The gateway appends independently. Skip partial lines and bound reads on busy machines.
    public func recentCalls(_ agent: Agent, now: Date = Date()) throws -> [GatewayCall] {
        let folder = home.appendingPathComponent("activity")
        guard let type = try fileType(folder) else { return [] }
        guard type == .typeDirectory else { throw Failure(tr("Pasta de atividade inválida.", "Invalid activity folder.")) }
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(secondsFromGMT: 0)
        format.dateFormat = "yyyy-MM-dd"
        let decoder = JSONDecoder()
        var calls: [GatewayCall] = []
        for day in 0..<7 {
            let stem = format.string(from: now.addingTimeInterval(-86400 * Double(day)))
            let file = folder.appendingPathComponent(stem + ".jsonl")
            guard try fileType(file) == .typeRegular else { continue }
            let handle = try FileHandle(forReadingFrom: file)
            defer { try? handle.close() }
            let size = try handle.seekToEnd()
            let limit = 8 * 1024 * 1024 + 1024
            try handle.seek(toOffset: size - min(size, UInt64(limit)))
            let bytes = try handle.read(upToCount: limit) ?? Data()
            for line in bytes.split(separator: 10).reversed() {
                guard let call = try? decoder.decode(GatewayCall.self, from: line),
                      call.agent == agent.id, call.durationMs >= 0, call.at.rounded() == call.at,
                      call.date <= now, now.timeIntervalSince(call.date) < 7 * 86400,
                      AgentAccess.validTool(call.tool), (try? validateName(call.server, kind: .memories)) != nil,
                      format.string(from: call.date) == stem else { continue }
                calls.append(call)
                if calls.count >= 100 { break }
            }
            if calls.count >= 100 { break }
        }
        return Array(calls.sorted { $0.at > $1.at }.prefix(100))
    }
}
