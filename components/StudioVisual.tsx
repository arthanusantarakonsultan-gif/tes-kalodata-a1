'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Package } from 'lucide-react';

interface StudioVisualProps {
  image?: string;
  visualKey: string;
  alt: string;
  className?: string;
  aspect?: 'square' | 'vertical';
}

const STUDIO_PALETTES: Record<
  string,
  { bg: string; accent: string; secondary: string; label: string; kind: 'cosmetic' | 'apparel' | 'device' | 'drink' | 'wellness' | 'video' }
> = {
  sunscreen_swatch: {
    bg: 'from-[#2A2624] via-[#1F1D1C] to-[#161514]',
    accent: '#F5E6D3',
    secondary: '#FB923C',
    label: 'SPF 50+ Swatch',
    kind: 'cosmetic',
  },
  sunscreen_uv: {
    bg: 'from-[#1E1D1A] via-[#1D1C19] to-[#1A1918]',
    accent: '#25F4EE',
    secondary: '#60A5FA',
    label: 'UV Camera Shield',
    kind: 'cosmetic',
  },
  serum_dropper: {
    bg: 'from-[#232220] via-[#1B1D21] to-[#131417]',
    accent: '#EAE7E1',
    secondary: '#A3A09A',
    label: '10% Niacinamide',
    kind: 'cosmetic',
  },
  hijab_fabric: {
    bg: 'from-[#2C2622] via-[#221D1A] to-[#171412]',
    accent: '#D6C3B3',
    secondary: '#C9A97E',
    label: 'Voal Ultrafine',
    kind: 'apparel',
  },
  earbuds_case: {
    bg: 'from-[#1D2025] via-[#16181D] to-[#101215]',
    accent: '#25F4EE',
    secondary: '#A3A09A',
    label: 'ANC Charging Case',
    kind: 'device',
  },
  lip_cream: {
    bg: 'from-[#311D22] via-[#25171B] to-[#181214]',
    accent: '#FE2C55',
    secondary: '#FDA4AF',
    label: 'Velvet Matte',
    kind: 'cosmetic',
  },
  air_purifier: {
    bg: 'from-[#1E2528] via-[#181D20] to-[#121618]',
    accent: '#25F4EE',
    secondary: '#EAE7E1',
    label: 'HEPA-13 Air',
    kind: 'device',
  },
  matcha_pouch: {
    bg: 'from-[#1C2A21] via-[#16201A] to-[#111713]',
    accent: '#4ADE80',
    secondary: '#BBF7D0',
    label: 'Uji Matcha 250g',
    kind: 'drink',
  },
  tumbler: {
    bg: 'from-[#1F242D] via-[#181C22] to-[#121519]',
    accent: '#CBD5E1',
    secondary: '#60A5FA',
    label: '900ml Insulated',
    kind: 'drink',
  },
  linen_shirt: {
    bg: 'from-[#272420] via-[#1E1C19] to-[#151412]',
    accent: '#E7E5E4',
    secondary: '#A8A29E',
    label: 'Cotton Linen',
    kind: 'apparel',
  },
  collagen_box: {
    bg: 'from-[#2B1F27] via-[#20181D] to-[#161215]',
    accent: '#F4A261',
    secondary: '#FBBF24',
    label: 'Collagen + Vit C',
    kind: 'wellness',
  },
  baby_lotion: {
    bg: 'from-[#23262A] via-[#1B1E21] to-[#141618]',
    accent: '#BAE6FD',
    secondary: '#FBBF24',
    label: 'Ceramide + Oat',
    kind: 'wellness',
  },
  yoga_mat: {
    bg: 'from-[#1D2428] via-[#161C1F] to-[#111517]',
    accent: '#F4A261',
    secondary: '#F4A261',
    label: '10mm NBR Grip',
    kind: 'wellness',
  },
  diffuser: {
    bg: 'from-[#29231E] via-[#1F1B17] to-[#161310]',
    accent: '#FDBA74',
    secondary: '#D6D3D1',
    label: 'Sandalwood Craft',
    kind: 'cosmetic',
  },
  video_serum: {
    bg: 'from-[#262328] via-[#1C1A1F] to-[#121114]',
    accent: '#EAE7E1',
    secondary: '#25F4EE',
    label: '14-Day Skin Diary',
    kind: 'video',
  },
  video_hijab: {
    bg: 'from-[#2D2420] via-[#211B18] to-[#151210]',
    accent: '#E5D3C5',
    secondary: '#C9A97E',
    label: 'Hijab Styling Tutorial',
    kind: 'video',
  },
  video_purifier: {
    bg: 'from-[#1A2428] via-[#141B1E] to-[#0F1416]',
    accent: '#25F4EE',
    secondary: '#4ADE80',
    label: 'Room Air Quality Demo',
    kind: 'video',
  },
  video_lipcream: {
    bg: 'from-[#331B23] via-[#25151B] to-[#170F12]',
    accent: '#FE2C55',
    secondary: '#FBBF24',
    label: '6-Shade Swatch Test',
    kind: 'video',
  },
  video_matcha: {
    bg: 'from-[#19291F] via-[#131F18] to-[#0E1611]',
    accent: '#4ADE80',
    secondary: '#F5F5F4',
    label: 'Iced Matcha Recipe',
    kind: 'video',
  },
  video_tumbler: {
    bg: 'from-[#1D2530] via-[#151B24] to-[#10141A]',
    accent: '#60A5FA',
    secondary: '#EAE7E1',
    label: '24H Ice Test',
    kind: 'video',
  },
  video_linen: {
    bg: 'from-[#282521] via-[#1E1C19] to-[#141311]',
    accent: '#E7E5E4',
    secondary: '#A1A1AA',
    label: '3-Way Outfit Styling',
    kind: 'video',
  },
  video_yoga: {
    bg: 'from-[#1B2626] via-[#141C1C] to-[#0E1414]',
    accent: '#F4A261',
    secondary: '#EAE7E1',
    label: 'Home Pilates Check',
    kind: 'video',
  },
  video_baby: {
    bg: 'from-[#23272E] via-[#1A1D22] to-[#121418]',
    accent: '#93C5FD',
    secondary: '#FBBF24',
    label: 'Gentle Evening Care',
    kind: 'video',
  },
};

