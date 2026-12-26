/**
 * Utilitas studio TikTok Tools (client-side).
 * - Ekstraksi audio dari buffer video (decodeAudioData)
 * - Pemisahan voice over vs musik (Web Audio: band-pass pita bicara + center channel)
 * - Deteksi segmen suara (VAD berbasis energi)
 * - Encoder WAV PCM 16-bit
 */

export interface AudioSegment {
  startSec: number;
  endSec: number;
  text: string;
}

/**encodeWav: AudioBuffer -> WAV Blob (PCM 16-bit). */
export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(buffer.numberOfChannels, 2);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      let sample = channels[c][i];
      sample = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += bytesPerSample;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/** Pita bicara manusia yang difokuskan untuk voice over jernih. */
export const SPEECH_BAND = { lowHz: 130, highHz: 6800 };

/**
 * Pisahkan voice over dari musik secara lokal di browser (Web Audio,
 * band-pass pita bicara + redaman pita vokal tengah).
 */
export async function separateVoiceAndMusicAsync(
  buffer: AudioBuffer
): Promise<{ voiceOver: AudioBuffer; music: AudioBuffer }> {
  const renderMode = async (mode: 'voice' | 'music') => {
    const offline = new OfflineAudioContext(
      Math.min(buffer.numberOfChannels, 2),
      buffer.length,
      buffer.sampleRate
    );
    const src = offline.createBufferSource();
    src.buffer = buffer;

    const merger = offline.createChannelMerger(2);
    const gainL = offline.createGain();
    const gainR = offline.createGain();

    if (mode === 'voice') {
      gainL.gain.value = 0.5;
      gainR.gain.value = 0.5;
    } else {
      gainL.gain.value = 1;
      gainR.gain.value = 1;
    }

    src.connect(gainL);
    src.connect(gainR);
    if (buffer.numberOfChannels === 1) {
      gainL.connect(merger, 0, 0);
      gainL.connect(merger, 0, 1);
      gainR.connect(merger, 0, 0);
      gainR.connect(merger, 0, 1);
    } else {
      gainL.connect(merger, 0, 0);
      gainR.connect(merger, 0, 1);
    }

    const dest = offline.createGain();
    merger.connect(dest);

    if (mode === 'voice') {
      const highpass = offline.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = SPEECH_BAND.lowHz;
      highpass.Q.value = 0.71;
      const lowpass = offline.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = SPEECH_BAND.highHz;
      lowpass.Q.value = 0.71;
      dest.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(offline.destination);
    } else {
      const notch = offline.createBiquadFilter();
      notch.type = 'peaking';
      notch.frequency.value = (SPEECH_BAND.lowHz + SPEECH_BAND.highHz) / 2;
      notch.Q.value = 0.9;
      notch.gain.value = -14;
      dest.connect(notch);
      notch.connect(offline.destination);
    }

    src.start();
    return offline.startRendering();
  };

  const [voiceOver, music] = await Promise.all([
    renderMode('voice'),
    renderMode('music'),
  ]);
  return { voiceOver, music };
}

/**
 * VAD sederhana: deteksi segmen bersuara dari AudioBuffer mono berbasis
 * energi RMS bergerak dengan ambang adaptif. Hasil cocok untuk editor
 * transkrip per segmen.
 */
