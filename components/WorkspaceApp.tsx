'use client';

import dynamic from 'next/dynamic';
import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged, signOut as firebaseSignOut, type User } from 'firebase/auth';
import { getFirebaseClientAuth } from '@/lib/firebase-client';
import type { SessionUser } from '@/lib/types';
import { ErrorBoundary } from './ErrorBoundary';
import { FrontLoginLanding } from './FrontLoginLanding';
import { ProductDetailModal } from './ProductDetailModal';
import { SaveToCollectionModal } from './SaveToCollectionModal';
import { Sidebar } from './Sidebar';
import { VideoDetailModal } from './VideoDetailModal';
import { WorkspaceTopBar } from './WorkspaceTopBar';
import { WorkspaceProvider, useWorkspace } from './WorkspaceProvider';
import { MobileToolsStrip } from './ui/WorkspaceUI';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { KeywordVolumePage } from './pages/KeywordVolumePage';
import { ProductKeywordVolumePage } from './pages/ProductKeywordVolumePage';
import { ProductViewPage } from './pages/ProductViewPage';
import { RequestProductPage } from './pages/RequestProductPage';
import { SavedCollectionPage } from './pages/SavedCollectionPage';
import { TrendingContentPage } from './pages/TrendingContentPage';
import { TrendingProductsPage } from './pages/TrendingProductsPage';

const loading = () => (
  <p className="p-8 text-center text-sm text-on-surface-muted">Memuat…</p>
);
const AdminDashboard = dynamic(
  () => import('./AdminDashboard').then((m) => m.AdminDashboard),
  { loading }
);
const TikTokToolsPage = dynamic(
  () => import('./pages/TikTokToolsPage').then((m) => m.TikTokToolsPage),
  { loading }
);

