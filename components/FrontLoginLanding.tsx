'use client';

import dynamic from 'next/dynamic';
import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Bookmark,
  CheckCircle2,
  ClipboardList,
  Crosshair,
  Flame,
  Info,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
  ScanSearch,
  ShoppingBag,
  ShieldCheck,
  TrendingUp,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { createGoogleAuthProvider, getFirebaseClientAuth } from '@/lib/firebase-client';
import type { SessionUser } from '@/lib/types';
import { LarisDataLogo } from './LarisDataLogo';
import { ThemeToggle } from './ThemeToggle';

// three.js berat: dimuat setelah halaman tampil.
const CatalystGlobeCanvas = dynamic(
  () => import('./CatalystGlobeCanvas').then((m) => m.CatalystGlobeCanvas),
  { ssr: false }
);

interface FrontLoginLandingProps {
  authNotice: string | null;
  initialFirebaseUser?: User | null;
  initialStep?: 'login' | 'verify_email' | 'activate_license';
  initialError?: string | null;
  onAuthenticated: (token: string, user: SessionUser) => void;
}

const CAPABILITY_TICKER = [
  { name: 'Impor Massal CSV/XLSX', meta: 'Preview & mapping sebelum commit' },
  { name: 'Sinkron Realtime SSE', meta: 'Update otomatis lintas perangkat' },
  { name: 'Koleksi & Riwayat Cloud', meta: 'Tersimpan aman per akun' },
  { name: 'Aktivasi Lisensi 1:1', meta: 'Terikat unik ke akun terverifikasi' },
  { name: 'Audit & Backup v2', meta: 'Ekspor & pulihkan data kapan saja' },
];

const ECOSYSTEM = [
  {
    icon: Flame,
    title: 'Konten Trending',
    desc: 'Kelola dan saring arsip video viral lengkap dengan kategori, subkategori, top sales, dan filter periode tanggal.',
  },
  {
    icon: ShoppingBag,
    title: 'Produk Trending',
    desc: 'Saring produk berdasarkan rentang komisi, harga, terjual, dan GMV dari data impor maupun input manual tim Anda.',
  },
  {
    icon: BarChart3,
    title: 'Keyword Volume',
    desc: 'Pantau kata kunci bervolume tinggi, kompetisi rendah, dan jam tayang dari dataset riset yang Anda kelola sendiri.',
  },
  {
    icon: Crosshair,
    title: 'Keyword per Produk',
    desc: 'Kelompokkan kata kunci spesifik per produk untuk membantu perencanaan skrip dan optimasi pencarian.',
  },
  {
    icon: ScanSearch,
    title: 'Produk View & TikTok Tools',
    desc: 'Lihat ringkasan produk terimpor, ekstraksi tautan produk nyata, unduh media, dan utilitas transkrip/SRT.',
  },
  {
    icon: Bookmark,
    title: 'Koleksi, Riwayat & Request',
    desc: 'Simpan temuan ke koleksi cloud lintas perangkat, lacak riwayat riset, dan ajukan request dengan kuota harian.',
  },
];

function mapFirebaseError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Jendela login Google ditutup sebelum selesai.';
    case 'auth/cancelled-popup-request':
      return 'Permintaan login sebelumnya dibatalkan. Silakan coba lagi.';
    case 'auth/popup-blocked':
      return 'Popup login diblokir oleh browser. Izinkan popup untuk situs ini.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi tidak cocok.';
    case 'auth/email-already-in-use':
      return 'Email ini sudah terdaftar. Silakan masuk atau gunakan email lain.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 8 karakter.';
    case 'auth/invalid-email':
      return 'Format email tidak valid.';
    case 'auth/operation-not-allowed':
      return 'Metode login Email/Password belum diaktifkan di Firebase Console.';
    case 'auth/unauthorized-domain':
      return 'Domain aplikasi ini belum ditambahkan ke Authorized Domains di Firebase Console.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login. Tunggu sebentar lalu coba lagi.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Gagal masuk. Periksa koneksi internet dan coba lagi.';
  }
}

