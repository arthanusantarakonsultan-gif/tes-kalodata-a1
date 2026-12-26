'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Camera,
  Clapperboard,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Info,
  Loader2,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import { useWorkspace } from '../WorkspaceProvider';
import {
  AudioSegment,
  audioBufferToWavBlob,
  buildSrt,
  buildTranscriptText,
  detectSpeechSegments,
  downloadBlob,
  downloadDataUrl,
  formatTimecode,
  separateVoiceAndMusicAsync,
} from '@/lib/tiktok-studio';
import { formatCompactNumber } from '@/lib/format';

interface TikTokVariant {
  label: string;
  url: string;
  quality?: string;
  sizeBytes?: number | null;
  watermark: boolean;
}

interface TikTokVideoData {
  videoId: string;
  canonicalUrl: string;
  author: { uniqueId: string; nickname: string; avatarUrl: string | null };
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
  variants: TikTokVariant[];
  music: { id: string; title: string; authorName: string; url: string | null } | null;
}

interface ExtractedFrame {
  id: string;
  timeSec: number;
  dataUrl: string;
  format: 'png' | 'jpg';
}

const DEMO_INPUT = 'https://www.tiktok.com/@liuxingsheng3/video/7704991935164878087';
const MAX_BATCH_FRAMES = 120;

interface AudioTrack {
  blob: Blob;
  url: string;
}

const makeTrack = (blob: Blob): AudioTrack => ({
  blob,
  url: URL.createObjectURL(blob),
});

