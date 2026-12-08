// Builds the Swift package in ios/ (iOS targets only) and links it into the app.
fn main() {
    tauri_plugin::Builder::new(&[]).ios_path("ios").build();
}
