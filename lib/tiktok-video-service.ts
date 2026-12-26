import dns from 'node:dns/promises';
import net from 'node:net';
import { fetchHtmlWithSsrPow } from './ssr-pow';
import { isAllowedMarketplaceUrl, isShortlinkHost } from './product-view-service';

export type TikTokVideoErrorCode =
  | 'INVALID_INPUT'
  | 'DISALLOWED_DOMAIN'
  | 'NOT_FOUND'
  | 'TIMEOUT'
  | 'NO_STRUCTURED_DATA'
  | 'FETCH_FAILED';

export interface TikTokVideoVariant {
  label: string;
  url: string;
  quality?: string;
  sizeBytes?: number | null;
  watermark: boolean;
}

export interface TikTokVideoData {
  videoId: string;
  canonicalUrl: string;
  author: {
    uniqueId: string;
    nickname: string;
    avatarUrl: string | null;
  };
  description: string;
  durationSeconds: number;
  stats: {
    playCount: number | null;
    likeCount: number | null;
    commentCount: number | null;
    shareCount: number | null;
    collectCount: number | null;
  };
  coverUrl: string | null;
  width: number | null;
  height: number | null;
  variants: TikTokVideoVariant[];
  music: {
    id: string;
    title: string;
    authorName: string;
    url: string | null;
  } | null;
}

const VIDEO_ID_RE = /^[1-9][0-9]{9,20}$/;

/** Host CDN yang diizinkan untuk proxy unduhan. */
const ALLOWED_CDN_HOST_SUFFIXES = [
  '.tiktokcdn.com',
  '.tiktokcdn-us.com',
  '.tiktokcdn-eu.com',
  '.tiktokcdn-id.com',
  '.tiktokv.com',
  '.tiktokv.us',
  '.byteoversea.com',
  '.byteimg.com',
  '.ibyteimg.com',
  '.muscdn.com',
  '.musical.ly',
];

export function isAllowedTikTokCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'www.tiktok.com' || host === 'm.tiktok.com') {
      // playAddr kadang berupa www.tiktok.com/aweme/v1/play/... — izinkan.
      return parsed.pathname.startsWith('/aweme/');
    }
    return ALLOWED_CDN_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
    );
  } catch {
    return false;
  }
}

/** Parse input bebas: URL penuh, shortlink, teks bagikan, atau Video ID polos. */
export function parseTikTokVideoInput(raw: string): {
  url: string | null;
  videoId: string | null;
  kind: 'url' | 'id';
} {
  const input = raw.trim();
  if (!input) return { url: null, videoId: null, kind: 'id' };

  // URL di dalam teks (termasuk teks bagikan ala TikTok)
  const urlMatch = input.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    const url = urlMatch[0];
    // Ekstrak ID langsung dari URL agar tahan terhadap geo-redirect
    // (mis. egress wilayah tertentu diarahkan ke /hk/about).
    const idInUrl =
      url.match(/\/video\/(\d{5,})/)?.[1] ??
      url.match(/[/&?]item_id=(\d{5,})/)?.[1] ??
      url.match(/\/photo\/(\d{5,})/)?.[1] ??
      url.match(/\/v\/(\d{5,})/)?.[1] ??
      null;
    return { url, videoId: idInUrl, kind: 'url' };
  }

  if (VIDEO_ID_RE.test(input)) {
    return { url: null, videoId: input, kind: 'id' };
  }

  // Pola @user/video/ID tanpa skema
  const atPattern = input.match(/@([\w.\-]+)\/video\/(\d{5,})/);
  if (atPattern) {
    return {
      url: `https://www.tiktok.com/@${atPattern[1]}/video/${atPattern[2]}`,
      videoId: atPattern[2],
      kind: 'url',
    };
  }

  const bareId = input.match(/\b([1-9][0-9]{9,20})\b/);
  if (bareId) {
    return { url: null, videoId: bareId[1], kind: 'id' };
  }

  return { url: null, videoId: null, kind: 'id' };
}

function isPrivateOrBlockedIp(address: string): boolean {
  if (net.isIPv4(address)) {
    const parts = address.split('.').map((p) => Number.parseInt(p, 10));
    if (parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  const normalized = address.toLowerCase();
  if (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd')
  ) {
    return true;
  }
  const mapped = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped && net.isIPv4(mapped[1])) return isPrivateOrBlockedIp(mapped[1]);
  return false;
}

async function assertSafeHost(hostname: string): Promise<void> {
  if (net.isIP(hostname)) throw new Error('DISALLOWED_DOMAIN');
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) throw new Error('FETCH_FAILED');
  for (const record of records) {
    if (isPrivateOrBlockedIp(record.address)) throw new Error('DISALLOWED_DOMAIN');
  }
}

