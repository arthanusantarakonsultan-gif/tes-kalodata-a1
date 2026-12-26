# LarisData — Platform Riset TikTok Shop Affiliate Indonesia

LarisData adalah aplikasi riset TikTok Shop Affiliate Indonesia berbasis **Next.js 15 (App Router)**, **React 19**, **TypeScript strict**, **Tailwind CSS 4**, **Firebase Authentication**, **Cloud Firestore**, dan **Google Cloud Storage**.

## Prinsip Data Jujur

- Aplikasi produksi **tidak membawa data mock, seed produk palsu, atau angka acak**.
- Saat katalog kosong, halaman menampilkan status jujur **"Belum ada data"**.
- Seluruh metrik berasal dari impor CSV/XLSX admin, input manual, atau hasil ekstraksi halaman nyata yang tidak diblokir.

## Arsitektur Produksi

- **Autentikasi**: Firebase Authentication (Google Sign-In + Email/Password dengan verifikasi email wajib).
  - Server memverifikasi Firebase ID token dengan `firebase-admin` (`checkRevoked: true`) pada setiap API route.
  - Admin ditentukan exclusively dari env `ADMIN_EMAIL` (harus `email_verified == true`).
  - Member baru mengaktifkan akses dengan Secret Key `CAT-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX` yang diikat 1:1 ke `uid` lewat transaksi Firestore (`scrypt` hash, `HMAC` fingerprint, vault `AES-256-GCM`).
- **Penyimpanan**: Cloud Firestore (16 koleksi + subkoleksi `users/{uid}/{collections,savedItems,history}` dan `imports/{id}/rows`).
- **Gambar/Thumbnail**: Google Cloud Storage (`@google-cloud/storage`) melalui route terautentikasi `/api/thumbs/[key]` dan `/api/admin/thumbnails`.
- **Realtime**: Listener Firestore `onSnapshot` di server yang diteruskan via `/api/sync/stream` (SSE), aman multi-instance dengan heartbeat 20 detik, auto-reconnect, dan pemutusan sesi instan saat lisensi dicabut.
- **Security Rules**: `firestore.rules` dan `storage.rules` default-deny (dilint dengan `@firebase/eslint-plugin-security-rules`), dilengkapi `firebase-blueprint.json`, `security_spec.md`, dan `firestore.rules.test.ts`.

## Persiapan Manual (Wajib di Cloud / Firebase Console)

1. **Aktifkan Firebase Auth Providers**: Di Firebase Console -> Authentication -> Sign-in method, aktifkan **Google** dan **Email/Password**.
2. **Authorized Domains**: Tambahkan domain hosting Anda (dev/preview/produksi) ke Authentication -> Settings -> Authorized domains.
3. **IAM Service Account Runtime**: Pastikan service account runtime memiliki izin minimal:
   - `roles/datastore.user` (baca/tulis Firestore)
   - `roles/firebaseauth.viewer` (verifikasi token dicabut / `checkRevoked`)
   - Izin baca/tulis objek pada bucket GCS thumbnail (`roles/storage.objectAdmin` scoped ke bucket).
   - Untuk environment preview AI Studio, service account runtime-nya adalah `ais-sandbox@ais-asia-east1-56c8aabd61df443.iam.gserviceaccount.com`.
4. **Cloud Billing & Storage Bucket**: Pastikan billing aktif dan isi `KATALIS_GCS_BUCKET` serta `KATALIS_THUMB_DRIVER=gcs`.
5. **Secrets / Environment Variables**: Set variabel di `.env.example` (`ADMIN_EMAIL`, `KEY_VAULT_SECRET` min. 32 karakter acak, `KATALIS_GCS_BUCKET`, `MAX_DAILY_PRODUCT_REQUESTS`, `KATALIS_DISABLE_BROWSER_RENDER=true`).
6. **Deploy Composite Indexes**: Jalankan `firebase deploy --only firestore:indexes` menggunakan `firestore.indexes.json`.
7. **Review & Hardening Rules**: Tinjau `firestore.rules` dan `storage.rules` sebelum go-live produksi.

## Migrasi Data Lama (Idempoten)

Jika memiliki file ekspor JSON lama (`.data/store.json`):

```bash
npx tsx scripts/migrate-to-firestore.ts .data/store.json
```

Skrip menggunakan `merge: true` dan batch maksimal 400 dokumen sehingga aman dijalankan berulang kali.

## Pengembangan & Pengujian

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

Endpoint kesehatan sistem tersedia di `GET /api/health`.