export function FrontLoginLanding({
  authNotice,
  initialFirebaseUser = null,
  initialStep = 'login',
  initialError = null,
  onAuthenticated,
}: FrontLoginLandingProps) {
  const [view, setView] = useState<'landing' | 'login'>(
    authNotice || initialStep !== 'login' || initialError ? 'login' : 'landing'
  );

  return (
    <div className="relative min-h-screen w-full bg-canvas text-on-canvas">
      {view === 'login' ? (
        <FirebaseWorkspaceLogin
          key={`${initialStep}:${initialFirebaseUser?.uid ?? ''}:${initialError ?? ''}`}
          authNotice={authNotice}
          initialFirebaseUser={initialFirebaseUser}
          initialStep={initialStep}
          initialError={initialError}
          onAuthenticated={onAuthenticated}
          onBack={() => setView('landing')}
        />
      ) : (
        <LandingView onOpenLogin={() => setView('login')} />
      )}
    </div>
  );
}

/* ================================ LANDING ================================ */

function LandingView({ onOpenLogin }: { onOpenLogin: () => void }) {
  return (
    <div className="relative overflow-hidden">
      <CatalystGlobeCanvas />

      {/* Minimal Header */}
      <header className="relative z-20 px-6 sm:px-10 h-16 flex items-center justify-between max-w-[1200px] w-full mx-auto">
        <a
          href="#top"
          className="inline-flex items-center gap-2 text-on-canvas"
          aria-label="LarisData"
        >
          <LarisDataLogo size="sm" />
        </a>
        <nav className="hidden md:flex items-center gap-6 text-[12px] font-medium text-on-surface-muted">
          <a href="#fitur" className="hover:text-on-surface transition-colors">
            Fitur Riset
          </a>
          <a href="#akses" className="hover:text-on-surface transition-colors">
            Akses Privat
          </a>
          <a href="#arsitektur" className="hover:text-on-surface transition-colors">
            Sumber Data
          </a>
        </nav>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <button
            type="button"
            onClick={onOpenLogin}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-on-primary text-[13px] font-semibold hover:opacity-90 transition-opacity cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden />
            Masuk ke Workspace
          </button>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* Hero */}
        <section className="px-6 sm:px-10 pt-14 pb-16 max-w-[1200px] w-full mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-7 space-y-6">
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-promo/30 bg-promo-container text-promo text-[11px] font-semibold">
                <span className="ld-live-dot inline-block h-1.5 w-1.5 rounded-full bg-promo" aria-hidden />
                Platform Riset TikTok Shop Affiliate Indonesia
              </span>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.08] max-w-[560px] text-balance">
                Kelola Riset Produk &amp; Konten <span className="text-promo">Tanpa Data Palsu</span>{' '}
                dalam Satu Workspace.
              </h1>
              <p className="max-w-[460px] text-[15px] leading-relaxed text-on-surface-muted">
                Impor katalog nyata via CSV/XLSX atau input manual, sinkronisasi otomatis ke semua
                perangkat member, simpan koleksi pribadi di cloud, dan kelola akses dengan lisensi terverifikasi.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-primary text-on-primary text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden />
                  Masuk / Aktivasi Lisensi
                </button>
                <a
                  href="#fitur"
                  className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-surface-elevated text-on-surface border border-border-subtle text-sm font-medium hover:bg-surface-hover transition-colors"
                >
                  Lihat Modul Riset
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </a>
              </div>
            </div>

            {/* Honest Architecture Overview Panel */}
            <div className="lg:col-span-5" id="arsitektur">
              <div className="relative rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-on-surface-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-promo" aria-hidden />
                    PRINSIP DATA NYATA
                  </span>
                  <TrendingUp className="h-3.5 w-3.5 text-promo" aria-hidden />
                </div>
                <div className="rounded-lg bg-promo-container border border-promo/30 p-3 space-y-1.5">
                  <p className="text-[10px] font-semibold text-promo">Sumber Data Transparan</p>
                  <p className="text-[13px] font-semibold text-on-surface leading-snug">
                    Hanya data hasil impor admin, input manual, dan ekstraksi resmi yang ditampilkan.
                  </p>
                  <p className="text-[11px] text-on-promo-container/90 leading-relaxed">
                    Saat katalog kosong, workspace menampilkan status jujur &ldquo;Belum ada data&rdquo; tanpa angka rekaan.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg bg-surface-elevated border border-border-subtle p-3 space-y-1">
                    <p className="text-[9px] text-on-surface-muted uppercase tracking-wider">Autentikasi</p>
                    <p className="text-[13px] font-bold text-on-surface">Firebase Auth</p>
                    <p className="text-[10px] text-on-surface-muted">Google + Email terverifikasi</p>
                  </div>
                  <div className="rounded-lg bg-surface-elevated border border-border-subtle p-3 space-y-1">
                    <p className="text-[9px] text-on-surface-muted uppercase tracking-wider">Sinkronisasi</p>
                    <p className="text-[13px] font-bold text-on-surface">Realtime SSE</p>
                    <p className="text-[10px] text-on-surface-muted">Firestore multi-instance</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Ticker */}
        <section aria-hidden className="border-y border-border-subtle bg-sidebar py-3 overflow-hidden">
          <div className="flex items-center gap-3 px-6 sm:px-10 max-w-[1200px] mx-auto">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-promo shrink-0">
              <Zap className="h-3.5 w-3.5" aria-hidden />
              Kesiapan Produksi
            </span>
            <div className="relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
              <div className="ld-marquee flex w-max items-center gap-2.5">
                {[...CAPABILITY_TICKER, ...CAPABILITY_TICKER].map((it, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-[11px] text-on-surface"
                  >
                    <Zap className="h-3 w-3 text-promo" aria-hidden />
                    {it.name}
                    <span className="text-on-surface-muted">· {it.meta}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Ekosistem Tools */}
        <section id="fitur" className="px-6 sm:px-10 py-16 max-w-[1200px] w-full mx-auto">
          <div className="max-w-[560px] space-y-2 mb-8">
            <h2 className="text-2xl sm:text-[28px] font-bold tracking-tight text-on-canvas">
              Ekosistem Tools
            </h2>
            <p className="text-[15px] text-on-surface-muted">
              Setiap modul riset terhubung langsung dengan katalog cloud dan panel Admin Studio
              untuk alur kerja tim affiliate yang cepat dan konsisten.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {ECOSYSTEM.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="rounded-xl border border-border-subtle bg-surface p-5 space-y-3 hover:bg-surface-elevated transition-colors"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-promo-container text-promo">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <h3 className="text-[15px] font-semibold text-on-surface">{f.title}</h3>
                  <p className="text-[13px] leading-relaxed text-on-surface-muted">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Akses Privat */}
        <section id="akses" className="px-6 sm:px-10 pb-16 max-w-[1200px] mx-auto">
          <div className="rounded-2xl border border-promo/30 bg-promo-container px-6 sm:px-12 py-12 text-center space-y-5">
            <h2 className="text-2xl sm:text-[28px] font-bold tracking-tight text-on-promo-container">
              Akses Privat dengan Akun Terverifikasi &amp; Lisensi
            </h2>
            <p className="max-w-[520px] mx-auto text-sm leading-relaxed text-on-promo-container/85">
              Masuk dengan Google atau Email/Password terverifikasi. Member baru cukup memasukkan
              Secret Key aktif dari Admin satu kali untuk mengikat lisensi ke akun Anda.
            </p>
            <button
              type="button"
              onClick={onOpenLogin}
              className="inline-flex items-center gap-2 h-11 px-6 rounded-lg bg-promo text-on-promo text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden />
              Masuk ke Workspace
            </button>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-border-subtle px-6 sm:px-10 py-8">
        <div className="max-w-[1200px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <LarisDataLogo size="sm" />
          </div>
          <p className="text-[11px] text-on-surface-muted">
            © 2026 LarisData. Platform Riset TikTok Shop Indonesia.
          </p>
          <div className="flex items-center gap-4 text-[11px] text-on-surface-muted">
            <ClipboardList className="h-3.5 w-3.5" aria-hidden />
            <Wrench className="h-3.5 w-3.5" aria-hidden />
          </div>
        </div>
      </footer>
    </div>
  );
}

