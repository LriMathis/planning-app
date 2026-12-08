// swift-tools-version:5.5

import PackageDescription

let package = Package(
  name: "tauri-plugin-epilogin",
  platforms: [
    .macOS(.v10_13),
    .iOS(.v13),
  ],
  products: [
    .library(
      name: "tauri-plugin-epilogin",
      type: .static,
      targets: ["tauri-plugin-epilogin"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-epilogin",
      dependencies: [
        .byName(name: "Tauri")
      ],
      path: "Sources")
  ]
)