export function detectSpeechSegments(
  buffer: AudioBuffer,
  options: {
    minSegmentMs?: number;
    maxSegmentMs?: number;
    silencePadMs?: number;
    targetSegments?: number;
    bridgeMs?: number;
  } = {}
): AudioSegment[] {
  const minSegmentMs = options.minSegmentMs ?? 700;
  const maxSegmentMs = options.maxSegmentMs ?? 8000;
  const padMs = options.silencePadMs ?? 180;
  const target = options.targetSegments ?? 16;
  const bridgeMs = options.bridgeMs ?? 350;

  const data = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  const frameMs = 40;
  const frameSize = Math.max(1, Math.round((rate * frameMs) / 1000));
  const frames = Math.floor(data.length / frameSize);

  const energies: number[] = [];
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const start = f * frameSize;
    for (let i = 0; i < frameSize; i++) {
      const v = data[start + i] ?? 0;
      sum += v * v;
    }
    energies.push(Math.sqrt(sum / frameSize));
  }

  if (energies.length === 0) return [];

  // Ambang adaptif: rata-rata energi + 0.45 * deviasi, minimal 0.006.
  const mean = energies.reduce((a, b) => a + b, 0) / energies.length;
  const variance =
    energies.reduce((a, b) => a + (b - mean) * (b - mean), 0) / energies.length;
  const std = Math.sqrt(variance);
  const threshold = Math.max(mean + std * 0.45, 0.006);

  // Tahap 1: kumpulkan run bersuara mentah.
  const rawRuns: Array<[number, number]> = [];
  let runStart: number | null = null;
  for (let f = 0; f < frames; f++) {
    const voiced = energies[f] >= threshold;
    if (voiced && runStart === null) runStart = f;
    if (!voiced && runStart !== null) {
      rawRuns.push([runStart, f]);
      runStart = null;
    }
  }
  if (runStart !== null) rawRuns.push([runStart, frames]);

  if (rawRuns.length === 0) return [];

  // Tahap 2: jembatani jeda pendek antar kata/frasa (< bridgeMs) agar
  // ucapan dengan jeda napas alami tidak terpecah jadi segmen terlalu pendek.
  const bridged: Array<[number, number]> = [];
  for (const [s, e] of rawRuns) {
    const last = bridged[bridged.length - 1];
    if (last && (s - last[1]) * frameMs <= bridgeMs) {
      last[1] = e;
    } else {
      bridged.push([s, e]);
    }
  }

  // Tahap 3: potong segmen panjang, terapkan padding & durasi minimum.
  const segments: AudioSegment[] = [];
  const emit = (startFrame: number, endFrame: number) => {
    let s = startFrame;
    while (s < endFrame) {
      let e = Math.min(endFrame, s + Math.ceil(maxSegmentMs / frameMs));
      const startSec = Math.max(0, (s * frameMs - padMs) / 1000);
      const endSec = Math.min(
        buffer.duration,
        (e * frameMs + padMs) / 1000
      );
      if ((endSec - startSec) * 1000 >= minSegmentMs) {
        segments.push({ startSec, endSec, text: '' });
      }
      s = e;
    }
  };
  for (const [s, e] of bridged) emit(s, e);

  // Gabungkan hingga <= target segmen.
  while (segments.length > target) {
    const mid = Math.floor(segments.length / 2);
    const a = segments[mid - 1];
    const b = segments[mid];
    if (a && b) {
      a.endSec = b.endSec;
      a.text = [a.text, b.text].filter(Boolean).join(' ');
      segments.splice(mid, 1);
    } else break;
  }

  return segments;
}

/** Format detik ke mm:ss.d */
export function formatTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const d = Math.floor((sec - Math.floor(sec)) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

/** Format detik ke SRT timecode hh:mm:ss,mmm */
export function formatSrtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(
    s
  ).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/** Susun teks SRT dari segmen. */
export function buildSrt(segments: AudioSegment[]): string {
  return segments
    .map((seg, i) =>
      [
        `${i + 1}`,
        `${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}`,
        seg.text.trim() || '…',
        '',
      ].join('\n')
    )
    .join('\n');
}

/** Susun teks transkrip polos dengan timecode. */
export function buildTranscriptText(segments: AudioSegment[]): string {
  return segments
    .map((seg) => `[${formatTimecode(seg.startSec)}] ${seg.text.trim() || '…'}`)
    .join('\n');
}

/** Unduh Blob sebagai berkas dari sisi klien. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Unduh data URL (frame PNG/JPG) sebagai berkas. */
export function downloadDataUrl(dataUrl: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
