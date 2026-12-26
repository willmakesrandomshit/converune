# Converune desktop (Rust)

A small Rust program (Tauri 2) that opens the Converune web client in the system web view and adds what a browser tab cannot:

- **Global push-to-talk.** A hotkey (default `Ctrl+Shift+Space`, override with `CONVERUNE_PTT`, e.g. `F9`) works while the window is in the background. Rust sends a one-way `converune-ptt` event into the page; the page's normal push-to-talk code does the rest.
- **Tray icon.** Closing the window hides it to the tray so the hotkey keeps working. Quit from the tray menu. On a Mac the Dock icon brings it back too.
- **Unread count** on the app icon, where the system has one. It is read from the page's title.
- **Links to other places** open in your own browser. Only web and mail addresses are handed over, never a file or another program's scheme.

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

On a Mac, `./pack-mac.sh` makes `Converune.app` and a disk image. It is signed for the Mac that built it only.

`node check.mjs <program>` opens the built program against a small local page and checks that it starts, that the page cannot call the program, and that the window does not leave Converune.

The `Desktop` workflow does the same on Windows and Linux and keeps unsigned test files with the run:
- **Windows:** unpack and open `converune-desktop.exe`. It needs the WebView2 runtime, which Windows 11 has. Windows warns about it, because it is not signed.
- **Linux:** needs `libwebkit2gtk-4.1-0` and `libayatana-appindicator3-1` (names from Ubuntu 22.04). Under Wayland a program may not be allowed to see keys while it is in the background, so the hotkey may only work in X11.

## Not verified
- The hotkey on a physical keyboard, and the microphone and camera questions inside the system web view.
- Calls on Linux: many builds of WebKitGTK come without WebRTC.
- Signing, notarisation, installers and automatic updates do not exist. No release files are published.
