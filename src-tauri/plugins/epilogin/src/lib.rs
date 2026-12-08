//! iOS half of the sign-in to my.epitech.eu: `ios/Sources/LoginPlugin.swift`, compiled by build.rs.
//! The Rust side (commands, tokens.json) stays in the app, `src-tauri/src/login.rs`.

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_epilogin);

/// Registers the Swift `LoginPlugin` under the calling plugin's name.
#[cfg(target_os = "ios")]
pub fn register<R: tauri::Runtime, C: serde::de::DeserializeOwned>(
    api: &tauri::plugin::PluginApi<R, C>,
) -> Result<tauri::plugin::PluginHandle<R>, tauri::plugin::mobile::PluginInvokeError> {
    api.register_ios_plugin(init_plugin_epilogin)
}