export function TikTokToolsPage() {
  const { copyText, authToken } = useWorkspace();

  const [query, setQuery] = useState('');
  const [resolving, setResolving] = useState(false);
  const [studioTab, setStudioTab] = useState<'unduh' | 'frame' | 'transkrip'>('unduh');
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [video, setVideo] = useState<TikTokVideoData | null>(null);
  const [detectedId, setDetectedId] = useState<string | null>(null);

  // Player state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);

  // Frame studio state
  const [frameFormat, setFrameFormat] = useState<'png' | 'jpg'>('png');
  const [frames, setFrames] = useState<ExtractedFrame[]>([]);
  const [batchMode, setBatchMode] = useState<'all' | 'range'>('all');
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState(0);
  const [batchInterval, setBatchInterval] = useState<number | 'custom'>(1);
  const [customInterval, setCustomInterval] = useState(0.5);
  const [extracting, setExtracting] = useState(false);

  // Audio state: pasangan blob+objectURL dibuat bersamaan di handler agar
  // tidak perlu setState sinkron di dalam effect.
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [voiceTrack, setVoiceTrack] = useState<AudioTrack | null>(null);
  const [musicTrack, setMusicTrack] = useState<AudioTrack | null>(null);
  const [fullTrack, setFullTrack] = useState<AudioTrack | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const fullAudioRef = useRef<HTMLAudioElement | null>(null);

  // Transkrip state
  const [transcriptSource, setTranscriptSource] = useState<'voice' | 'full'>('voice');
  const [segments, setSegments] = useState<AudioSegment[]>([]);
  const [transcriptBusy, setTranscriptBusy] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);

  const duration = video?.durationSeconds ?? 0;

  const effectiveInterval =
    batchInterval === 'custom' ? Math.max(0.1, customInterval || 0.5) : batchInterval;

  const batchPointCount = useMemo(() => {
    if (!duration) return 0;
    const start = batchMode === 'all' ? 0 : Math.min(rangeStart, rangeEnd);
    const end = batchMode === 'all' ? duration : Math.max(rangeStart, rangeEnd);
    return Math.max(0, Math.floor((end - start) / effectiveInterval) + 1);
  }, [duration, batchMode, rangeStart, rangeEnd, effectiveInterval]);

  const clampedPointCount = Math.min(batchPointCount, MAX_BATCH_FRAMES);

  const isDirectVideo =
    video?.variants[0] && video.variants[0].quality === 'direct';

  const proxyUrl = useCallback(
    (url: string, filename: string, download = true) =>
      `/api/tiktok-tools/download?url=${encodeURIComponent(
        url
      )}&filename=${encodeURIComponent(filename)}&download=${download ? '1' : '0'}${
        authToken ? `&token=${encodeURIComponent(authToken)}` : ''
      }`,
    [authToken]
  );

  /** URL pemutaran/unduhan: URL langsung dipakai apa adanya (tanpa proxy);
   *  URL CDN TikTok diproksi dengan token sesi. */
  const mediaUrl = useCallback(
    (url: string, filename: string, download = true) => {
      if (isDirectVideo) return url;
      return proxyUrl(url, filename, download);
    },
    [isDirectVideo, proxyUrl]
  );


  const handleResolve = async (input?: string) => {
    const q = (input ?? query).trim();
    if (!q) {
      setResolveError('Masukkan tautan atau Video ID TikTok terlebih dahulu.');
      return;
    }
    setResolving(true);
    setResolveError(null);
    setDetectedId(null);
    try {
      const idGuess = q.match(/(\d{10,})/)?.[1] ?? null;
      const res = await fetch('/api/tiktok-tools/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ query: q }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        data?: TikTokVideoData;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setResolveError(payload.error ?? 'Gagal mengambil data video.');
        if (idGuess) setDetectedId(idGuess);
        return;
      }
      setVideo(payload.data);
      setDetectedId(payload.data.videoId);
      setQuery(q);
      // Reset seluruh state studio untuk video baru.
      setFrames([]);
      voiceTrack && URL.revokeObjectURL(voiceTrack.url);
      musicTrack && URL.revokeObjectURL(musicTrack.url);
      fullTrack && URL.revokeObjectURL(fullTrack.url);
      setVoiceTrack(null);
      setMusicTrack(null);
      setFullTrack(null);
      setSegments([]);
      setAudioError(null);
      setTranscriptError(null);
      setRangeStart(0);
      setRangeEnd(payload.data.durationSeconds);
      setCurrentSec(0);
      setPlaying(false);
    } catch {
      setResolveError('Gangguan koneksi saat menghubungi server.');
    } finally {
      setResolving(false);
    }
  };

  /* ------------------------------- FRAME STUDIO ------------------------------- */

  const grabFrameAt = useCallback(
    (timeSec: number, format: 'png' | 'jpg'): string | null => {
      const el = videoRef.current;
      if (!el || !el.videoWidth) return null;
      const canvas = document.createElement('canvas');
      canvas.width = el.videoWidth;
      canvas.height = el.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL(
        format === 'png' ? 'image/png' : 'image/jpeg',
        format === 'jpg' ? 0.92 : undefined
      );
    },
    []
  );

  const seekTo = useCallback(
    (sec: number) => {
      const el = videoRef.current;
      if (!el || !Number.isFinite(sec)) return;
      el.currentTime = Math.max(0, Math.min(el.duration || duration, sec));
      setCurrentSec(el.currentTime);
    },
    [duration]
  );

  const captureCurrentFrame = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    const dataUrl = grabFrameAt(el.currentTime, frameFormat);
    if (!dataUrl) {
      setTranscriptError('Frame tidak dapat diambil. Pastikan video sudah termuat.');
      return;
    }
    downloadDataUrl(
      dataUrl,
      `larisdata-frame-${video?.videoId ?? 'tiktok'}-${formatTimecode(el.currentTime).replace(/[:.]/g, '-')}.${frameFormat}`
    );
  }, [frameFormat, grabFrameAt, video?.videoId]);

  const extractBatchFrames = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !el.videoWidth) {
      setTranscriptError('Video belum siap. Tunggu hingga pemutar selesai memuat.');
      return;
    }
    setExtracting(true);
    try {
      const start = batchMode === 'all' ? 0 : Math.min(rangeStart, rangeEnd);
      const end = batchMode === 'all' ? duration : Math.max(rangeStart, rangeEnd);
      const results: ExtractedFrame[] = [];
      const count = Math.min(
        Math.floor((end - start) / effectiveInterval) + 1,
        MAX_BATCH_FRAMES
      );
      for (let i = 0; i < count; i++) {
        const t = Math.min(end, start + i * effectiveInterval);
        // Geser pemutar ke titik waktu lalu tunggu frame siap.
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            el.removeEventListener('seeked', onSeeked);
            resolve();
          };
          el.addEventListener('seeked', onSeeked);
          el.currentTime = t;
          setCurrentSec(t);
        });
        const dataUrl = grabFrameAt(t, frameFormat);
        if (dataUrl) {
          results.push({
            id: `${Date.now()}-${i}`,
            timeSec: t,
            dataUrl,
            format: frameFormat,
          });
        }
      }
      setFrames(results);
    } finally {
      setExtracting(false);
    }
  }, [batchMode, rangeStart, rangeEnd, duration, effectiveInterval, frameFormat, grabFrameAt]);

  /* ------------------------------ AUDIO STUDIO ------------------------------ */

  const fetchAudioBuffer = useCallback(async (): Promise<AudioBuffer | null> => {
    const el = videoRef.current;
    if (!el || !el.src) {
      setAudioError('Muat video terlebih dahulu.');
      return null;
    }
    setAudioError(null);
    try {
      const res = await fetch(el.src, {
        ...(isDirectVideo ? { mode: 'cors' as const } : {}),
      });
      const arrayBuffer = await res.arrayBuffer();
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuffer);
      void ctx.close();
      return decoded;
    } catch {
      setAudioError(
        'Audio video tidak dapat didekode di browser. Coba varian unduhan lain.'
      );
      return null;
    }
  }, [isDirectVideo]);

  const runAudioSeparation = useCallback(async () => {
    setAudioBusy(true);
    setAudioError(null);
    try {
      const buffer = await fetchAudioBuffer();
      if (!buffer) return;
      const { voiceOver, music } = await separateVoiceAndMusicAsync(buffer);
      if (voiceTrack) URL.revokeObjectURL(voiceTrack.url);
      if (musicTrack) URL.revokeObjectURL(musicTrack.url);
      if (fullTrack) URL.revokeObjectURL(fullTrack.url);
      setVoiceTrack(makeTrack(audioBufferToWavBlob(voiceOver)));
      setMusicTrack(makeTrack(audioBufferToWavBlob(music)));
      setFullTrack(makeTrack(audioBufferToWavBlob(buffer)));
    } finally {
      setAudioBusy(false);
    }
  }, [fetchAudioBuffer, voiceTrack, musicTrack, fullTrack]);

  /* ---------------------------- TRANSKRIP STUDIO ---------------------------- */

  const runTranscript = useCallback(async () => {
    setTranscriptBusy(true);
    setTranscriptError(null);
    try {
      const buffer = await fetchAudioBuffer();
      if (!buffer) return;
      let source = buffer;
      if (transcriptSource === 'voice') {
        const { voiceOver } = await separateVoiceAndMusicAsync(buffer);
        source = voiceOver;
      }
      const detected = detectSpeechSegments(source, { targetSegments: 18 });
      if (detected.length === 0) {
        setTranscriptError(
          'Tidak terdeteksi segmen ucapan pada audio. Video mungkin hanya berisi musik.'
        );
        setSegments([]);
        return;
      }
      // Pra-isi segmen dari caption bila tersedia (dipotong per segmen).
      setSegments(detected);
    } finally {
      setTranscriptBusy(false);
    }
  }, [fetchAudioBuffer, transcriptSource]);

  const fillSegmentsFromCaption = () => {
    if (!video?.description) return;
    const words = video.description.split(/\s+/).filter(Boolean);
    const per = Math.max(1, Math.ceil(words.length / Math.max(1, segments.length)));
    setSegments((prev) =>
      prev.map((seg, i) => ({
        ...seg,
        text: words.slice(i * per, (i + 1) * per).join(' '),
      }))
    );
  };

  const srtText = segments.length > 0 ? buildSrt(segments) : '';
  const transcriptText =
    segments.length > 0 ? buildTranscriptText(segments) : '';

  const downloadTextFile = useCallback(
    (content: string, filename: string, mime = 'text/plain;charset=utf-8') => {
      downloadBlob(new Blob([content], { type: mime }), filename);
    },
    []
  );

  /* --------------------------------- RENDER --------------------------------- */

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      {/* Header halaman */}
      <header className="space-y-1.5">
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-on-canvas">
          TikTok &amp; TikTok Shop Studio
        </h1>
        <p className="text-sm text-on-surface-muted max-w-[720px] leading-relaxed">
          Unduh video TikTok &amp; TikTok Shop tanpa watermark, ekstrak frame
          PNG/JPG per detik, pisahkan voice over vs musik, dan salin transkrip
          audio.
        </p>
      </header>

      {/* Input resolve */}
      <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:p-5 space-y-3">
        <label
          htmlFor="tiktok-input"
          className="text-[12px] font-medium text-on-surface block"
        >
          Tautan atau Video ID TikTok / TikTok Shop
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-on-surface-muted" aria-hidden />
            <input
              id="tiktok-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleResolve();
              }}
              placeholder="tiktok.com/@user/video/... · vt.tiktok.com/... · URL .mp4 langsung · atau Video ID"
              className="w-full h-11 pl-9 pr-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted/60 focus:outline-none focus:border-promo focus-visible:ring-2 focus-visible:ring-promo"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleResolve()}
            disabled={resolving}
            className="inline-flex items-center justify-center gap-1.5 h-11 px-5 rounded-lg bg-primary text-on-primary text-[13px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-60 whitespace-nowrap"
          >
            {resolving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                <span>Mengambil...</span>
              </>
            ) : (
              <>
                <Clapperboard className="h-4 w-4" aria-hidden />
                <span>Ambil Video</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setQuery(DEMO_INPUT);
              void handleResolve(DEMO_INPUT);
            }}
            className="inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-lg bg-surface-elevated text-on-surface border border-border-subtle text-[13px] font-medium hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            <Wand2 className="h-4 w-4 text-promo" aria-hidden />
            <span>Coba Video Demo</span>
          </button>
        </div>
        <p className="text-[11px] text-on-surface-muted flex items-start gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden />
          <span>
            Mendukung link lengkap, shortlink, teks bagikan, URL file video
            langsung (.mp4), atau cukup Video ID TikTok saja.
            {detectedId && (
              <span className="text-promo font-medium">
                {' '}
                Terdeteksi Video ID: {detectedId}
              </span>
            )}
          </span>
        </p>
        {resolveError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-error/35 bg-error/15 px-3 py-2 text-xs text-error"
          >
            <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
            <span>{resolveError}</span>
          </div>
        )}
      </section>

      {!video && (
        <section className="rounded-xl border border-border-subtle bg-surface p-6 text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-promo-container text-promo">
            <Film className="h-5 w-5" aria-hidden />
          </div>
          <h2 className="text-[15px] font-semibold text-on-surface">
            Siap memproses video
          </h2>
          <p className="text-[13px] text-on-surface-muted max-w-[420px] mx-auto leading-relaxed">
            Tempel tautan video TikTok atau masukkan Video ID, lalu tekan Ambil
            Video untuk membuka studio unduhan, ekstraksi frame, pemisahan audio,
            dan transkrip.
          </p>
          <p className="text-[11px] text-on-surface-muted/80">
            Contoh: tiktok.com/@user/video/..., vt.tiktok.com/...,
            shop.tiktok.com/..., atau Video ID 7106594312292453675
          </p>
        </section>
      )}

      {video && (
        <>
          {/* Player + metadata */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-12 rounded-xl border border-border-subtle bg-surface overflow-hidden">
              <div className="relative bg-canvas">
                <video
                  ref={videoRef}
                  src={
                    video.variants[0]
                      ? mediaUrl(
                          video.variants[0].url,
                          `larisdata-${video.videoId}.mp4`,
                          false
                        )
                      : undefined
                  }
                  crossOrigin={isDirectVideo ? 'anonymous' : undefined}
                  poster={video.coverUrl ?? undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full max-h-[420px] bg-black"
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    setRangeEnd(el.duration || video.durationSeconds);
                  }}
                  onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                />
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {video.width ?? '?'}×{video.height ?? '?'}
                  {playing && <span className="ld-live-dot text-error">●</span>}
                </span>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex items-center gap-3">
                  {video.author.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={video.author.avatarUrl}
                      alt={video.author.nickname}
                      className="h-9 w-9 rounded-full object-cover border border-border-subtle"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="h-9 w-9 rounded-full bg-surface-elevated flex items-center justify-center text-on-surface-muted text-xs">
                      {video.author.nickname.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-on-surface truncate">
                      {video.author.nickname}
                    </p>
                    <p className="text-[11px] text-on-surface-muted truncate">
                      @{video.author.uniqueId} · ID · {video.videoId} ·{' '}
                      {formatTimecode(duration)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(video.description, 'Caption disalin')}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-semibold text-on-surface hover:bg-surface-hover transition-colors whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                    Salin Caption
                  </button>
                </div>
                <p className="text-[12px] leading-relaxed text-on-surface-muted break-words">
                  {video.description || '—'}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-on-surface-muted tabular-nums">
                  <span>{formatCompactNumber(video.stats.playCount ?? 0)} tayangan</span>
                  <span>· {formatCompactNumber(video.stats.likeCount ?? 0)} suka</span>
                  <span>· {formatCompactNumber(video.stats.commentCount ?? 0)} komentar</span>
                  <span>· {formatCompactNumber(video.stats.shareCount ?? 0)} dibagikan</span>
                </div>
              </div>
            </section>
          </div>

          {/* Tab Mode Studio */}
          <div
            role="tablist"
            aria-label="Mode studio"
            className="border-b border-border-subtle flex items-center gap-6 overflow-x-auto"
          >
            {(
              [
                { id: 'unduh', label: 'Unduh', icon: Download },
                { id: 'frame', label: 'Ekstrak Frame', icon: Camera },
                { id: 'transkrip', label: 'Transkrip & Audio', icon: AudioLines },
              ] as const
            ).map((tab) => {
              const active = studioTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStudioTab(tab.id)}
                  className={`pb-3 px-1 border-b-2 inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-promo text-promo'
                      : 'border-transparent text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: Unduh */}
          {studioTab === 'unduh' && (
            <section className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
              <h2 className="text-[13px] font-semibold text-on-surface inline-flex items-center gap-1.5">
                <Download className="h-4 w-4 text-promo" aria-hidden />
                Unduh
              </h2>
              <div className="space-y-2">
                {video.variants.map((v) => (
                  <a
                    key={v.label}
                    href={mediaUrl(
                      v.url,
                      `larisdata-${video.videoId}-${v.label.replace(/[^a-zA-Z0-9]+/g, '_')}.mp4`
                    )}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-2.5 hover:bg-surface-hover transition-colors"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Film className="h-4 w-4 shrink-0 text-promo" aria-hidden />
                      <span className="min-w-0">
                        <span className="block text-[12px] font-medium text-on-surface truncate">
                          {v.label}
                        </span>
                        <span className="block text-[10px] text-on-surface-muted tabular-nums">
                          {v.sizeBytes
                            ? `${(v.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                            : 'Ukuran terdeteksi otomatis'}
                        </span>
                      </span>
                    </span>
                    <Download className="h-4 w-4 shrink-0 text-on-surface-muted" aria-hidden />
                  </a>
                ))}
                {video.music?.url && (
                  <a
                    href={mediaUrl(
                      video.music.url,
                      `larisdata-music-${video.music.id}.mp3`
                    )}
                    className="flex items-center justify-between gap-3 rounded-lg border border-promo/30 bg-promo-container px-3 py-2.5 hover:opacity-90 transition-opacity"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Music2 className="h-4 w-4 shrink-0 text-promo" aria-hidden />
                      <span className="min-w-0">
                        <span className="block text-[12px] font-medium text-on-promo-container truncate">
                          Unduh Musik Asli MP3
                        </span>
                        <span className="block text-[10px] text-on-promo-container/80 truncate">
                          {video.music.title} — {video.music.authorName}
                        </span>
                      </span>
                    </span>
                    <Download className="h-4 w-4 shrink-0 text-promo" aria-hidden />
                  </a>
                )}
              </div>
              {video.variants.length === 0 && (
                <p className="text-[11px] text-on-surface-muted">
                  Varian unduhan tidak tersedia untuk video ini.
                </p>
              )}
              <p className="text-[10px] text-on-surface-muted/80 leading-relaxed">
                Label “Tanpa Watermark” mengikuti sumber asli TikTok (stream
                utama pemutar). Bila hasil masih berwatermark, gunakan varian
                “Dengan Watermark” atau coba ulang.
              </p>
            </section>
          )}

          {/* TAB 2: Ekstrak Frame */}
          {studioTab === 'frame' && (
          <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-on-surface inline-flex items-center gap-1.5">
                <Camera className="h-4 w-4 text-promo" aria-hidden />
                Putar &amp; Geser Durasi
              </h2>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-on-surface-muted">Format Foto:</span>
                <div className="flex rounded-lg border border-border-subtle overflow-hidden">
                  {(['png', 'jpg'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFrameFormat(f)}
                      className={`px-2.5 py-1 font-semibold uppercase transition-colors ${
                        frameFormat === f
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-elevated text-on-surface-muted hover:bg-surface-hover'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Kontrol waktu */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[11px] text-on-surface-muted tabular-nums">
                  <span>{formatTimecode(currentSec)}</span>
                  <span className="text-on-surface-muted/60">/</span>
                  <span>{formatTimecode(duration)}</span>
                  <span className="ml-auto">
                    {video.width ?? '?'}×{video.height ?? '?'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(duration, 0.1)}
                  step={0.1}
                  value={currentSec}
                  onChange={(e) => seekTo(Number.parseFloat(e.target.value))}
                  className="w-full accent-[#F4A261]"
                  aria-label="Geser durasi video"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const el = videoRef.current;
                      if (el) void el.play();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden />
                    Putar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const el = videoRef.current;
                      if (el) el.pause();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
                  >
                    <Pause className="h-3.5 w-3.5" aria-hidden />
                    Jeda
                  </button>
                  <div className="flex rounded-lg border border-border-subtle overflow-hidden">
                    {[
                      { label: '-1 dtk', delta: -1 },
                      { label: '-0.1', delta: -0.1 },
                      { label: '+0.1', delta: 0.1 },
                      { label: '+1 dtk', delta: 1 },
                    ].map((b) => (
                      <button
                        key={b.label}
                        type="button"
                        onClick={() => seekTo(currentSec + b.delta)}
                        className="px-2.5 py-1.5 text-[11px] font-medium text-on-surface-muted hover:bg-surface-hover hover:text-on-surface transition-colors border-r border-border-subtle last:border-r-0"
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={captureCurrentFrame}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-promo-container border border-promo/30 px-3 py-1.5 text-[11px] font-semibold text-promo hover:opacity-90 transition-opacity"
                  >
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden />
                    Ambil Frame ({formatTimecode(currentSec)} · {frameFormat.toUpperCase()})
                  </button>
                </div>
                <p className="text-[11px] text-on-surface-muted leading-relaxed">
                  Putar video di sebelah kiri, jeda di momen yang diinginkan, atau
                  geser slider detik dengan presisi, lalu tekan Ambil Frame.
                </p>
              </div>

              {/* Cakupan batch */}
              <div className="space-y-3 border-t lg:border-t-0 lg:border-l border-border-subtle lg:pl-5">
                <div className="space-y-1.5">
                  <p className="text-[12px] font-medium text-on-surface">
                    1. Cakupan Durasi Video
                  </p>
                  <div className="flex rounded-lg border border-border-subtle overflow-hidden w-max">
                    {(
                      [
                        { id: 'all', label: 'Seluruh Video' },
                        { id: 'range', label: 'Rentang Tertentu' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setBatchMode(m.id)}
                        className={`px-3 py-1.5 text-[11px] font-medium transition-colors ${
                          batchMode === m.id
                            ? 'bg-primary text-on-primary'
                            : 'bg-surface-elevated text-on-surface-muted hover:bg-surface-hover'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  {batchMode === 'range' && (
                    <div className="flex items-center gap-2 text-[11px] text-on-surface-muted tabular-nums">
                      <input
                        type="number"
                        min={0}
                        max={duration}
                        step={0.1}
                        value={rangeStart}
                        onChange={(e) =>
                          setRangeStart(Math.max(0, Number(e.target.value)))
                        }
                        className="w-20 h-8 rounded-lg bg-canvas border border-border-subtle px-2 text-[12px] text-on-surface focus:outline-none focus:border-promo"
                        aria-label="Detik mulai"
                      />
                      <span>s/d</span>
                      <input
                        type="number"
                        min={0}
                        max={duration}
                        step={0.1}
                        value={rangeEnd}
                        onChange={(e) =>
                          setRangeEnd(
                            Math.min(duration, Number(e.target.value))
                          )
                        }
                        className="w-20 h-8 rounded-lg bg-canvas border border-border-subtle px-2 text-[12px] text-on-surface focus:outline-none focus:border-promo"
                        aria-label="Detik akhir"
                      />
                      <span>detik</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <p className="text-[12px] font-medium text-on-surface">
                    2. Interval Pengambilan Frame
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { v: 0.5, label: 'Setiap 0.5 dtk' },
                        { v: 1, label: 'Setiap 1 dtk' },
                        { v: 2, label: 'Setiap 2 dtk' },
                        { v: 5, label: 'Setiap 5 dtk' },
                      ] as const
                    ).map((o) => (
                      <button
                        key={o.v}
                        type="button"
                        onClick={() => setBatchInterval(o.v)}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                          batchInterval === o.v
                            ? 'border-promo/40 bg-promo-container text-promo'
                            : 'border-border-subtle bg-surface-elevated text-on-surface-muted hover:bg-surface-hover'
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setBatchInterval('custom')}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        batchInterval === 'custom'
                          ? 'border-promo/40 bg-promo-container text-promo'
                          : 'border-border-subtle bg-surface-elevated text-on-surface-muted hover:bg-surface-hover'
                      }`}
                    >
                      Kustom
                    </button>
                    {batchInterval === 'custom' && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-on-surface-muted tabular-nums">
                        Setiap
                        <input
                          type="number"
                          min={0.1}
                          step={0.1}
                          value={customInterval}
                          onChange={(e) =>
                            setCustomInterval(Number(e.target.value))
                          }
                          className="w-16 h-8 rounded-lg bg-canvas border border-border-subtle px-2 text-[12px] text-on-surface focus:outline-none focus:border-promo"
                          aria-label="Interval kustom detik"
                        />
                        detik
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-on-surface-muted tabular-nums">
                  Estimasi: {clampedPointCount} frame ·{' '}
                  {batchMode === 'all'
                    ? `Rentang 00:00.0 - ${formatTimecode(duration)}`
                    : `Rentang ${formatTimecode(Math.min(rangeStart, rangeEnd))} - ${formatTimecode(
                        Math.max(rangeStart, rangeEnd)
                      )}`}{' '}
                  · Format {frameFormat.toUpperCase()}
                  {batchPointCount > MAX_BATCH_FRAMES && (
                    <span className="text-warning">
                      {' '}
                      · Total titik ({batchPointCount}) dibatasi maksimal{' '}
                      {MAX_BATCH_FRAMES} frame per sesi agar memori tetap stabil.
                    </span>
                  )}
                </p>

                <button
                  type="button"
                  onClick={() => void extractBatchFrames()}
                  disabled={extracting || clampedPointCount === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-on-primary px-3.5 py-2 text-[12px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {extracting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      <span>Mengekstrak...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="h-3.5 w-3.5" aria-hidden />
                      <span>
                        Ekstrak {clampedPointCount} Frame
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Hasil frame */}
            <div className="space-y-2 border-t border-border-subtle pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-on-surface">
                  Hasil Frame ({frames.length})
                </h3>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={frames.length === 0}
                    onClick={() => {
                      frames.forEach((f, i) =>
                        setTimeout(
                          () =>
                            downloadDataUrl(
                              f.dataUrl,
                              `larisdata-frame-${i + 1}-${formatTimecode(f.timeSec).replace(/[:.]/g, '-')}.${f.format}`
                            ),
                          i * 220
                        )
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden />
                    Unduh Semua
                  </button>
                  <button
                    type="button"
                    disabled={frames.length === 0}
                    onClick={() => setFrames([])}
                    className="inline-flex items-center gap-1 rounded-lg bg-error/15 border border-error/30 px-2.5 py-1.5 text-[11px] font-medium text-error hover:bg-error/25 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    Hapus Semua
                  </button>
                </div>
              </div>
              {frames.length === 0 ? (
                <p className="text-[11px] text-on-surface-muted py-6 text-center">
                  Belum ada frame yang diekstrak. Putar video atau geser durasi
                  untuk mengambil satu foto frame, atau pilih mode Per Detik /
                  Rentang untuk mengekstrak banyak foto sekaligus.
                </p>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                  {frames.map((f, i) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() =>
                        downloadDataUrl(
                          f.dataUrl,
                          `larisdata-frame-${i + 1}-${formatTimecode(f.timeSec).replace(/[:.]/g, '-')}.${f.format}`
                        )
                      }
                      className="group relative rounded-lg overflow-hidden border border-border-subtle bg-canvas"
                      title={`Unduh frame pada ${formatTimecode(f.timeSec)}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={f.dataUrl}
                        alt={`Frame ${formatTimecode(f.timeSec)}`}
                        className="w-full aspect-video object-cover"
                      />
                      <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 py-0.5 text-[9px] font-mono text-white tabular-nums">
                        {formatTimecode(f.timeSec)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
          )}

          {/* TAB 3: Transkrip & Audio */}
          {studioTab === 'transkrip' && (
            <div className="space-y-5">
          {/* Audio studio */}
          <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-[15px] font-semibold text-on-surface inline-flex items-center gap-1.5">
                <AudioLines className="h-4 w-4 text-promo" aria-hidden />
                Pemisahan Audio: Voice Over vs Musik
              </h2>
              <p className="text-[12px] text-on-surface-muted leading-relaxed">
                Memisahkan jalur ucapan (voice over) dari musik latar secara
                lokal di browser agar dapat diputar &amp; diunduh terpisah.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void runAudioSeparation()}
                disabled={audioBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-on-primary px-3.5 py-2 text-[12px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {audioBusy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    <span>Memproses audio...</span>
                  </>
                ) : (
                  <>
                    <AudioLines className="h-3.5 w-3.5" aria-hidden />
                    <span>Pisahkan Voice Over &amp; Musik</span>
                  </>
                )}
              </button>
              {video.music?.url && (
                <a
                  href={mediaUrl(video.music.url, `larisdata-music-${video.music.id}.mp3`)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-surface-elevated border border-border-subtle px-3 py-2 text-[12px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
                >
                  <Music2 className="h-3.5 w-3.5 text-promo" aria-hidden />
                  Track Musik Asli Platform (MP3)
                </a>
              )}
            </div>

            {audioError && (
              <p role="alert" className="text-[11px] text-error">
                {audioError}
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <AudioTrackCard
                title="Voice Over (Vokal Terisolasi)"
                subtitle={`WAV · fokus pita bicara 130 Hz – 6.8 kHz untuk suara narasi jernih.`}
                icon={Volume2}
                track={voiceTrack}
                audioRef={voiceAudioRef}
                filename={`larisdata-voiceover-${video.videoId}.wav`}
              />
              <AudioTrackCard
                title="Musik / Instrumental Dipisahkan"
                subtitle="WAV · redaman pita vokal tengah sambil menjaga bas & instrumen."
                icon={Music2}
                track={musicTrack}
                audioRef={musicAudioRef}
                filename={`larisdata-music-${video.videoId}.wav`}
              />
              <AudioTrackCard
                title="Audio Penuh Video"
                subtitle="WAV · gabungan utuh vokal dan musik langsung dari file video asli."
                icon={AudioLines}
                track={fullTrack}
                audioRef={fullAudioRef}
                filename={`larisdata-fullaudio-${video.videoId}.wav`}
              />
            </div>
          </section>

          {/* Transkrip studio */}
          <section className="rounded-xl border border-border-subtle bg-surface p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-[15px] font-semibold text-on-surface inline-flex items-center gap-1.5">
                <FileTextIcon className="h-4 w-4 text-promo" aria-hidden />
                Transkrip Ucapan &amp; Voice Over
              </h2>
              <p className="text-[12px] text-on-surface-muted leading-relaxed">
                Segmen dihasilkan otomatis dari deteksi aktivitas suara (VAD).
                Isi teks per segmen manual atau salin dari caption, lalu ekspor
                ke TXT/SRT untuk skrip atau subtitle.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-border-subtle overflow-hidden">
                {(
                  [
                    { id: 'voice', label: 'Dari Voice Over' },
                    { id: 'full', label: 'Audio Penuh' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setTranscriptSource(o.id)}
                    className={`px-3 py-1.5 text-[11px] font-medium transition-colors ${
                      transcriptSource === o.id
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-elevated text-on-surface-muted hover:bg-surface-hover'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void runTranscript()}
                disabled={transcriptBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-on-primary px-3.5 py-2 text-[12px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {transcriptBusy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    <span>Menganalisis audio...</span>
                  </>
                ) : (
                  <>
                    <AudioLines className="h-3.5 w-3.5" aria-hidden />
                    <span>Ekstrak Transkrip</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void copyText(video.description, 'Caption disalin')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-surface-elevated border border-border-subtle px-3 py-2 text-[12px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden />
                Salin Caption Asli
              </button>
            </div>

            {transcriptError && (
              <p role="alert" className="text-[11px] text-error">
                {transcriptError}
              </p>
            )}

            {segments.length === 0 ? (
              <p className="text-[11px] text-on-surface-muted py-6 text-center">
                {transcriptBusy
                  ? 'Memproses...'
                  : 'Klik tombol Ekstrak Transkrip untuk membuat segmen berpenanda waktu dari suara narasi video.'}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-on-surface-muted">
                    {segments.length} segmen · Bahasa: isi manual · Waktu otomatis
                    dari audio
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={fillSegmentsFromCaption}
                      className="inline-flex items-center gap-1 rounded-lg bg-promo-container border border-promo/30 px-2.5 py-1.5 text-[11px] font-medium text-promo hover:opacity-90 transition-opacity"
                    >
                      <Wand2 className="h-3.5 w-3.5" aria-hidden />
                      Isi dari Caption
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          `${transcriptText}\n\n— Caption asli —\n${video.description}`,
                          'Transkrip lengkap disalin'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Salin Lengkap
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          segments.map((s) => s.text).join(' '),
                          'Teks transkrip disalin'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Salin Teks Saja
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          transcriptText,
                          `larisdata-transkrip-${video.videoId}.txt`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      .TXT
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          srtText,
                          `larisdata-subtitle-${video.videoId}.srt`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated border border-border-subtle px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      .SRT
                    </button>
                  </div>
                </div>

                <div className="max-h-[340px] overflow-y-auto rounded-lg border border-border-subtle divide-y divide-border-subtle bg-canvas">
                  {segments.map((seg, i) => (
                    <div
                      key={i}
                      className="flex flex-col sm:flex-row gap-2 px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => seekTo(seg.startSec)}
                        className="h-fit shrink-0 rounded-md bg-surface-elevated border border-border-subtle px-1.5 py-0.5 font-mono text-[10px] text-on-surface-muted tabular-nums hover:text-promo transition-colors"
                        title={`Lompat ke ${formatTimecode(seg.startSec)}`}
                      >
                        {formatTimecode(seg.startSec)}
                      </button>
                      <input
                        value={seg.text}
                        onChange={(e) =>
                          setSegments((prev) =>
                            prev.map((s, si) =>
                              si === i ? { ...s, text: e.target.value } : s
                            )
                          )
                        }
                        placeholder="Tulis ucapan pada segmen ini..."
                        className="w-full bg-transparent text-[12px] text-on-surface placeholder:text-on-surface-muted/50 focus:outline-none"
                        aria-label={`Teks segmen ${i + 1}`}
                      />
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* Ikon teks kecil untuk judul transkrip */
function FileTextIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v5h5M16 13H8M16 17H8M10 9H8" />
    </svg>
  );
}

/* Kartu track audio dengan pemutar + unduhan */
function AudioTrackCard({
  title,
  subtitle,
  icon: Icon,
  track,
  audioRef,
  filename,
}: {
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  track: { blob: Blob; url: string } | null;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  filename: string;
}) {
  const [playing, setPlaying] = useState(false);
  const blob = track?.blob ?? null;
  const objectUrl = track?.url ?? null;

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      void el.play();
    }
  };

  return (
    <div className="rounded-lg border border-border-subtle bg-surface-elevated p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-on-surface truncate">
            {title}
          </p>
          <p className="text-[10px] text-on-surface-muted leading-relaxed">
            {subtitle}
          </p>
        </div>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-promo-container text-promo">
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
      </div>
      {blob && objectUrl ? (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggle}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary text-on-primary hover:opacity-90 transition-opacity"
              aria-label={playing ? `Jeda ${title}` : `Putar ${title}`}
            >
              {playing ? (
                <Pause className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Play className="h-3.5 w-3.5 translate-x-[1px]" aria-hidden />
              )}
            </button>
            <audio
              ref={audioRef}
              src={objectUrl}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              className="hidden"
            />
            <span className="text-[10px] text-on-surface-muted tabular-nums">
              {(blob.size / (1024 * 1024)).toFixed(2)} MB
            </span>
            <button
              type="button"
              onClick={() => downloadBlob(blob, filename)}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Unduh
            </button>
          </div>
        </>
      ) : (
        <p className="text-[10px] text-on-surface-muted/70 flex items-center gap-1">
          <RotateCcw className="h-3 w-3" aria-hidden />
          Belum diproses
        </p>
      )}
    </div>
  );
}
