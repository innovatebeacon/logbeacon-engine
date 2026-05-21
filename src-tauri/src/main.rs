// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod log_parser;

use log_parser::{process_log_file, LogFormat};
use tauri::AppHandle;

#[tauri::command]
async fn read_log_file(app: AppHandle, file_path: String, format: String) -> Result<(), String> {
    let log_format = match format.to_uppercase().as_str() {
        "NGINX" => LogFormat::NginxCombined,
        "APACHE" => LogFormat::ApacheCommon,
        "JSON" => LogFormat::Json,
        _ => LogFormat::AutoDetect,
    };
    process_log_file(app, file_path, log_format).await
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![read_log_file])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
