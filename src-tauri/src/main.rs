//! Desktop entry point. The app itself lives in `lib.rs`, shared with the Android build.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    planning_app_lib::launch()
}
