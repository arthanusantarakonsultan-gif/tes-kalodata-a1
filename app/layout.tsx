import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

const siteUrl = process.env.APP_URL?.startsWith('http')
  ? process.env.APP_URL
  : 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'LarisData — Platform Riset Produk Laris & Konten Trending TikTok Shop Indonesia',
  description:
    'Temukan produk & konten paling laris sebelum kompetitor bergerak: konten trending, produk trending dengan komisi tertinggi, volume keyword kompetisi rendah, Produk View analitik, dan TikTok Tools dalam satu workspace riset TikTok Shop Affiliate.',
  keywords:
    'larisdata, riset tiktok affiliate, tiktok shop indonesia, produk trending tiktok shop, konten trending tiktok, riset keyword tiktok, product view tiktok shop, tiktok tools, unduh video tiktok tanpa watermark, komisi affiliate tiktok',
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-snippet': -1,
      'max-image-preview': 'large',
      'max-video-preview': -1,
    },
  },
  openGraph: {
    title: 'LarisData — Platform Riset Produk Laris & Konten Trending TikTok Shop Indonesia',
    description:
      'Pantau video trending, komisi produk tertinggi, volume keyword kompetisi rendah, hingga analisis Produk View dan TikTok Tools dalam satu ruang kerja riset yang siap eksekusi.',
    url: '/',
    siteName: 'LarisData',
    locale: 'id_ID',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LarisData — Riset Produk Laris & Konten Trending TikTok Shop',
    description:
      'Pantau video trending, komisi produk tertinggi, volume keyword kompetisi rendah, hingga analisis Produk View dan TikTok Tools dalam satu ruang kerja riset yang siap eksekusi.',
  },
};

// Anti-flash: terapkan mode tema (dark/light) sebelum hidrasi React.
const THEME_INIT = `(function(){try{var m=localStorage.getItem('larisdata_theme')||localStorage.getItem('larisin_theme');var r=document.documentElement;if(m==='light'){r.classList.remove('dark');r.classList.add('light');}else{r.classList.remove('light');r.classList.add('dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable} dark`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body
        suppressHydrationWarning
        className="bg-canvas text-on-canvas font-sans antialiased selection:bg-promo-container selection:text-on-promo-container"
      >
        {children}
      </body>
    </html>
  );
}