/* ================================= LOGIN (FIREBASE AUTH) ================================= */

function FirebaseWorkspaceLogin({
  authNotice,
  initialFirebaseUser,
  initialStep,
  initialError,
  onAuthenticated,
  onBack,
}: {
  authNotice: string | null;
  initialFirebaseUser: User | null;
  initialStep: 'login' | 'verify_email' | 'activate_license';
  initialError: string | null;
  onAuthenticated: (token: string, user: SessionUser) => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState<'login' | 'verify_email' | 'activate_license'>(initialStep);
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [activeFbUser, setActiveFbUser] = useState<User | null>(initialFirebaseUser);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [secretKey, setSecretKey] = useState('');

  const [loading, setLoading] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);

  const verifyWithBackend = async (fbUser: User, forceRefresh = false) => {
    const token = await fbUser.getIdToken(forceRefresh);
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      code?: string;
      error?: string;
      user?: SessionUser;
    } | null;

    if (res.ok && payload?.ok && payload.user) {
      onAuthenticated(token, payload.user);
      return;
    }

    setActiveFbUser(fbUser);
    if (payload?.code === 'EMAIL_NOT_VERIFIED') {
      setStep('verify_email');
      setErrorMsg(null);
      setInfoMsg('Tautan verifikasi telah dikirim ke email Anda. Klik tautan tersebut lalu tekan Cek Ulang.');
      return;
    }

    if (
      payload?.code === 'LICENSE_REQUIRED' ||
      payload?.code === 'USER_DELETED' ||
      payload?.code === 'ACCESS_EXPIRED' ||
      payload?.code === 'USER_REVOKED' ||
      payload?.code === 'TOKEN_VERSION_MISMATCH'
    ) {
      setStep('activate_license');
      setErrorMsg(payload?.code === 'LICENSE_REQUIRED' ? null : payload?.error ?? null);
      return;
    }

    setErrorMsg(payload?.error ?? 'Akses belum dapat diverifikasi. Silakan coba lagi.');
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const auth = getFirebaseClientAuth();
      const cred = await signInWithPopup(auth, createGoogleAuthProvider());
      await verifyWithBackend(cred.user, true);
    } catch (err) {
      setErrorMsg(mapFirebaseError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Masukkan email dan kata sandi.');
      return;
    }
    if (authTab === 'signup' && password.length < 8) {
      setErrorMsg('Kata sandi minimal 8 karakter.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const auth = getFirebaseClientAuth();
      if (authTab === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() });
        }
        await sendEmailVerification(cred.user);
        setActiveFbUser(cred.user);
        setStep('verify_email');
        setInfoMsg(`Email verifikasi telah dikirim ke ${trimmedEmail}. Periksa kotak masuk atau spam Anda.`);
      } else {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        await verifyWithBackend(cred.user, true);
      }
    } catch (err) {
      setErrorMsg(mapFirebaseError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!activeFbUser) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await sendEmailVerification(activeFbUser);
      setInfoMsg('Email verifikasi baru telah dikirim. Periksa kotak masuk Anda.');
    } catch (err) {
      setErrorMsg(mapFirebaseError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!activeFbUser) return;
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await activeFbUser.reload();
      const refreshed = getFirebaseClientAuth().currentUser ?? activeFbUser;
      if (!refreshed.emailVerified) {
        setErrorMsg('Email Anda masih belum terverifikasi. Pastikan Anda sudah mengklik tautan di email.');
        return;
      }
      await verifyWithBackend(refreshed, true);
    } catch (err) {
      setErrorMsg(mapFirebaseError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleActivateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedKey = secretKey.trim();
    if (cleanedKey.length < 16) {
      setErrorMsg('Masukkan Secret Key lengkap dari Admin (contoh: CAT-XXXXXXXX-XXXXXXXX-...).');
      return;
    }
    const fbUser = activeFbUser ?? getFirebaseClientAuth().currentUser;
    if (!fbUser) {
      setStep('login');
      setErrorMsg('Sesi akun tidak ditemukan. Silakan masuk kembali.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const token = await fbUser.getIdToken(true);
      const res = await fetch('/api/auth/activate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ secretKey: cleanedKey }),
      });
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        user?: SessionUser;
      } | null;

      if (!res.ok || !payload?.ok || !payload.user) {
        setErrorMsg(payload?.error ?? 'Gagal mengaktifkan lisensi.');
        return;
      }

      onAuthenticated(token, payload.user);
    } catch {
      setErrorMsg('Gangguan koneksi saat mengaktifkan lisensi.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasteKey = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setSecretKey(text.trim());
        setErrorMsg(null);
      }
    } catch {
      setErrorMsg('Clipboard tidak dapat diakses. Tempel manual dengan Ctrl+V.');
    }
  };

  const handleSwitchAccount = async () => {
    setLoading(true);
    try {
      await firebaseSignOut(getFirebaseClientAuth());
      setActiveFbUser(null);
      setStep('login');
      setSecretKey('');
      setErrorMsg(null);
      setInfoMsg(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col">
      <div aria-hidden className="fixed inset-0 pointer-events-none overflow-hidden -z-10">
        <div
          className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[560px] h-[360px] rounded-full opacity-15 blur-3xl"
          style={{ background: 'radial-gradient(circle, #F4A261 0%, transparent 70%)' }}
        />
      </div>

      <header className="px-6 sm:px-10 h-16 flex items-center justify-between max-w-[1200px] w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-on-canvas cursor-pointer"
          aria-label="Kembali ke halaman depan"
        >
          <LarisDataLogo size="sm" />
        </button>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <button
            type="button"
            onClick={onBack}
            className="text-[12px] font-medium text-on-surface-muted hover:text-on-surface inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ArrowRight className="h-3.5 w-3.5 rotate-180" aria-hidden />
            <span className="hidden sm:inline">Kembali ke Halaman Depan</span>
            <span className="sm:hidden">Kembali</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-10">
        <section className="w-full max-w-[440px] flex flex-col items-center gap-5">
          <div className="ld-key-emblem" aria-hidden>
            <div className="ld-key-card w-16 h-16 rounded-xl bg-promo-container border border-promo/40 flex items-center justify-center text-promo shadow-2xl">
              {step === 'verify_email' ? (
                <MailCheck className="h-7 w-7" />
              ) : step === 'activate_license' ? (
                <KeyRound className="h-7 w-7" />
              ) : (
                <ShieldCheck className="h-7 w-7" />
              )}
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="w-full bg-surface border border-border-subtle rounded-xl p-6 flex flex-col gap-4"
          >
            <div className="text-center flex flex-col gap-1">
              <h1 className="text-[24px] font-bold tracking-tight text-on-surface">
                {step === 'verify_email'
                  ? 'Verifikasi Email'
                  : step === 'activate_license'
                    ? 'Aktivasi Lisensi'
                    : 'Akses Workspace'}
              </h1>
              <p className="text-[13px] text-on-surface-muted leading-relaxed">
                {step === 'verify_email'
                  ? `Konfirmasi kepemilikan email ${activeFbUser?.email ?? ''} sebelum melanjutkan.`
                  : step === 'activate_license'
                    ? `Akun ${activeFbUser?.email ?? ''} belum terhubung dengan lisensi aktif. Masukkan Secret Key dari Admin.`
                    : 'Masuk menggunakan Google atau Email/Password terverifikasi.'}
              </p>
            </div>

            {authNotice && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/15 px-3.5 py-2.5 text-xs text-warning"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{authNotice}</span>
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-promo/30 bg-promo-container px-3.5 py-2.5 text-xs text-on-promo-container"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-promo" />
                <span className="leading-relaxed">{infoMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-error/35 bg-error/15 px-3.5 py-2.5 text-xs text-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMsg}</span>
              </div>
            )}

            {step === 'login' && (
              <>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="w-full min-h-11 px-4 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface text-[13px] font-semibold hover:bg-surface-hover transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-promo" aria-hidden />
                  )}
                  <span>Lanjutkan dengan Google</span>
                </button>

                <div className="flex items-center gap-3 text-[11px] text-on-surface-muted">
                  <span className="flex-1 h-px bg-border-subtle" />
                  <span>atau email</span>
                  <span className="flex-1 h-px bg-border-subtle" />
                </div>

                <div className="grid grid-cols-2 gap-1 rounded-lg bg-canvas p-1 border border-border-subtle">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('signin');
                      setErrorMsg(null);
                    }}
                    className={`h-8 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      authTab === 'signin'
                        ? 'bg-surface text-on-surface shadow-sm'
                        : 'text-on-surface-muted hover:text-on-surface'
                    }`}
                  >
                    Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('signup');
                      setErrorMsg(null);
                    }}
                    className={`h-8 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      authTab === 'signup'
                        ? 'bg-surface text-on-surface shadow-sm'
                        : 'text-on-surface-muted hover:text-on-surface'
                    }`}
                  >
                    Daftar Akun
                  </button>
                </div>

                <form onSubmit={handleEmailAuth} className="flex flex-col gap-3" noValidate>
                  {authTab === 'signup' && (
                    <div className="flex flex-col gap-1">
                      <label htmlFor="ld-name" className="text-[12px] font-medium text-on-surface">
                        Nama Lengkap
                      </label>
                      <input
                        id="ld-name"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        disabled={loading}
                        placeholder="Nama Anda"
                        className="w-full h-10 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface focus:outline-none focus:border-promo"
                      />
                    </div>
                  )}

                  <div className="flex flex-col gap-1">
                    <label htmlFor="ld-email" className="text-[12px] font-medium text-on-surface">
                      Email
                    </label>
                    <input
                      id="ld-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      disabled={loading}
                      placeholder="nama@email.com"
                      className="w-full h-10 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface focus:outline-none focus:border-promo"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor="ld-password" className="text-[12px] font-medium text-on-surface">
                      Kata Sandi
                    </label>
                    <input
                      id="ld-password"
                      type="password"
                      autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      disabled={loading}
                      placeholder={authTab === 'signup' ? 'Minimal 8 karakter' : '••••••••'}
                      className="w-full h-10 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface focus:outline-none focus:border-promo"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-11 px-4 rounded-lg bg-primary text-on-primary text-[13px] font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        <span>Memproses...</span>
                      </>
                    ) : (
                      <>
                        <span>{authTab === 'signup' ? 'Daftar & Kirim Verifikasi' : 'Masuk dengan Email'}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden />
                      </>
                    )}
                  </button>
                </form>
              </>
            )}

            {step === 'verify_email' && (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={handleCheckVerified}
                  disabled={loading}
                  className="w-full min-h-11 px-4 rounded-lg bg-primary text-on-primary text-[13px] font-semibold hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <RefreshCw className="h-4 w-4" aria-hidden />
                  )}
                  <span>Saya Sudah Verifikasi (Cek Ulang)</span>
                </button>
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={loading}
                  className="w-full h-10 px-4 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface text-xs font-medium hover:bg-surface-hover cursor-pointer"
                >
                  Kirim Ulang Email Verifikasi
                </button>
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-1.5 text-xs text-on-surface-muted hover:text-on-surface cursor-pointer pt-1"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden />
                  Ganti akun
                </button>
              </div>
            )}

            {step === 'activate_license' && (
              <form onSubmit={handleActivateLicense} className="flex flex-col gap-3" noValidate>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="ld-license-key"
                      className="text-[12px] font-medium text-on-surface"
                    >
                      Secret Key Lisensi
                    </label>
                    <button
                      type="button"
                      onClick={handlePasteKey}
                      className="text-[10px] font-medium text-promo hover:underline cursor-pointer"
                    >
                      Tempel dari clipboard
                    </button>
                  </div>
                  <input
                    id="ld-license-key"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={secretKey}
                    onChange={(e) => {
                      setSecretKey(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    disabled={loading}
                    placeholder="CAT-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX"
                    className="w-full h-11 px-3 rounded-lg bg-canvas border border-border-subtle font-mono text-[13px] text-on-surface placeholder:text-on-surface-muted/60 focus:outline-none focus:border-promo"
                  />
                  <p className="text-[10px] text-on-surface-muted">
                    Satu lisensi hanya dapat diikat ke satu akun Firebase terverifikasi.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-11 px-4 rounded-lg bg-primary text-on-primary text-[13px] font-semibold hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      <span>Mengaktifkan...</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-4 w-4" aria-hidden />
                      <span>Aktifkan Akses Lisensi</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-1.5 text-xs text-on-surface-muted hover:text-on-surface cursor-pointer pt-1"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden />
                  Keluar &amp; ganti akun
                </button>
              </form>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-on-surface-muted pt-1">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Akses dikelola oleh administrator via Firebase Authentication.</span>
            </div>
          </motion.div>
        </section>
      </main>
    </div>
  );
}
