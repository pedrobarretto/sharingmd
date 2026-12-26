import AppKit
import SharingCore
import SwiftUI

enum Provider: String, CaseIterable, Decodable {
    case adobe, android, angular, anthropic, asana, astro, atlassian, auth0, aws, azure, bun, chrome, claude
    case clerk, clickup, cloudflare, codex, csharp, cursor, cypress, datadog, deno, discord, django, docker
    case dotnet, drizzle, electron, elixir, eslint, exa, expo, fastapi, figma, firebase, firecrawl, flask
    case flutter, framer, gemini, github, githubcopilot, gitlab, gmail, google, googleads, googleanalytics
    case googlecalendar, googlecloud, googledrive, googlesearchconsole, googletagmanager, grafana, graphql, hono
    case html5, hubspot, huggingface, ios, java, javascript, jest, jira, kotlin, kubernetes, langchain, laravel
    case linear, linkedin, mcp, meta, microsoft, miro, mistral, mongodb, mysql, n8n, neon, nestjs, netlify
    case nextjs, nodejs, notion, npm, nuxt, obsidian, ollama, openai, openclaw, openrouter, perplexity, php
    case playwright, pnpm, postgresql, postman, prisma, python, railway, react, reactquery, redis, remix, resend
    case rubyonrails, rust, salesforce, sentry, shadcnui, shopify, slack, sqlite, storybook, stripe, supabase
    case svelte, swift, tailwindcss, tanstack, tauri, tavily, teams, terraform, trello, trpc, turso, twilio
    case typescript, upstash, vercel, vite, vitest, vue, whatsapp, wisprflow, wordpress, xcode, youtube, zoom

    private struct Registry: Decodable {
        let hosts: [String: Provider]
        let skills: [String: Provider]
        let packages: [String: Provider]
    }

    // The CLI dashboard and the app ship the same local artwork. Browsing never contacts a logo service.
    static var directory: URL {
        #if SHARINGMD_APP
        Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/ProviderIcons")
        #else
        URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../assets/providers").standardizedFileURL
        #endif
    }
    private static let registry: Registry? = {
        guard let data = try? Data(contentsOf: directory.appendingPathComponent("registry.json")) else { return nil }
        return try? JSONDecoder().decode(Registry.self, from: data)
    }()

    // A user-supplied server name must never confer a provider's identity.
    static func server(_ endpoint: String) -> Provider? {
        guard let url = URLComponents(string: endpoint), url.scheme?.lowercased() == "https",
              let host = url.host?.lowercased(), url.user == nil, url.password == nil,
              url.port == nil || url.port == 443 else { return nil }
        return registry?.hosts[host]
    }

    static func skill(_ name: String) -> Provider? {
        let key = name.lowercased()
        if let exact = registry?.skills[key] { return exact }
        for word in key.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init) {
            if let brand = registry?.skills[word] ?? Self(rawValue: word) { return brand }
        }
        return nil
    }

    static func localServer(_ command: String) -> Provider? {
        let words = command.split(separator: " ")
        guard ["npx", "bunx"].contains(words.first ?? "") else { return nil }
        guard let package = words.dropFirst().first(where: { $0 != "-y" && $0 != "--yes" }) else { return nil }
        if let exact = registry?.packages[String(package)] { return exact }
        guard let version = package.lastIndex(of: "@"), version != package.startIndex,
              package[package.index(after: version)...].range(of: #"^[a-zA-Z0-9._~-]+$"#, options: .regularExpression) != nil
        else { return nil }
        return registry?.packages[String(package[..<version])]
    }

    static func server(_ item: Item) -> Provider? {
        guard item.kind == .mcps else { return nil }
        if item.summary == "npx" || item.summary == "bunx" {
            struct Launcher: Decodable { let args: [String] }
            guard let launcher = try? JSONDecoder().decode(Launcher.self, from: Data(item.body.utf8)) else { return nil }
            return localServer(([item.summary] + launcher.args).joined(separator: " "))
        }
        return server(item.summary)
    }

    // Session history also includes services no longer in the library.
    static func usageServer(_ name: String, items: [Item]) -> Provider? {
        guard !name.isEmpty else { return nil }
        if let item = items.first(where: { $0.kind == .mcps && $0.name == name }) { return server(item) }
        return Self(rawValue: name)
    }

    @MainActor private static let images = NSCache<NSString, NSImage>()

    @MainActor static func image(_ provider: Provider) -> NSImage? {
        let key = provider.rawValue as NSString
        if let image = images.object(forKey: key) { return image }
        guard let image = NSImage(contentsOf: directory.appendingPathComponent(provider.rawValue + ".png")) else { return nil }
        images.setObject(image, forKey: key)
        return image
    }
}

struct ProviderIcon: View {
    let provider: Provider?
    let size: CGFloat
    private var initials = ""
    private var symbol = "powerplug"

    init(_ provider: Provider?, size: CGFloat = 40, fallback: String = "", symbol: String = "powerplug") {
        self.provider = provider
        self.size = size
        self.symbol = symbol
        initials = fallback.split(whereSeparator: { !$0.isLetter && !$0.isNumber })
            .prefix(size > 26 ? 2 : 1).compactMap(\.first).map { String($0).uppercased() }.joined()
    }

    init(agent: Agent, size: CGFloat = 40) {
        self.init(agent == .claude ? .claude : .codex, size: size)
    }

    init(endpoint: String, size: CGFloat = 40, name: String = "") {
        self.init(Provider.server(endpoint) ?? Provider.localServer(endpoint), size: size, fallback: name)
    }

    init(skill: String, size: CGFloat = 40) {
        self.init(Provider.skill(skill), size: size, fallback: skill, symbol: "sparkles")
    }

    init(item: Item, size: CGFloat = 40) {
        switch item.kind {
        case .skills: self.init(skill: item.name, size: size)
        case .memories: self.init(nil, size: size, symbol: "doc.text")
        case .mcps: self.init(Provider.server(item), size: size, fallback: item.name)
        }
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
        Group {
            if let provider, let image = Provider.image(provider) {
                Image(nsImage: image).resizable().interpolation(.high).scaledToFit()
                    .padding(provider == .codex ? 0 : size * 0.17)
                    .background(.white, in: shape)
            } else if initials.isEmpty {
                Image(systemName: symbol).font(.system(size: size * 0.48, weight: .medium))
                    .foregroundStyle(Color.actionInk).frame(width: size, height: size)
                    .background(Color.vermilion.opacity(0.10), in: shape)
            } else {
                let palette: [Color] = [.indigo, .teal, .blue, .purple, .orange, .pink, .mint]
                let color = palette[initials.utf8.reduce(0) { $0 + Int($1) } % palette.count]
                Text(verbatim: initials).font(.system(size: size * 0.37, weight: .semibold, design: .rounded))
                    .lineLimit(1).minimumScaleFactor(0.65).foregroundStyle(.white)
                    .frame(width: size, height: size)
                    .background(LinearGradient(colors: [color, color.mixDark], startPoint: .top, endPoint: .bottom), in: shape)
            }
        }
        .frame(width: size, height: size)
        .clipShape(shape)
        .overlay(shape.strokeBorder(Color.hairline, lineWidth: 0.7))
        .accessibilityHidden(true)
    }
}

private extension Color {
    var mixDark: Color {
        Color(nsColor: NSColor(self).blended(withFraction: 0.36, of: .black) ?? .darkGray)
    }
}
