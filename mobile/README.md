# Converune mobile development builds

Both shells load the hosted web interface. Choose an HTTPS instance you trust. Its operator controls the code running in the web view. These builds have no store distribution or verified background calling.

## Android

Install JDK 17, Android SDK 35 and Gradle 8.9. From `mobile/android` run `gradle --no-daemon :app:assembleDebug`. The debug APK is under `app/build/outputs/apk/debug/`.

## iOS

On macOS with Xcode, install XcodeGen and run `xcodegen generate` in `mobile/ios`. Open `Converune.xcodeproj`, select the Converune scheme and run in a simulator. Physical devices require signing.

## Device checks still required

Test microphone and camera prompts, permission denial, safe-area layout, keyboard resize, screen reader navigation, link handling, reconnection and return from background. CI compiles the shells only.
