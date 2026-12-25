#!/bin/sh
# Packs Converune.app and a disk image for this Mac, using only what macOS and Rust already have. Nothing is uploaded.
# The app is signed "ad hoc": it runs on the Mac that built it. Giving it to other people needs a Developer ID and notarisation by Apple.
set -eu
cd "$(dirname "$0")"
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
target=${CARGO_TARGET_DIR:-target}; out=${1:-$target/pack}
cargo build --release --locked
rm -rf "$out/Converune.app" "$out/stage" "$out/icon.iconset"; mkdir -p "$out/Converune.app/Contents/MacOS" "$out/Converune.app/Contents/Resources" "$out/icon.iconset" "$out/stage"
for s in 16 32 128 256 512; do
  sips -z $s $s icons/icon.png --out "$out/icon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) icons/icon.png --out "$out/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$out/icon.iconset" -o "$out/Converune.app/Contents/Resources/icon.icns"
cp "$target/release/converune-desktop" "$out/Converune.app/Contents/MacOS/converune-desktop"
plist="$out/Converune.app/Contents/Info.plist"; cp Info.plist "$plist"
set_key() { /usr/libexec/PlistBuddy -c "Add :$1 $2 $3" "$plist"; }
set_key CFBundleName string Converune; set_key CFBundleDisplayName string Converune; set_key CFBundleIdentifier string org.converune.desktop; set_key CFBundleExecutable string converune-desktop
set_key CFBundleIconFile string icon; set_key CFBundlePackageType string APPL; set_key CFBundleShortVersionString string "$version"; set_key CFBundleVersion string "$version"
set_key LSMinimumSystemVersion string 11.0; set_key NSHighResolutionCapable bool true; set_key LSApplicationCategoryType string public.app-category.social-networking
plutil -lint "$plist" >/dev/null
codesign --force --sign - --identifier org.converune.desktop "$out/Converune.app"; codesign --verify --strict "$out/Converune.app"
cp -R "$out/Converune.app" "$out/stage/"; ln -s /Applications "$out/stage/Applications"
hdiutil create -quiet -ov -volname Converune -srcfolder "$out/stage" -format UDZO "$out/Converune-$version-$(uname -m).dmg"
rm -rf "$out/stage" "$out/icon.iconset"
shasum -a 256 "$out/Converune-$version-$(uname -m).dmg"