export function StudioVisual({
  image,
  visualKey,
  alt,
  className = '',
  aspect = 'square',
}: StudioVisualProps) {
  const [imgError, setImgError] = useState(false);

  if (image && !imgError) {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <Image
          src={image}
          alt={alt}
          fill
          sizes="(max-width: 768px) 50vw, 25vw"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={`object-cover ${className}`}
        />
      </div>
    );
  }

  const theme = STUDIO_PALETTES[visualKey] ?? {
    bg: 'from-[#202023] via-[#18181A] to-[#18181A]',
    accent: '#F4A261',
    secondary: '#60A5FA',
    label: 'Studio Preview',
    kind: aspect === 'vertical' ? 'video' : 'cosmetic',
  };

  return (
    <div
      role="img"
      aria-label={alt}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br ${theme.bg} ${className}`}
    >
      {/* Subtle studio key-light backdrop */}
      <div
        className="pointer-events-none absolute -top-1/4 left-1/2 h-3/4 w-3/4 -translate-x-1/2 rounded-full opacity-20 blur-2xl"
        style={{ background: theme.accent }}
      />
      <div
        className="pointer-events-none absolute bottom-0 inset-x-0 h-1/3 opacity-35"
        style={{
          background:
            'linear-gradient(to top, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0) 100%)',
        }}
      />

      {/* Bespoke studio product / frame silhouette */}
      <svg
        viewBox={aspect === 'vertical' ? '0 0 180 320' : '0 0 200 200'}
        className="h-3/4 w-3/4 drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)]"
        aria-hidden="true"
      >
        {theme.kind === 'cosmetic' && (
          <g>
            <rect x="68" y="42" width="64" height="114" rx="14" fill="#2A2A2D" stroke={theme.accent} strokeOpacity="0.45" strokeWidth="1.5" />
            <rect x="82" y="24" width="36" height="22" rx="4" fill={theme.accent} fillOpacity="0.9" />
            <rect x="78" y="72" width="44" height="52" rx="6" fill={theme.accent} fillOpacity="0.16" />
            <line x1="86" y1="90" x2="114" y2="90" stroke={theme.accent} strokeWidth="2.5" strokeLinecap="round" />
            <line x1="90" y1="102" x2="110" y2="102" stroke={theme.secondary} strokeWidth="2" strokeLinecap="round" />
          </g>
        )}
        {theme.kind === 'device' && (
          <g>
            <rect x="58" y="44" width="84" height="112" rx="22" fill="#22252A" stroke={theme.accent} strokeOpacity="0.5" strokeWidth="1.5" />
            <circle cx="100" cy="88" r="24" fill="#141619" stroke={theme.secondary} strokeOpacity="0.4" strokeWidth="1.5" />
            <circle cx="100" cy="88" r="10" fill={theme.accent} fillOpacity="0.85" />
            <rect x="80" y="130" width="40" height="4" rx="2" fill={theme.secondary} fillOpacity="0.6" />
          </g>
        )}
        {theme.kind === 'drink' && (
          <g>
            <path d="M72 48 L128 48 L120 158 L80 158 Z" fill="#26292E" stroke={theme.accent} strokeOpacity="0.5" strokeWidth="1.5" />
            <rect x="68" y="38" width="64" height="14" rx="5" fill={theme.accent} fillOpacity="0.9" />
            <rect x="97" y="16" width="6" height="24" rx="3" fill={theme.secondary} />
            <rect x="82" y="82" width="36" height="44" rx="6" fill={theme.accent} fillOpacity="0.18" />
          </g>
        )}
        {theme.kind === 'apparel' && (
          <g>
            <path d="M55 58 L82 42 L118 42 L145 58 L135 90 L122 84 L122 156 L78 156 L78 84 L65 90 Z" fill="#292624" stroke={theme.accent} strokeOpacity="0.55" strokeWidth="1.5" />
            <path d="M84 42 Q100 58 116 42" fill="none" stroke={theme.secondary} strokeWidth="2" />
          </g>
        )}
        {theme.kind === 'wellness' && (
          <g>
            <rect x="52" y="50" width="96" height="104" rx="14" fill="#242428" stroke={theme.accent} strokeOpacity="0.45" strokeWidth="1.5" />
            <circle cx="100" cy="96" r="22" fill={theme.accent} fillOpacity="0.2" stroke={theme.accent} strokeWidth="1.5" />
            <path d="M92 96 L98 102 L110 90" fill="none" stroke={theme.secondary} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}
        {theme.kind === 'video' && (
          <g>
            <rect x="26" y="42" width="128" height="216" rx="18" fill="#1B1D21" stroke={theme.accent} strokeOpacity="0.32" strokeWidth="1.5" />
            <circle cx="90" cy="118" r="32" fill={theme.accent} fillOpacity="0.14" stroke={theme.accent} strokeOpacity="0.55" strokeWidth="1.5" />
            <rect x="54" y="172" width="72" height="12" rx="6" fill={theme.accent} fillOpacity="0.25" />
            <rect x="64" y="192" width="52" height="8" rx="4" fill={theme.secondary} fillOpacity="0.35" />
            <rect x="44" y="218" width="92" height="20" rx="8" fill="#18181A" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
          </g>
        )}
      </svg>

      {imgError && (
        <Package className="absolute top-3 right-3 h-4 w-4 text-[#71717A]" aria-hidden="true" />
      )}
    </div>
  );
}
