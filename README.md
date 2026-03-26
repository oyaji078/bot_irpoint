# Admin Penjualan (Google Sheets)

Proyek ini berisi:
- `apps-script/`: Google Apps Script sebagai REST API untuk Google Spreadsheet.
- `frontend/`: React + Vite SPA untuk CRUD.
- `android/`: Aplikasi Android native (FCM receiver).

## Persiapan Spreadsheet
Pastikan header di baris pertama sheet `Transaksi` berisi kolom:

```
Tanggal | Nama Produk | Harga Asli | Harga Jual | Reseller | Nama Konsumen | Email | Kode Unik | Tanggal Expired | Selisih (Profit) | Ack Status | Ack By | Ack At | Last Notified At | Notify Count | ID
```

Urutan kolom tidak wajib, tetapi nama header harus sama persis.
Jika kolom belum lengkap, backend akan menambahkan header yang kurang saat pertama kali request.

## Apps Script (Backend)
1. Buka https://script.google.com
2. Buat project baru.
3. Salin isi `apps-script/Code.gs` ke file `Code.gs`.
4. Tambahkan file `appsscript.json` (opsional, untuk timezone V8).
5. Set Script Properties:
   - `API_KEY` = kunci API Anda
   - `ALLOWED_ORIGIN` = domain frontend (contoh: `http://localhost:5173`)
6. Deploy sebagai Web App:
   - Execute as: **Me**
   - Who has access: **Anyone with the link** (agar frontend bisa akses)
7. Salin URL Web App (akan dipakai di frontend).

## Frontend
1. Masuk ke folder `frontend/`.
2. Buat file `.env`:

```
VITE_APPS_SCRIPT_URL=PASTE_URL_WEB_APP
VITE_API_KEY=KUNCI_API
```

Contoh tersedia di `frontend/.env.example`.

3. Install dependencies dan jalankan:

```
npm install
npm run dev
```

Buka `http://localhost:5173`.

## Alternatif Backend (tanpa warning OAuth)
Backend ini memakai **Service Account** dan **Google Sheets API**. Tidak ada prompt OAuth untuk user.

### Setup Service Account
1. Buat project di Google Cloud Console.
2. Enable **Google Sheets API**.
3. Buat **Service Account** + download JSON key.
4. Share spreadsheet ke email service account (contoh: `xxx@project.iam.gserviceaccount.com`) sebagai **Editor**.

### Jalankan Backend
1. Masuk `backend/`.
2. Copy `.env.example` ke `.env`, isi:
   - `API_KEY`
   - `SPREADSHEET_ID`
   - `GOOGLE_APPLICATION_CREDENTIALS` (path ke JSON key) **atau** `GOOGLE_SERVICE_ACCOUNT_JSON`
3. Install dan run:

```
cd d:\Bot_IRPoint\backend
npm install
npm run dev
```

Backend siap di `http://localhost:8787/api`.

### Frontend ke Backend
Isi `.env` frontend:
```
VITE_API_URL=http://localhost:8787/api
VITE_API_KEY=KUNCI_API
```

Lalu jalankan frontend seperti biasa.

## API Ringkas
- `GET ?action=list&from=dd/mm/yyyy&to=dd/mm/yyyy&expFrom=...&expTo=...&reseller=...&q=...`
- `GET ?action=get&id=UUID`
- `POST ?action=create` (body JSON)
- `POST ?action=update` (body JSON, by ID)
- `POST ?action=delete` (body JSON, by ID)
- `POST ?action=ack` (body JSON, `code` atau `id`)

Header wajib:
- `X-API-KEY: <API_KEY>`

Catatan CORS (Apps Script):
- Browser kadang melakukan preflight jika ada header custom.
- Untuk menghindari CORS, frontend juga mendukung `apiKey` di query string.

Contoh payload:

```
{
  "tanggal": "02/02/2026",
  "namaProduk": "Produk A",
  "hargaAsli": 5000,
  "hargaJual": 8000,
  "reseller": "Reseller A",
  "namaKonsumen": "Budi",
  "email": "budi@example.com",
  "tanggalExpired": "05/02/2026"
}
```

## Notifikasi Android (FCM)
Notifikasi sekarang dikirim lewat **Firebase Cloud Messaging (FCM)** ke aplikasi Android.
Server akan mengirim ke `topic` yang sama untuk semua perangkat.

### Konfigurasi Backend/Worker
Tambahkan env berikut (contoh di `.env.example` / `worker/.dev.vars`):
```
FCM_PROJECT_ID=project-id-firebase
FCM_TOPIC=irpoint-admin
FCM_ENABLED=true
FCM_NOTIFY_ON_CREATE=true
FCM_NOTIFY_ON_EXPIRED=true
FCM_NOTIFY_INTERVAL_MINUTES=30
FCM_DRY_RUN=false
FCM_CRON_SCHEDULE=* * * * *

# Kredensial (pilih salah satu)
# FCM_SERVICE_ACCOUNT_JSON={"type":"service_account",...}
# atau
# FCM_CLIENT_EMAIL=xxx@project.iam.gserviceaccount.com
# FCM_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Fallback (boleh pakai yang sama untuk Sheets)
# GOOGLE_APPLICATION_CREDENTIALS=path\service-account.json
# GOOGLE_SERVICE_ACCOUNT_JSON={"type":"service_account",...}
```

### Di Aplikasi Android
Pastikan aplikasi subscribe ke topic yang sama dengan `FCM_TOPIC` (contoh `irpoint-admin`).
Setelah subscribe, notifikasi otomatis masuk tanpa WA.

## Catatan
- Profit dihitung otomatis di UI dan disimpan.
- Format tanggal input `dd/mm/yyyy` (atau `dd-mm-yyyy` akan dinormalisasi).
- Harga menerima format `5,000` / `5.000` / `5000`.
- Timezone: `Asia/Makassar`.