function WorkspaceContent() {
  const { activePage } = useWorkspace();

  const renderPage = () => {
    switch (activePage) {
      case 'home':
        return <HomePage />;
      case 'trending-content':
        return <TrendingContentPage />;
      case 'trending-products':
        return <TrendingProductsPage />;
      case 'keyword-volume':
        return <KeywordVolumePage />;
      case 'product-keyword-volume':
        return <ProductKeywordVolumePage />;
      case 'request-product':
        return <RequestProductPage />;
      case 'product-view':
        return <ProductViewPage />;
      case 'tiktok-tools':
        return <TikTokToolsPage />;
      case 'saved-collection':
        return <SavedCollectionPage />;
      case 'history':
        return <HistoryPage />;
      default:
        return <HomePage />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-canvas text-on-canvas">
      <Sidebar />

      <div className="flex-1 min-w-0 flex flex-col">
        <WorkspaceTopBar />
        <MobileToolsStrip />
        <main className="flex-1 min-w-0 px-4 pb-12 pt-5 sm:px-6 lg:px-8">
          <ErrorBoundary title="Terjadi gangguan pada halaman ini">
            <div key={activePage}>{renderPage()}</div>
          </ErrorBoundary>
        </main>
      </div>

      <VideoDetailModal />
      <ProductDetailModal />
      <SaveToCollectionModal />
    </div>
  );
}

export function WorkspaceApp() {
  const [initializing, setInitializing] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [pendingFbUser, setPendingFbUser] = useState<User | null>(null);
  const [pendingStep, setPendingStep] = useState<'login' | 'verify_email' | 'activate_license'>('login');
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'workspace' | 'admin'>('workspace');
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Sinkronisasi status Firebase Auth saat halaman dibuka/di-refresh
  useEffect(() => {
    let active = true;
    const auth = getFirebaseClientAuth();

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        setAuthToken(null);
        setSessionUser(null);
        setPendingFbUser(null);
        setPendingStep('login');
        setInitializing(false);
        return;
      }

      try {
        const token = await fbUser.getIdToken();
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

        if (!active) return;
        if (res.ok && payload?.ok && payload.user) {
          setAuthToken(token);
          setSessionUser(payload.user);
          setPendingFbUser(null);
          setPendingStep('login');
          setPendingError(null);
          setViewMode(payload.user.role === 'admin' ? 'admin' : 'workspace');
        } else {
          setAuthToken(null);
          setSessionUser(null);
          setPendingFbUser(fbUser);
          if (payload?.code === 'EMAIL_NOT_VERIFIED') {
            setPendingStep('verify_email');
            setPendingError(null);
          } else if (
            payload?.code === 'LICENSE_REQUIRED' ||
            payload?.code === 'USER_DELETED' ||
            payload?.code === 'ACCESS_EXPIRED' ||
            payload?.code === 'USER_REVOKED' ||
            payload?.code === 'TOKEN_VERSION_MISMATCH'
          ) {
            setPendingStep('activate_license');
            setPendingError(payload?.code === 'LICENSE_REQUIRED' ? null : payload?.error ?? null);
          } else {
            setPendingStep('login');
            setPendingError(payload?.error ?? null);
          }
        }
      } catch {
        if (active) {
          setPendingFbUser(fbUser);
          setPendingStep('login');
          setPendingError('Gagal memverifikasi sesi ke server.');
        }
      } finally {
        if (active) setInitializing(false);
      }
    });

    // Jaga Bearer ID token di memori selalu segar saat Firebase me-refresh token otomatis
    const unsubToken = onIdTokenChanged(auth, async (fbUser) => {
      if (!active || !fbUser) return;
      try {
        const freshToken = await fbUser.getIdToken();
        if (active) {
          setAuthToken((prev) => (prev ? freshToken : prev));
        }
      } catch {
        // ignore transient refresh error
      }
    });

    return () => {
      active = false;
      unsubAuth();
      unsubToken();
    };
  }, []);

  const handleAuthenticated = useCallback((token: string, user: SessionUser) => {
    setAuthToken(token);
    setSessionUser(user);
    setPendingFbUser(null);
    setPendingStep('login');
    setPendingError(null);
    setAuthNotice(null);
    setViewMode(user.role === 'admin' ? 'admin' : 'workspace');
  }, []);

  const handleLogout = useCallback(() => {
    setAuthToken(null);
    setSessionUser(null);
    setPendingFbUser(null);
    setPendingStep('login');
    setPendingError(null);
    setAuthNotice(null);
    setViewMode('workspace');
    void firebaseSignOut(getFirebaseClientAuth()).catch(() => {});
  }, []);

  const handleSessionInvalidated = useCallback((reason: string) => {
    setAuthToken(null);
    setSessionUser(null);
    setAuthNotice(reason);
    setViewMode('workspace');
    void firebaseSignOut(getFirebaseClientAuth()).catch(() => {});
  }, []);

  if (initializing) {
    return (
      <div className="min-h-screen w-full bg-canvas text-on-canvas flex items-center justify-center">
        <p className="text-sm text-on-surface-muted">Memeriksa sesi akun…</p>
      </div>
    );
  }

  if (!authToken || !sessionUser) {
    return (
      <FrontLoginLanding
        authNotice={authNotice}
        initialFirebaseUser={pendingFbUser}
        initialStep={pendingStep}
        initialError={pendingError}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (sessionUser.role === 'admin' && viewMode === 'admin') {
    return (
      <ErrorBoundary title="Admin Studio mengalami gangguan">
        <AdminDashboard
          authToken={authToken}
          onOpenUserWorkspace={() => setViewMode('workspace')}
          onLogout={handleLogout}
          onSessionInvalidated={handleSessionInvalidated}
        />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary title="Workspace mengalami gangguan">
      <WorkspaceProvider
        authToken={authToken}
        sessionUser={sessionUser}
        onLogout={handleLogout}
        onSessionInvalidated={handleSessionInvalidated}
        onOpenAdmin={
          sessionUser.role === 'admin' ? () => setViewMode('admin') : undefined
        }
      >
        <WorkspaceContent />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
