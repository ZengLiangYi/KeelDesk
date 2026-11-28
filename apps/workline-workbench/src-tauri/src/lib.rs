use std::sync::Arc;

use specta_typescript::Typescript;
use tauri::Manager;
use tauri_specta::{collect_commands, collect_events, Builder, Event};

pub mod bridge;
pub mod mcp_tools;
mod tray;
mod win11;

const BINDINGS_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../src/bindings.ts");
pub(crate) const MAIN_WINDOW_LABEL: &str = "main";

fn specta_builder() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            bridge::get_workline_connection,
            bridge::save_workline_connection,
        ])
        .events(collect_events![bridge::WorklineDataChangedEvent])
}

pub fn export_typescript_bindings() {
    if let Some(parent) = std::path::Path::new(BINDINGS_PATH).parent() {
        std::fs::create_dir_all(parent)
            .expect("failed to create workline-workbench bindings directory");
    }
    specta_builder()
        .export(Typescript::default(), BINDINGS_PATH)
        .expect("failed to export workline-workbench typescript bindings");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let specta_builder = specta_builder();

    #[cfg(debug_assertions)]
    export_typescript_bindings();

    let bridge_state = Arc::new(bridge::WorklineBridgeState::new_default());
    let mut tool_registry = keeldesk_core::KeelToolRegistry::new();
    mcp_tools::register_workline_tools(&mut tool_registry, Arc::clone(&bridge_state));

    let keel_config = mcp_tools::build_workline_keel_config();
    let setup_bridge = Arc::clone(&bridge_state);

    tauri::Builder::default()
        .manage(bridge_state)
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_keeldesk::Builder::new()
                .config(keel_config)
                .tool_registry(tool_registry)
                .focus_window_label(MAIN_WINDOW_LABEL)
                .build(),
        )
        .invoke_handler(specta_builder.invoke_handler())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if tray::should_hide_window_on_close(window.label()) {
                    api.prevent_close();
                    tray::hide_main_window(window.app_handle());
                }
            }
        })
        .setup(move |app| {
            specta_builder.mount_events(app);

            let app_handle = app.handle().clone();
            setup_bridge.set_write_notifier(Some(Arc::new(move |payload| {
                let _ = bridge::WorklineDataChangedEvent(payload).emit(&app_handle);
            })));

            tray::setup_tray(app)?;

            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                win11::apply_win11_window_chrome(&window)?;
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running KeelDesk Workline tauri application");
}
