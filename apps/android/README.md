# Kokom Android

Native Kotlin WebView shell for the existing Kokom web application. Backend services remain TypeScript/Node on M1/M2/M3.

See [the deployment and Android guide](../../docs/REFERENCE-BUILD.md#android) for USB forwarding, HTTPS release builds, signing and Firebase configuration.

Build from the repository root with `powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1`. JDK 17 and Android SDK 35 must be configured. On Windows, `scripts/setup-android.ps1 -AcceptAndroidLicense` installs a checksum-verified portable toolchain under the ignored `.local/android-tools` directory after you accept [Android's SDK license](https://developer.android.com/studio/terms). The build script automatically discovers it. Debug APK output: `apps/android/app/build/outputs/apk/debug/app-debug.apk`.

Start the complete local backend and frontend with `powershell -ExecutionPolicy Bypass -File scripts/start-local.ps1`. Use `-Build` after source changes. The default frontend is `http://localhost:5173`; its `/api` routes proxy to the local gateway.

Never commit signing keystores, Firebase service-account keys, or `google-services.json`.
