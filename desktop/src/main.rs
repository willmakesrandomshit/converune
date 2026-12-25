//! Converune desktop shell.
//!
//! A small Rust program that opens the Converune web client in the system web view and adds what a
//! browser tab cannot do: a push-to-talk hotkey that works while the window is not focused, and a
//! tray icon so the app (and the hotkey) keep running when the window is closed.
//!
//! Security model: the page is remote content, so it gets NO access to Rust commands or the Tauri
//! IPC bridge. Rust only pushes one-way `converune-ptt` events into the page, and the window can only
//! navigate within the Converune origin: every other web address opens in the person's own browser. The
//! unread count is read from the page's title, so that needs no way in for the page either. End-to-end encryption keys stay in the web view's own
//! IndexedDB exactly as in a browser; this program never reads or transmits them.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const DEFAULT_URL: &str = "https://converune.wilbot.link/app";
const DEFAULT_PTT: &str = "Ctrl+Shift+Space";

/// "(3) general" means three. Anything else means nothing new.
fn unread(title: &str) -> Option<i64> {
    title.strip_prefix('(')?.split_once(')')?.0.trim_end_matches('+').parse().ok().filter(|n| *n > 0)
}

/// Addresses that may be handed to the system. Never a file, a script or another program's own scheme.
fn may_open(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

fn same_place(url: &Url, home: &Url) -> bool {
    url.scheme() == home.scheme() && url.host_str() == home.host_str() && url.port() == home.port()
}

fn open_outside(url: &Url) {
    if !may_open(url) { return; }
    // The address is one argument to a program, never part of a command line that a shell reads.
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("/usr/bin/open").arg(url.as_str()).spawn();
    #[cfg(target_os = "windows")]
    let r = std::process::Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", url.as_str()]).spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let r = std::process::Command::new("xdg-open").arg(url.as_str()).spawn();
    match r { Ok(mut child) => { std::thread::spawn(move || child.wait()); } Err(e) => eprintln!("could not open the browser: {e}") }
}

fn bring_back(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.unminimize(); let _ = w.set_focus(); }
}

fn main() {
    let start: Url = std::env::var("CONVERUNE_URL").unwrap_or_else(|_| DEFAULT_URL.into()).parse().expect("CONVERUNE_URL must be a valid URL");
    let ptt = std::env::var("CONVERUNE_PTT").unwrap_or_else(|_| DEFAULT_PTT.into());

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
            let home = start.clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(start.clone()))
                .title("Converune")
                .inner_size(1280.0, 820.0)
                .min_inner_size(760.0, 520.0)
                .initialization_script(&init)
                .on_navigation(move |url| {
                    let ok = same_place(url, &home) || matches!(url.scheme(), "blob" | "about");
                    if !ok { open_outside(url); }
                    ok
                })
                .on_new_window(|url, _| {
                    // A second window would have no tray and no hotkey, so Converune's own public pages open in the browser as well.
                    open_outside(&url);
                    NewWindowResponse::Deny
                })
                .on_download(|_, event| {
                    if let DownloadEvent::Finished { url, success: false, .. } = event { eprintln!("a download failed: {}", url.host_str().unwrap_or("a file")); }
                    true
                })
                .on_document_title_changed(|w, title| {
                    let _ = w.set_badge_count(unread(&title));
                    let _ = w.set_title(&title);
                })
                .build()?;

            if let Err(e) = app.global_shortcut().register(hotkey.as_str()) {
                eprintln!("could not register push-to-talk hotkey {hotkey}: {e}");
            }

            let show = MenuItem::with_id(app, "show", "Show Converune", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new().menu(&menu).tooltip("Converune").on_menu_event(|app, ev| match ev.id().as_ref() {
                "show" => bring_back(app),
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
        .build(tauri::generate_context!())
        .expect("error while starting Converune desktop")
        .run(|_app, _event| {
            // The icon in the Dock brings a closed window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event { bring_back(_app); }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    fn url(s: &str) -> Url { s.parse().unwrap() }

    #[test]
    fn the_count_in_the_title() {
        assert_eq!(unread("(3) general"), Some(3));
        assert_eq!(unread("(99+) general"), Some(99));
        for t in ["general", "(0) x", "(soon) x", "()", "(3 general", ""] { assert_eq!(unread(t), None, "{t}"); }
    }

    #[test]
    fn only_web_addresses_and_mail_leave_the_app() {
        for ok in ["https://example.org/a?b=c", "http://example.org", "mailto:a@example.org"] { assert!(may_open(&url(ok)), "{ok}"); }
        for no in ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "ms-settings:display", "x-apple.systempreferences:"] { assert!(!may_open(&url(no)), "{no}"); }
    }

    #[test]
    fn the_window_stays_where_it_belongs() {
        let home = url("https://converune.wilbot.link/app");
        assert!(same_place(&url("https://converune.wilbot.link/changelog"), &home));
        for no in ["http://converune.wilbot.link/app", "https://converune.wilbot.link.evil.example/app", "https://converune.wilbot.link:8443/app", "https://example.org/"] { assert!(!same_place(&url(no), &home), "{no}"); }
    }
}
