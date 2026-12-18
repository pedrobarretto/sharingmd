import Foundation

extension Item {
    // HTTP servers without a token use OAuth through the gateway. Agents that
    // connect directly keep their own login, as with /mcp in Claude Code.
    public var oauthEndpoint: String? {
        guard kind == .mcps, let config = try? serverConfig(body), config["tokenEnv"] == nil else { return nil }
        return config["url"] as? String
    }
}