async function followRedirectsSafely(startUrl: string): Promise<string> {
  let currentUrl = startUrl;
  for (let hop = 0; hop < 6; hop++) {
    if (!isAllowedMarketplaceUrl(currentUrl)) throw new Error('DISALLOWED_DOMAIN');
    const parsed = new URL(currentUrl);
    await assertSafeHost(parsed.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
        },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        currentUrl = new URL(res.headers.get('location')!, currentUrl).toString();
        continue;
      }
      return currentUrl;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('TOO_MANY_REDIRECTS');
}

function extractUniversalData(html: string): Record<string, unknown> | null {
  const marker =
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/i.exec(
      html
    );
  if (!marker) return null;
  try {
    return JSON.parse(marker[1]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

interface RawItemStruct {
  id?: string;
  desc?: string;
  createTime?: string | number;
  author?: {
    uniqueId?: string;
    nickname?: string;
    avatarLarger?: string;
    avatarMedium?: string;
  };
  stats?: {
    playCount?: number;
    diggCount?: number;
    commentCount?: number;
    shareCount?: number;
    collectCount?: number;
  };
  video?: {
    duration?: number;
    downloadAddr?: string;
    playAddr?: string;
    bitrateInfo?: {
      Bitrate?: number;
      PlayAddr?: { DataSize?: number; UrlList?: string[]; UrlKey?: string };
      GearName?: string;
    }[];
    cover?: string;
    originCover?: string;
    dynamicCover?: string;
    width?: number;
    height?: number;
  };
  music?: { id?: string; title?: string; authorName?: string; playUrl?: string };
}

function mapItemStruct(
  item: RawItemStruct,
  canonicalUrl: string
): TikTokVideoData {
  const variants: TikTokVideoVariant[] = [];
  const bitrates = item.video?.bitrateInfo ?? [];
  const sortedBySize = [...bitrates].sort(
    (a, b) => (b.PlayAddr?.DataSize ?? 0) - (a.PlayAddr?.DataSize ?? 0)
  );

  if (item.video?.playAddr) {
    variants.push({
      label: sortedBySize.length > 1 ? 'Tanpa Watermark (HD)' : 'Video Utama (HD)',
      url: item.video.playAddr,
      watermark: false,
      quality: sortedBySize[0]?.GearName ?? 'normal_540_0',
      sizeBytes: sortedBySize[0]?.PlayAddr?.DataSize ?? null,
    });
  }
  if (sortedBySize.length > 0) {
    const worst = sortedBySize[sortedBySize.length - 1];
    const worstUrl = worst?.PlayAddr?.UrlList?.[0];
    if (worstUrl && worstUrl !== item.video?.playAddr) {
      variants.push({
        label: 'Tanpa Watermark (SD)',
        url: worstUrl,
        watermark: false,
        quality: worst.GearName ?? 'normal_270_0',
        sizeBytes: worst.PlayAddr?.DataSize ?? null,
      });
    }
  }
  if (item.video?.downloadAddr && item.video.downloadAddr !== item.video?.playAddr) {
    variants.push({
      label: 'Dengan Watermark',
      url: item.video.downloadAddr,
      watermark: true,
      quality: 'download',
      sizeBytes: null,
    });
  }

  return {
    videoId: item.id ?? '',
    canonicalUrl,
    author: {
      uniqueId: item.author?.uniqueId ?? '',
      nickname: item.author?.nickname ?? '',
      avatarUrl: item.author?.avatarLarger ?? item.author?.avatarMedium ?? null,
    },
    description: item.desc ?? '',
    durationSeconds: Math.round((item.video?.duration ?? 0) / 1000),
    stats: {
      playCount: item.stats?.playCount ?? null,
      likeCount: item.stats?.diggCount ?? null,
      commentCount: item.stats?.commentCount ?? null,
      shareCount: item.stats?.shareCount ?? null,
      collectCount: item.stats?.collectCount ?? null,
    },
    coverUrl:
      item.video?.originCover ?? item.video?.cover ?? item.video?.dynamicCover ?? null,
    width: item.video?.width ?? null,
    height: item.video?.height ?? null,
    variants,
    music: item.music
      ? {
          id: item.music.id ?? '',
          title: item.music.title ?? '',
          authorName: item.music.authorName ?? '',
          url: item.music.playUrl ?? null,
        }
      : null,
  };
}

export type TikTokVideoResult =
  | { ok: true; data: TikTokVideoData }
  | { ok: false; status: number; code: TikTokVideoErrorCode; error: string };

/** Ambil metadata + varian unduhan video TikTok dari URL/shortlink/ID. */
const DIRECT_MEDIA_RE = /\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i;
const DIRECT_CDN_RE = /\.(tiktokcdn|tiktokcdn-us|tiktokcdn-eu|tiktokcdn-id|tiktokv|byteoversea|ibyteimg|muscdn)\.[a-z.]+\//i;

export async function fetchTikTokVideoLive(rawQuery: string): Promise<TikTokVideoResult> {
  const parsedInput = parseTikTokVideoInput(rawQuery);
  if (!parsedInput.url && !parsedInput.videoId) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error:
        'Masukkan tautan video TikTok/TikTok Shop, shortlink, teks bagikan, atau Video ID.',
    };
  }

  // Dukungan URL video langsung: pengguna menempelkan tautan .mp4 (mis. dari
  // CDN TikTok atau sumber lain) — langsung dibuka di studio tanpa resolusi
  // metadata. Studio frame/audio/transkrip tetap berfungsi penuh.
  const raw = rawQuery.trim();
  const urlMatch = raw.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    const directUrl = urlMatch[0];
    const isDirectMedia =
      DIRECT_MEDIA_RE.test(directUrl) || DIRECT_CDN_RE.test(directUrl);
    if (isDirectMedia) {
      return {
        ok: true,
        data: {
          videoId: parsedInput.videoId ?? 'direct',
          canonicalUrl: directUrl,
          author: { uniqueId: 'video', nickname: 'Video Langsung', avatarUrl: null },
          description:
            'Video dimuat langsung dari URL — unduh varian lain, pisahkan audio, dan ekstrak frame tersedia penuh.',
          durationSeconds: 0,
          stats: { playCount: null, likeCount: null, commentCount: null, shareCount: null, collectCount: null },
          coverUrl: null,
          width: null,
          height: null,
          variants: [
            {
              label: 'Video Langsung (URL)',
              url: directUrl,
              watermark: false,
              quality: 'direct',
              sizeBytes: null,
            },
          ],
          music: null,
        },
      };
    }
  }

  try {
    let canonicalUrl: string;
    if (parsedInput.url) {
      canonicalUrl = await followRedirectsSafely(parsedInput.url);
    } else {
      canonicalUrl = `https://www.tiktok.com/embed/v2/${parsedInput.videoId}`;
    }

    if (!isAllowedMarketplaceUrl(canonicalUrl)) {
      return {
        ok: false,
        status: 400,
        code: 'DISALLOWED_DOMAIN',
        error: 'Domain tautan tidak didukung.',
      };
    }

    // ID dari URL akhir bila ada (untuk halaman embed tidak tersedia).
    const idFromUrl = canonicalUrl.match(/\/video\/(\d{5,})/)?.[1] ?? null;
    const videoId = parsedInput.videoId ?? idFromUrl;
    if (!videoId) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_INPUT',
        error: 'Video ID tidak terdeteksi dari tautan.',
      };
    }

    // Coba beberapa kandidat URL halaman video.
    const host = new URL(canonicalUrl).hostname.toLowerCase();
    const userHandle = canonicalUrl.match(/@([\w.\-]+)/)?.[1] ?? null;
    const candidates = new Set<string>();
    if (userHandle) {
      candidates.add(`https://www.tiktok.com/@${userHandle}/video/${videoId}`);
    }
    candidates.add(`https://www.tiktok.com/embed/v2/${videoId}`);
    if (host === 'www.tiktok.com' && canonicalUrl.includes(`/video/${videoId}`)) {
      candidates.add(canonicalUrl);
    }

    let lastError: 'TIMEOUT' | 'NO_STRUCTURED_DATA' | 'FETCH_FAILED' = 'FETCH_FAILED';
    for (const candidate of candidates) {
      let html: string;
      try {
        const res = await fetchHtmlWithSsrPow(candidate, {
          budgetMs: 18_000,
        });
        if (!res.ok) {
          lastError = res.status === 404 || res.status === 403 ? 'NO_STRUCTURED_DATA' : 'FETCH_FAILED';
          continue;
        }
        html = res.body;
      } catch {
        lastError = 'FETCH_FAILED';
        continue;
      }

      const universal = extractUniversalData(html);
      if (universal) {
        const scope = universal['__DEFAULT_SCOPE__'] as Record<string, unknown> | undefined;
        const detail = scope?.['webapp.video-detail'] as
          | { itemInfo?: { itemStruct?: RawItemStruct }; statusCode?: number }
          | undefined;
        const item = detail?.itemInfo?.itemStruct;
        if (item?.id) {
          return { ok: true, data: mapItemStruct(item, canonicalOf(candidate)) };
        }
        if (detail?.statusCode && detail.statusCode !== 0) {
          lastError = 'NO_STRUCTURED_DATA';
          continue;
        }
      }

      // Halaman embed memakai sigiState.
      const sigiMatch = /id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/i.exec(html);
      if (sigiMatch) {
        try {
          const sigi = JSON.parse(sigiMatch[1]) as {
            ItemModule?: Record<string, RawItemStruct>;
          };
          const item = videoId ? sigi.ItemModule?.[videoId] : undefined;
          if (item?.id) {
            return { ok: true, data: mapItemStruct(item, canonicalOf(candidate)) };
          }
        } catch {
          /* lanjut kandidat berikutnya */
        }
      }

      lastError = 'NO_STRUCTURED_DATA';
    }

    // Fallback terakhir: API feed perangkat TikTok (tanpa login) — dipakai saat
    // halaman web www.tiktok.com tidak dapat diakses dari egress server.
    const apiResult = await fetchViaMobileApi(videoId);
    if (apiResult) {
      return { ok: true, data: apiResult };
    }

    return {
      ok: false,
      status: 502,
      code: lastError,
      error:
        'Metadata video TikTok tidak dapat dibaca dari server ini saat ini (wilayah akses dibatasi TikTok). Solusi: coba lagi beberapa saat, gunakan tautan video penuh (tiktok.com/@user/video/...), atau tempel URL file video langsung (.mp4) untuk memakai studio frame, audio, dan transkrip.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === 'DISALLOWED_DOMAIN') {
      return {
        ok: false,
        status: 400,
        code: 'DISALLOWED_DOMAIN',
        error: 'Domain tautan tidak didukung.',
      };
    }
    if (msg === 'TOO_MANY_REDIRECTS') {
      return {
        ok: false,
        status: 502,
        code: 'FETCH_FAILED',
        error: 'Terlalu banyak pengalihan tautan.',
      };
    }
    if (msg.includes('abort') || msg.includes('Timeout')) {
      return {
        ok: false,
        status: 504,
        code: 'TIMEOUT',
        error: 'Waktu tunggu habis saat menghubungi TikTok. Coba lagi.',
      };
    }
    return {
      ok: false,
      status: 502,
      code: 'FETCH_FAILED',
      error: 'Gagal mengambil data video. Coba lagi beberapa saat.',
    };
  }
}

