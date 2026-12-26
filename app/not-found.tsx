import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-canvas p-6 text-center text-on-canvas">
      <div className="max-w-md space-y-4">
        <h1 className="text-3xl font-bold tracking-tight text-promo">404</h1>
        <h2 className="text-xl font-semibold">Halaman Tidak Ditemukan</h2>
        <p className="text-sm text-on-surface-muted">
          Halaman yang Anda tuju di platform Catalyst tidak ditemukan atau telah dipindahkan.
        </p>
        <Link
          href="/"
          className="inline-block rounded-lg bg-primary px-5 py-2.5 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
        >
          Kembali ke Beranda
        </Link>
      </div>
    </main>
  );
}
