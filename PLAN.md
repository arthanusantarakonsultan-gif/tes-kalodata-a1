# PLAN.md — Migrasi & Penguatan Produksi LarisData

> Sumber kebenaran kode: `https://github.com/academylevered-spec/katalis-app.git` (`878a9a11`).
> Mode: Migrasi dan penguatan menuju produksi (tanpa penulisan ulang fitur/desain).

## 1. Kondisi Awal (Baseline)
- Repo berhasil di-clone dan disalin ke workspace (Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS 4, `motion`, `lucide-react`, `three`, `sharp`, `papaparse`, `read-excel-file`, `fflate`).
- Baseline check:
  - `npm run typecheck`: LULUS (0 error)
  - `npm test`: LULUS (68/68 test)
- Temuan celah & kesenjangan utama terhadap target produksi:
  1. **Bypass Auth (`lib/store-async.ts` — `authenticateUnifiedIdentifierAsync`)**: jika akun klien ditemukan lewat email/nomor HP dan `secretKeyHash` kosong/null, pemeriksaan hash dilewati sehingga akun dapat masuk hanya dengan email/HP.
  2. **Hardcoded Admin & Auth Buatan Sendiri**: `DEFAULT_ADMIN_EMAIL` di-hardcode di `lib/auth.ts`; masih ada `ADMIN_SECRET_KEY`, `app/api/auth/admin-bootstrap`, dan JWT HMAC buatan sendiri (`signSessionToken`/`verifySessionToken`).
  3. **Penyimpanan Non-Cloud**: masih memakai JSON `.data/` (`lib/server-store.ts`), PostgreSQL (`lib/pg-store.ts`), dan `localStorage` untuk Koleksi/Riwayat (`components/WorkspaceProvider.tsx`).
  4. **Cloud Storage Thumbnail**: driver GCS sudah ada di `lib/thumbnails.ts`, tetapi `@google-cloud/storage` belum ada di `package.json` dan `/api/thumbs/[key]` + `/api/product-view/download-image` belum mewajibkan login.
  5. **Realtime Multi-Instance**: `/api/sync/stream` masih mengandalkan EventEmitter lokal + PG `LISTEN/NOTIFY` + polling.
  6. **Data Contoh/Mock**: `lib/data.ts`, `lib/affiliate-test-data.ts`, dan `contoh-konten.json` berada di repo dan harus dipastikan tidak masuk ke jalur runtime produksi.

## 2. Arsitektur Target
- **Autentikasi**: Firebase Authentication (Google Sign-In + Email/Password dengan verifikasi email). Server memverifikasi ID token memakai `firebase-admin` dengan `checkRevoked: true` di setiap API route. Admin = email terverifikasi yang cocok dengan env `ADMIN_EMAIL`. Member mengaktifkan akses dengan Secret Key `CAT-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX` yang terikat 1 lisensi -> 1 `uid` lewat transaksi Firestore.
- **Penyimpanan**: Cloud Firestore (default-deny `firestore.rules`) untuk seluruh 16 koleksi:
  - `system`, `licenses`, `keyFingerprints`
  - `users/{uid}` (+ subkoleksi `collections`, `savedItems`, `history`)
  - `categories`, `videos`, `products`, `keywords`, `productViews`
  - `mappingProfiles`, `imports/{id}` (+ subkoleksi `rows`), `importHistory`
  - `syncLogs`, `idempotency`, `productRequests`, `rateLimits`
- **Media**: Google Cloud Storage (`@google-cloud/storage`) via driver GCS di `lib/thumbnails.ts`, default-deny `storage.rules`, dan endpoint unduh gambar/thumbnail yang terautentikasi.
- **Realtime**: Listener `onSnapshot` Firestore di server yang diteruskan via `/api/sync/stream` (SSE), aman multi-instance, heartbeat, reconnect otomatis, resync ulang, status koneksi, dan waktu "terakhir diperbarui".

