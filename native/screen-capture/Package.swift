// swift-tools-version: 5.9
import PackageDescription

// The name must match the npm package name in PascalCase: Capacitor's generated CapApp-SPM refers to it that way.
let package = Package(
    name: "ProfessorScreenCapture",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "ProfessorScreenCapture", targets: ["ScreenCapturePlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        .target(
            name: "ScreenCapturePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/ScreenCapturePlugin",
            resources: [.copy("reader.js")])
    ]
)
