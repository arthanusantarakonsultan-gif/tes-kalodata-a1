import { WorkspaceApp } from '@/components/WorkspaceApp';

export const dynamic = 'force-dynamic';

const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'Catalyst — Unified Affiliate Data Intelligence',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web',
  inLanguage: 'id-ID',
  description:
    'Platform intelijen riset TikTok Affiliate Indonesia untuk memantau produk terlaris, konten viral, volume kata kunci, dan analisis Product View secara real-time.',
  featureList: [
    'Trending Content & Partner Video Analytics',
    'Trending Products TikTok Shop Indonesia',
    'Keyword Volume & Opportunity Gap',
    'Product View Live & Original Asset Extraction',
  ],
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />
      <WorkspaceApp />
    </>
  );
}
