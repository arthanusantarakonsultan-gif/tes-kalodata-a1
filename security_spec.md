# Security Specification — LarisData Firestore & API

## 1. Data Invariants

1. **Zero-Trust Server Boundary**: Seluruh mutasi katalog (`categories`, `videos`, `products`, `keywords`, `productViews`), lisensi (`licenses`, `keyFingerprints`), sistem (`system`), impor (`mappingProfiles`, `imports`, `importHistory`), audit (`syncLogs`), kuota (`productRequests`), `idempotency`, dan `rateLimits` WAJIB melalui Next.js API Route dengan `firebase-admin` (verifikasi ID token `checkRevoked: true`, `email_verified == true`, status lisensi aktif, masa aktif belum berakhir, dan `tokenVersion` cocok). Akses langsung client SDK ke koleksi tersebut ditolak default-deny.
2. **Isolasi Tenant (`users/{userId}`)**: Pengguna terautentikasi hanya boleh membaca dokumen profil miliknya sendiri (`userId == request.auth.uid`) dan tidak pernah bisa menulis `role`, `licenseId`, atau `tokenVersion`.
3. **Koleksi & Riwayat Pribadi**: Subkoleksi `collections`, `savedItems`, dan `history` di bawah `users/{userId}` hanya bisa diakses pemilik dengan `email_verified == true` dan dokumen induk `users/{userId}` harus ada (Master Gate).
4. **Satu Lisensi = Satu UID**: Aktivasi Secret Key `CAT-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX` diikat atomik dalam transaksi Firestore (`activateLicenseForUid`) dan menolak pengikatan ulang ke `uid` berbeda (`409`).
5. **No Passwordless / Empty-Hash Bypass**: `authenticateUnifiedIdentifierAsync` wajib menolak login berbasis email/HP saja maupun akun tanpa `secretKeyHash` valid.
6. **Admin Strictness**: Role admin hanya diberikan kepada email terverifikasi yang cocok dengan env `ADMIN_EMAIL`. Tidak ada `DEFAULT_ADMIN_EMAIL` atau `ADMIN_SECRET_KEY`.
7. **Media Protection**: Cloud Storage Rules default-deny; seluruh upload dan unduhan thumbnail melalui `/api/admin/thumbnails` dan `/api/thumbs/[key]` yang terautentikasi.

## 2. The "Dirty Dozen" Attack Payloads (Wajib `PERMISSION_DENIED`)

1. **Unauthenticated read on `users/alice`**: `{ op: "get", auth: null, path: "users/alice" }` -> `PERMISSION_DENIED`
2. **Cross-tenant read on `users/bob` by `alice`**: `{ op: "get", auth: "alice", path: "users/bob" }` -> `PERMISSION_DENIED`
3. **Self-promotion write on `users/alice`**: `{ op: "update", auth: "alice", path: "users/alice", data: { role: "admin", licenseId: "lic_fake", tokenVersion: 99 } }` -> `PERMISSION_DENIED`
4. **Unverified email reading/writing own `collections`**: `{ op: "create", auth: { uid: "alice", email_verified: false }, path: "users/alice/collections/c1", data: { id: "c1", name: "Test", createdAt: "serverTimestamp" } }` -> `PERMISSION_DENIED`
5. **Cross-tenant list on `users/bob/savedItems` by `alice`**: `{ op: "list", auth: "alice", path: "users/bob/savedItems" }` -> `PERMISSION_DENIED`
6. **Cross-tenant write on `users/bob/history/h1` by `alice`**: `{ op: "create", auth: "alice", path: "users/bob/history/h1", data: { id: "h1", activityType: "viewed_product", title: "Fake", timestamp: "serverTimestamp" } }` -> `PERMISSION_DENIED`
7. **Direct client read on `licenses/lic_1`**: `{ op: "get", auth: "alice", path: "licenses/lic_1" }` -> `PERMISSION_DENIED`
8. **Direct client read on `keyFingerprints/abc`**: `{ op: "get", auth: "alice", path: "keyFingerprints/abc" }` -> `PERMISSION_DENIED`
9. **Direct client write on `products/prod_1`**: `{ op: "create", auth: "alice", path: "products/prod_1", data: { id: "prod_1", name: "Injected" } }` -> `PERMISSION_DENIED`
10. **Shadow field injection on `users/alice/collections/c2`**: `{ op: "create", auth: "alice_verified", path: "users/alice/collections/c2", data: { id: "c2", name: "Ok", isAdmin: true, createdAt: "serverTimestamp" } }` -> `PERMISSION_DENIED`
11. **Path ID poisoning (>128 chars or invalid chars)**: `{ op: "create", auth: "alice_verified", path: "users/alice/collections/../../evil", data: { id: "bad", name: "Poison" } }` -> `PERMISSION_DENIED`
12. **Client spoofing timestamp or modifying `createdAt` on update**: `{ op: "update", auth: "alice_verified", path: "users/alice/collections/c1", data: { name: "Renamed", createdAt: "1999-01-01T00:00:00Z" } }` -> `PERMISSION_DENIED`
