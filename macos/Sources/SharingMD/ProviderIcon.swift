import AppKit
import SwiftUI
import SharingCore

enum Provider: String, CaseIterable {
    case claude, codex, cloudflare, wisprflow, vercel, figma, linear, notion, openai, mcp

    // Only identify known HTTPS endpoints. A user-supplied server name is not a brand.
    static func server(_ endpoint: String) -> Provider? {
        guard let url = URL(string: endpoint), url.scheme?.lowercased() == "https",
              url.user == nil, url.password == nil, url.port == nil || url.port == 443 else { return nil }
        switch url.host?.lowercased() {
        case "mcp.cloudflare.com", "bindings.mcp.cloudflare.com": return .cloudflare
        case "api.wisprflow.ai", "mcp.wisprflow.ai": return .wisprflow
        case "mcp.vercel.com": return .vercel
        case "mcp.figma.com": return .figma
        case "mcp.linear.app": return .linear
        case "mcp.notion.com": return .notion
        case "developers.openai.com": return .openai
        case "modelcontextprotocol.io": return .mcp
        default: return nil
        }
    }

    @MainActor static let images: [Provider: NSImage] = {
        // build.sh installs resources in the signed app. SwiftPM uses a sibling bundle.
        #if SHARINGMD_APP
        let bundle = Bundle.main
        #else
        let bundle = Bundle.module
        #endif
        return Dictionary(uniqueKeysWithValues: allCases.compactMap { provider in
            guard let url = bundle.url(forResource: provider.rawValue, withExtension: "png", subdirectory: "ProviderIcons"),
                  let image = NSImage(contentsOf: url) else { return nil }
            return (provider, image)
        })
    }()
}

struct ProviderIcon: View {
    private let provider: Provider?
    private let size: CGFloat

    init(agent: Agent, size: CGFloat = 40) {
        provider = agent == .claude ? .claude : .codex
        self.size = size
    }

    init(endpoint: String, size: CGFloat = 40) {
        provider = .server(endpoint)
        self.size = size
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
        Group {
            if let provider, let image = Provider.images[provider] {
                Image(nsImage: image).resizable().interpolation(.high).scaledToFit()
                    .padding(provider == .codex ? 0 : size * 0.16)
                    .background(.white, in: shape)
            } else {
                Image(systemName: "powerplug").font(.system(size: size * 0.5))
                    .foregroundStyle(Color.muted).frame(width: size, height: size)
                    .background(Color.paper, in: shape)
            }
        }
        .frame(width: size, height: size)
        .overlay(shape.strokeBorder(Color.hairline, lineWidth: 0.5))
        .accessibilityHidden(true)
    }
}