## 3. Daftar Tugas & Status
- [x] Clone repo `katalis-app` dan verifikasi baseline (`typecheck`, `test`).
- [x] Hubungkan project Firebase (`skillful-solstice-qv7sv`) melalui setup Firebase AI Studio dan cek service account runtime (`ais-sandbox@ais-asia-east1-56c8aabd61df443.iam.gserviceaccount.com`).
- [x] Pasang dependensi produksi: `firebase`, `firebase-admin`, `@google-cloud/storage`, `zod`, `@firebase/eslint-plugin-security-rules`.
- [x] Hapus `DEFAULT_ADMIN_EMAIL`, `ADMIN_SECRET_KEY`, `admin-bootstrap`, JWT buatan sendiri, dan tutup celah `authenticateUnifiedIdentifierAsync` (+ unit test regresi lulus).
- [x] Implementasikan `lib/firebase-client.ts`, `lib/firebase-admin.ts`, `lib/firestore-store.ts` (cursor pagination, `< 1 MiB`, batch `<= 400`, transaksi lisensi/kuota/impor/versi).
- [x] Buat `firebase-blueprint.json`, `security_spec.md`, `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `firestore.rules.test.ts`, lint 0 error, dan deploy `firestore.rules` (`fax.DeployRules`).
- [x] Migrasikan seluruh API route ke `firebase-admin` auth (`checkRevoked: true`) + Firestore store; tambahkan `/api/health`, `/api/workspace/collections`, `/api/workspace/history`, `/api/auth/activate`.
- [x] Aktifkan autentikasi wajib pada `/api/thumbs/[key]` dan `/api/product-view/download-image` (driver GCS terpasang; upload GCS nyata menunggu bucket/billing/IAM user).
- [x] Migrasikan `/api/sync/stream` (SSE) ke server-side Firestore `onSnapshot` + invalidasi sesi instan saat lisensi dicabut.
- [x] Isolasi/hapus data contoh (`lib/data.ts`, `lib/affiliate-test-data.ts`, `contoh-konten.json`) dari runtime produksi dan hapus angka mock di landing page.
- [x] Perbarui UI client (`WorkspaceApp`, `WorkspaceProvider`, `FrontLoginLanding`, `WorkspaceTopBar`, `AdminDashboard`, `ErrorBoundary`) untuk Firebase Auth (Google + Email/Password verifikasi), aktivasi lisensi, sinkron Koleksi/Riwayat per akun, dan indikator koneksi realtime.
- [x] Tambahkan skrip migrasi idempoten `scripts/migrate-to-firestore.ts` dan perbarui `next.config.ts` security headers.
- [x] Tambahkan test unit/regresi/rules (`76/76` lulus), perbarui `README.md` dan `.env.example`.
- [x] Jalankan `typecheck`, `test`, `lint`, dan `build` (semua lulus). Verifikasi end-to-end dengan akun live, IAM, GCS bucket, dan browser desktop/mobile menunggu konfigurasi manual user di Firebase/GCP.

## 4. Perbedaan Kode Asli vs Target
- Auth: dari custom HMAC JWT + `ADMIN_SECRET_KEY` + `admin-bootstrap` -> murni Firebase Auth ID token (`checkRevoked: true`) + `ADMIN_EMAIL` (verified) + lisensi terikat `uid`.
- DB: dari `.data/` JSON & PostgreSQL -> murni Cloud Firestore di produksi (tanpa fallback lokal diam-diam).
- Koleksi & Riwayat member: dari `localStorage` -> Firestore subkoleksi `users/{uid}/{collections,savedItems,history}` agar sinkron antar perangkat.
- Unduh thumbnail/gambar: dari endpoint publik -> wajib login (valid token & lisensi aktif).

## 5. Risiko & Mitigasi
- **IAM & Billing**: Operasi `firebase-admin` (`checkRevoked`, Firestore server) dan upload GCS membutuhkan project milik user dengan billing & IAM (`roles/datastore.user`, `roles/firebaseauth.viewer`, Storage Object Admin pada bucket). Tanpa itu, uji cloud nyata akan ditandai `BELUM DIUJI`.
- **Dokumen Firestore 1 MiB**: Data besar (`imports/{id}/rows`, `users/{uid}/collections|savedItems|history`) dipisah ke subkoleksi.
- **Keterbatasan Scraping**: Jika TikTok/Tokopedia memblokir akses, tampilkan pesan jujur dan arahkan ke input manual; hormati `KATALIS_DISABLE_BROWSER_RENDER=true`.
- **Batas Kuota & Performa**: Gunakan cursor pagination (`limit`), tidak memuat seluruh katalog per request, dan bersihkan listener `onSnapshot` saat SSE abort.
