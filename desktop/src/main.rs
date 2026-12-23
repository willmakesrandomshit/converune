//! Converune desktop shell.
//!
//! A small Rust program that opens the Converune web client in the system web view and adds what a
//! browser tab cannot do: a push-to-talk hotkey that works while the window is not focused, and a
//! tray icon so the app (and the hotkey) keep running when the window is closed.
//!
//! Security model: the page is remote content, so it gets NO access to Rust commands or the Tauri
//! IPC bridge. Rust only pushes one-way `converune-ptt` events into the page, and the window can only
//! navigate within the Converune origin. End-to-end encryption keys stay in the web view's own
//! IndexedDB exactly as in a browser; this program never reads or transmits them.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const DEFAULT_URL: &str = "https://converune.wilbot.link/app";
const DEFAULT_PTT: &str = "Ctrl+Shift+Space";

fn main() {
    let start: Url = std::env::var("CONVERUNE_URL").unwrap_or_else(|_| DEFAULT_URL.into()).parse().expect("CONVERUNE_URL must be a valid URL");
    let ptt = std::env::var("CONVERUNE_PTT").unwrap_or_else(|_| DEFAULT_PTT.into());
    let allowed_host = start.host_str().map(str::to_owned);
    let allowed_port = start.port();

    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    let down = event.state() == ShortcutState::Pressed;
                    if let Some(w) = app.get_webview_window("main") {
                        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent('converune-ptt',{{detail:{down}}}))"));
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let hotkey = ptt.clone();
            let init = format!("window.__converuneDesktop={{version:'{}',pttHotkey:{}}};", env!("CARGO_PKG_VERSION"), serde_json::to_string(&hotkey).unwrap());
            let (host, port) = (allowed_host.clone(), allowed_port);
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(start.clone()))
                .title("Converune")
                .inner_size(1280.0, 820.0)
                .min_inner_size(760.0, 520.0)
                .initialization_script(&init)
                .on_navigation(move |url| url.host_str().map(str::to_owned) == host && url.port() == port)
                .build()?;

            if let Err(e) = app.global_shortcut().register(hotkey.as_str()) {
                eprintln!("could not register push-to-talk hotkey {hotkey}: {e}");
            }

            let show = MenuItem::with_id(app, "show", "Show Converune", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new().menu(&menu).tooltip("Converune").on_menu_event(|app, ev| match ev.id().as_ref() {
                "show" => { if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.set_focus(); } }
                "quit" => app.exit(0),
                _ => {}
            });
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window hides it to the tray so the push-to-talk hotkey keeps working; quit from the tray menu.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Converune desktop");
}
