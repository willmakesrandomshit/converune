# Converune desktop (Rust)

A small Rust program (Tauri 2) that opens the Converune web client in the system web view and adds what a browser tab cannot:

- **Global push-to-talk.** A hotkey (default `Ctrl+Shift+Space`, override with `CONVERUNE_PTT`, e.g. `F9`) works while the window is in the background. Rust sends a one-way `converune-ptt` event into the page; the page's normal push-to-talk code does the rest.
- **Tray icon.** Closing the window hides it to the tray so the hotkey keeps working. Quit from the tray menu.

## What it is not
It is a Rust shell around the existing web client, **not** a client whose interface is drawn in Rust. Everything else (chat, end-to-end encryption, voice, video, screen share) is the same web code, running in the system web view.

## Security model
- The page is remote content and gets **no** access to Rust commands or the Tauri IPC bridge (empty capability set).
- Navigation is restricted to the Converune origin.
- End-to-end encryption keys stay in the web view's own IndexedDB exactly as in a browser. This program never reads or transmits them.

## Build and run
```bash
cd desktop
cargo run                                   # opens https://converune.wilbot.link/app
CONVERUNE_URL=http://127.0.0.1:8790/app cargo run   # a local server instead
cargo build --release                       # unsigned binary in target/release
```

## Verified (2026-12-18)
- Builds on macOS with Rust 1.98; the debug binary opens a native window that loads the Converune sign-in page from a local server (screenshot reviewed).
- The page side (`converune-ptt` event opens and closes the microphone) is covered by the two-browser E2E.

## Not verified
- The real global hotkey being pressed on a physical keyboard; microphone and camera permission prompts inside the system web view (a bundled app needs the entries in `Info.plist`, included but untested; an unbundled `cargo run` may attach the prompt to your terminal).
- Windows and Linux builds. Code signing, notarisation, auto-update and installers do not exist yet.
- No release binaries are published.
