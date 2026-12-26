'use client';

import React from 'react';
import {
  BarChart3,
  Bookmark,
  ClipboardList,
  Crosshair,
  History,
  Home,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScanSearch,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wrench,
  X,
  Flame,
} from 'lucide-react';
import { LarisDataLogo } from './LarisDataLogo';
import { ThemeToggle } from './ThemeToggle';
import { useWorkspace } from './WorkspaceProvider';
import type { PageId } from '@/lib/types';

interface NavSection {
  title: string;
  items: {
    id: PageId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'MAIN MENU',
    items: [{ id: 'home', label: 'Beranda', icon: Home }],
  },
  {
    title: 'RESEARCH TOOLS',
    items: [
      { id: 'trending-content', label: 'Konten Trending', icon: Flame },
      { id: 'trending-products', label: 'Produk Trending', icon: ShoppingBag },
      { id: 'keyword-volume', label: 'Keyword Volume', icon: BarChart3 },
      { id: 'product-keyword-volume', label: 'Keyword per Produk', icon: Crosshair },
      { id: 'product-view', label: 'Produk View', icon: ScanSearch },
      { id: 'tiktok-tools', label: 'TikTok Tools', icon: Wrench },
      { id: 'request-product', label: 'Request Layanan', icon: ClipboardList },
    ],
  },
  {
    title: 'WORKSPACE',
    items: [
      { id: 'saved-collection', label: 'Koleksi Tersimpan', icon: Bookmark },
      { id: 'history', label: 'Riwayat', icon: History },
    ],
  },
];

export function Sidebar() {
  const {
    activePage,
    navigateTo,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileMenuOpen,
    setMobileMenuOpen,
    savedItems,
    sessionUser,
    onLogout,
    onOpenAdmin,
  } = useWorkspace();

  const renderNavContent = (isMobile = false) => {
    const collapsed = isMobile ? false : sidebarCollapsed;

    return (
      <div className="flex h-full flex-col bg-sidebar border-r border-border-subtle select-none">
        {/* Brand Header */}
        <div
          className={`flex h-14 items-center border-b border-border-subtle shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="flex items-center text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-promo rounded-lg py-1"
            aria-label="Kembali ke Beranda LarisData"
          >
            <LarisDataLogo size="sm" showText={!collapsed} />
          </button>

          {!isMobile && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              aria-label={collapsed ? 'Buka sidebar' : 'Tutup sidebar'}
              title={collapsed ? 'Buka sidebar' : 'Tutup sidebar'}
              className="hidden md:flex h-7 w-7 items-center justify-center rounded-lg border border-border-subtle bg-surface text-on-surface-muted hover:bg-surface-hover hover:text-on-surface transition-colors"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          )}

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Tutup menu navigasi"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-muted hover:bg-surface-hover hover:text-on-surface"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Sections */}
        <nav
          aria-label="Navigasi Tools"
          className="flex-1 overflow-y-auto px-2 py-3 flex flex-col gap-3 text-[12px]"
        >
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="flex flex-col gap-1">
              {!collapsed ? (
                <p className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-on-surface-muted">
                  {section.title}
                </p>
              ) : (
                <div className="mx-auto mb-1 h-px w-6 bg-border-subtle" />
              )}
              <ul className="flex flex-col gap-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        aria-label={item.label}
                        className={`group relative flex w-full items-center rounded-lg transition-colors duration-150 ${
                          collapsed
                            ? 'justify-center min-h-9 px-0'
                            : 'gap-2 min-h-9 px-2'
                        } ${
                          isActive
                            ? 'bg-promo-container text-promo border border-promo/30 font-medium'
                            : 'text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated border border-transparent'
                        }`}
                      >
                        <span className={`flex items-center gap-2 min-w-0 ${collapsed ? '' : ''}`}>
                          <Icon
                            className={`h-4 w-4 shrink-0 transition-colors ${
                              isActive
                                ? 'text-promo'
                                : 'text-on-surface-muted group-hover:text-on-surface'
                            }`}
                          />
                          {!collapsed && (
                            <span className="truncate whitespace-nowrap text-[13px]">
                              {item.label}
                            </span>
                          )}
                        </span>

                        {!collapsed && item.id === 'saved-collection' && savedItems.length > 0 && (
                          <span className="ml-auto text-[11px] font-mono tabular-nums text-on-surface-muted">
                            {savedItems.length}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Bottom Member Card & Footer */}
        <div className="p-2 border-t border-border-subtle flex flex-col gap-2 shrink-0">
          {!collapsed && (
            <div className="p-2 rounded-lg bg-surface border border-border-subtle">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-on-surface truncate">
                  {sessionUser.name}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                    sessionUser.role === 'admin'
                      ? 'bg-surface-elevated text-on-surface'
                      : 'bg-promo-container text-promo'
                  }`}
                >
                  {sessionUser.role === 'admin' ? 'ADMIN' : 'MEMBER'}
                </span>
              </div>
              <p className="text-[10px] text-on-surface-muted mt-1">
                {sessionUser.role === 'admin'
                  ? 'Akses Administrator'
                  : sessionUser.remainingDays !== null
                  ? `Sisa akses: ${sessionUser.remainingDays} hari`
                  : 'Akses aktif'}
              </p>
            </div>
          )}

          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              {sessionUser.role === 'admin' && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  title="Admin Studio"
                  aria-label="Buka Admin Studio"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-promo hover:bg-surface-hover"
                >
                  <ShieldCheck className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                title="Keluar"
                aria-label="Keluar"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-surface text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <>
              {sessionUser.role === 'admin' && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-promo/30 bg-promo-container px-2.5 py-1.5 text-xs font-medium text-promo hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Admin Studio</span>
                </button>
              )}
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-mono text-on-surface-muted">ID · IDR</span>
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1 rounded-md text-[11px] font-medium text-on-surface-muted hover:text-on-surface transition-colors whitespace-nowrap"
                >
                  <LogOut className="h-3 w-3" />
                  <span>Keluar</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        data-testid="desktop-sidebar"
        data-collapsed={sidebarCollapsed ? 'true' : 'false'}
        className={`hidden md:block shrink-0 transition-[width] duration-200 ease-out sticky top-0 h-screen ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[236px]'
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border-subtle bg-sidebar px-4">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Buka menu navigasi"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-muted hover:bg-surface-hover hover:text-on-surface"
        >
          <Menu className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => navigateTo('home')}
          className="text-sm font-semibold text-on-canvas"
          aria-label="Kembali ke Beranda"
        >
          Laris<span className="text-promo">Data</span>
        </button>
        <div className="flex items-center gap-1">
          <ThemeToggle showLabel={false} />
          <span className="text-[10px] font-mono text-on-surface-muted">ID</span>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-scrim/75"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[248px] h-full">
            {renderNavContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}

/* Ikon TikTok Tools dipakai di nav; Sparkles disiapkan untuk halaman baru. */
export const TIKTOK_TOOLS_ICON = Sparkles;
