// swift-tools-version: 6.2
import PackageDescription

var dependencies: [Package.Dependency] = [
    .package(url: "https://github.com/jpsim/Yams.git", exact: "6.3.0"),
    .package(url: "https://github.com/dduan/TOMLDecoder.git", exact: "0.4.5"),
]
var core: [Target.Dependency] = ["Yams", "TOMLDecoder"]
#if os(Linux)
// CI on the Linux server exercises the same files, agent integration and MCP as macOS.
dependencies += [
    .package(url: "https://github.com/apple/swift-crypto.git", exact: "5.0.3"),
]
core.append(.product(name: "Crypto", package: "swift-crypto"))
#endif

#if os(macOS)
dependencies += [
    .package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.11.0"),
]
#endif

var targets: [Target] = [
    .target(name: "SharingCore", dependencies: core),
    .executableTarget(name: "SharingMCP", dependencies: ["SharingCore"]),
    .testTarget(name: "SharingCoreTests", dependencies: ["SharingCore"]),
]
#if os(macOS)
targets.append(.executableTarget(
    name: "SharingMD",
    dependencies: ["SharingCore", .product(name: "Sparkle", package: "Sparkle")],
    resources: [.copy("ProviderIcons")],
    linkerSettings: [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])]
))
targets.append(.testTarget(name: "SharingMDTests", dependencies: ["SharingMD", "SharingCore"]))
#endif

let package = Package(
    name: "SharingMD", defaultLocalization: "pt-BR", platforms: [.macOS(.v14)],
    dependencies: dependencies, targets: targets, swiftLanguageModes: [.v5]
)
