// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "tuffagent",
    platforms: [.macOS(.v13)],
    products: [.executable(name: "tuffagent", targets: ["tuffagent"])],
    targets: [
        .target(name: "TuffCompanion"),
        .executableTarget(name: "tuffagent", dependencies: ["TuffCompanion"]),
        .testTarget(name: "TuffCompanionTests", dependencies: ["TuffCompanion"]),
    ]
)