interface MobileAwemeItem {
  aweme_id?: string;
  desc?: string;
  author?: { unique_id?: string; nickname?: string; avatar_larger?: { url_list?: string[] } };
  statistics?: {
    play_count?: number;
    digg_count?: number;
    comment_count?: number;
    share_count?: number;
    collect_count?: number;
  };
  video?: {
    duration?: number;
    play_addr?: { url_list?: string[]; data_size?: number };
    download_addr?: { url_list?: string[]; data_size?: number };
    cover?: { url_list?: string[] };
    origin_cover?: { url_list?: string[] };
    width?: number;
    height?: number;
    bit_rate?: {
      gear_name?: string;
      play_addr?: { url_list?: string[]; data_size?: number };
    }[];
  };
  music?: {
    id?: string | number;
    title?: string;
    author_name?: string | string[];
    play_url?: { url_list?: string[] };
  };
}

/** Ambil metadata + varian unduhan via API feed perangkat TikTok. */
async function fetchViaMobileApi(videoId: string): Promise<TikTokVideoData | null> {
  const hosts = [
    'https://api22-normal-c-useast2a.tiktokv.com',
    'https://api16-normal-c-useast1a.tiktokv.com',
    'https://api19-normal-c-useast1a.tiktokv.com',
  ];
  const qs =
    `?aweme_id=${encodeURIComponent(videoId)}` +
    '&version_code=262019&app_name=musical_ly&channel=App&device_id=7318518857994389254' +
    '&os_version=14.4&device_platform=iphone&device_type=iPhone9&region=ID&carrier_region=404';

  for (const host of hosts) {
    try {
      const res = await fetch(host + '/aweme/v1/feed/' + qs, {
        headers: {
          'User-Agent':
            'TikTok 26.2.0 rv:262019 (iPhone; iOS 14.4; en_US) Cronet',
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (!text.trim()) continue;
      let json: { aweme_list?: MobileAwemeItem[]; item_list?: MobileAwemeItem[] };
      try {
        json = JSON.parse(text) as {
          aweme_list?: MobileAwemeItem[];
          item_list?: MobileAwemeItem[];
        };
      } catch {
        continue;
      }
      const item = json?.aweme_list?.[0] ?? json?.item_list?.[0];
      if (!item || item.aweme_id !== videoId) continue;

      const variants: TikTokVideoVariant[] = [];
      const playUrl = item.video?.play_addr?.url_list?.[0];
      if (playUrl) {
        variants.push({
          label: item.video?.bit_rate?.length ? 'Tanpa Watermark (HD)' : 'Video Utama (HD)',
          url: playUrl,
          watermark: false,
          quality: item.video?.bit_rate?.[0]?.gear_name ?? 'normal_540_0',
          sizeBytes: item.video?.play_addr?.data_size ?? null,
        });
      }
      const gearList = [...(item.video?.bit_rate ?? [])].sort(
        (a, b) => (b.play_addr?.data_size ?? 0) - (a.play_addr?.data_size ?? 0)
      );
      const worstUrl = gearList[gearList.length - 1]?.play_addr?.url_list?.[0];
      if (worstUrl && worstUrl !== playUrl) {
        variants.push({
          label: 'Tanpa Watermark (SD)',
          url: worstUrl,
          watermark: false,
          quality: gearList[gearList.length - 1]?.gear_name ?? 'normal_270_0',
          sizeBytes: gearList[gearList.length - 1]?.play_addr?.data_size ?? null,
        });
      }
      const downloadUrl = item.video?.download_addr?.url_list?.[0];
      if (downloadUrl && downloadUrl !== playUrl) {
        variants.push({
          label: 'Dengan Watermark',
          url: downloadUrl,
          watermark: true,
          quality: 'download',
          sizeBytes: item.video?.download_addr?.data_size ?? null,
        });
      }

      const musicUrl = item.music?.play_url?.url_list?.[0] ?? null;
      return {
        videoId,
        canonicalUrl: `https://www.tiktok.com/@${item.author?.unique_id ?? 'user'}/video/${videoId}`,
        author: {
          uniqueId: item.author?.unique_id ?? '',
          nickname: item.author?.nickname ?? '',
          avatarUrl: item.author?.avatar_larger?.url_list?.[0] ?? null,
        },
        description: item.desc ?? '',
        durationSeconds: Math.round((item.video?.duration ?? 0) / 1000),
        stats: {
          playCount: item.statistics?.play_count ?? null,
          likeCount: item.statistics?.digg_count ?? null,
          commentCount: item.statistics?.comment_count ?? null,
          shareCount: item.statistics?.share_count ?? null,
          collectCount: item.statistics?.collect_count ?? null,
        },
        coverUrl:
          item.video?.origin_cover?.url_list?.[0] ??
          item.video?.cover?.url_list?.[0] ??
          null,
        width: item.video?.width ?? null,
        height: item.video?.height ?? null,
        variants,
        music: item.music
          ? {
              id: String(item.music.id ?? ''),
              title: item.music.title ?? '',
              authorName: Array.isArray(item.music.author_name)
                ? (item.music.author_name[0] ?? '')
                : (item.music.author_name ?? ''),
              url: musicUrl,
            }
          : null,
      };
    } catch {
      continue;
    }
  }
  return null;
}

function canonicalOf(candidateUrl: string): string {
  const idMatch = candidateUrl.match(/\/(?:video|embed\/v2)\/(\d{5,})/);
  const handle = candidateUrl.match(/@([\w.\-]+)/)?.[1] ?? null;
  if (idMatch?.[1] && handle) {
    return `https://www.tiktok.com/@${handle}/video/${idMatch[1]}`;
  }
  return candidateUrl;
}

export { isShortlinkHost };
