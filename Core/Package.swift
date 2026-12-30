// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "LunetaCore",
    platforms: [.iOS(.v17), .macOS(.v14), .tvOS(.v17)],
    products: [.library(name: "LunetaCore", targets: ["LunetaCore"])],
    targets: [
        .target(name: "LunetaCore"),
        .testTarget(name: "LunetaCoreTests", dependencies: ["LunetaCore"]),
    ]
)
