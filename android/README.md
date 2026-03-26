# IRPoint Admin (Android)

Aplikasi Android ringan untuk menerima notifikasi FCM.

## Setup
1. Buat project di Firebase Console dan aktifkan Cloud Messaging.
2. Download `google-services.json` dan taruh di `android/app/google-services.json`.
3. Pastikan topic di `android/app/src/main/res/values/strings.xml` (`fcm_topic`) sama dengan `FCM_TOPIC` di backend/worker.
4. Isi `api_base_url` dan `api_key` di `android/app/src/main/res/values/strings.xml` untuk fitur Ack.

## Build / Run
Buka folder `android/` di Android Studio lalu Run.

Catatan:
- Jika belum ada Gradle wrapper, Android Studio akan menyiapkannya otomatis.
- Permission notifikasi akan diminta di Android 13+.

## Emulator di VS Code
Workspace sudah disiapkan:
- `.vscode/settings.json` untuk `ANDROID_SDK_ROOT`, `ANDROID_HOME`, `adb`, dan `emulator`.
- `.vscode/tasks.json` untuk task emulator.

Cara pakai:
1. Di VS Code tekan `Ctrl+Shift+P` -> `Tasks: Run Task`.
2. Jalankan `Android: List AVD`.
3. Jalankan `Android: Start Emulator` lalu isi nama AVD.
4. Jalankan `Android: Wait For Boot`.
5. Cek dengan `Android: List Devices`.

Catatan penting:
- AVD bisa dibuat langsung tanpa Android Studio pakai task `Android: Create AVD (CLI)`.
- AVD default untuk proyek ini: `IRPoint_API_36`.
