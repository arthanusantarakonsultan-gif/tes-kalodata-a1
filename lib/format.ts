/**
 * Utilitas format tunggal untuk seluruh UI Katalis.
 * Semua nilai uang Rupiah, pemisah desimal koma, maksimal 1 desimal.
 */

const ID_LOCALE = 'id-ID';

export type FormatNull = '-';

function formatDecimal(value: number, maxDigits = 1): string {
  return new Intl.NumberFormat(ID_LOCALE, {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(value);
}

function compactParts(value: number): { amount: number; suffix: string } {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000_000) return { amount: value / 1_000_000_000_000, suffix: 'T' };
  if (abs >= 1_000_000_000) return { amount: value / 1_000_000_000, suffix: 'M' };
  if (abs >= 1_000_000) return { amount: value / 1_000_000, suffix: 'jt' };
  if (abs >= 1_000) return { amount: value / 1_000, suffix: 'rb' };
  return { amount: value, suffix: '' };
}

/**
 * Format ringkas Rupiah:
 * < 1.000 -> "Rp 750"
 * 1.000 s.d. < 1 juta -> "Rp 49,3 rb"
 * 1 juta s.d. < 1 miliar -> "Rp 5,6 jt"
 * 1 miliar s.d. < 1 triliun -> "Rp 1,2 M"
 * >= 1 triliun -> "Rp 2,4 T"
 */
export function formatCompactIDR(
  amount: number | null | undefined,
  nullValue: string = '-'
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return nullValue;
  }
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  if (abs < 1_000) {
    return `Rp ${new Intl.NumberFormat(ID_LOCALE).format(rounded)}`;
  }

  let parts = compactParts(rounded);
  let scaled = Math.round(parts.amount * 10) / 10;
  // Promosikan satuan bila pembulatan mencapai 1000 (mis. 999.999 -> 1 jt).
  if (Math.abs(scaled) >= 1000) {
    if (parts.suffix === 'rb') {
      parts = { amount: rounded / 1_000_000, suffix: 'jt' };
    } else if (parts.suffix === 'jt') {
      parts = { amount: rounded / 1_000_000_000, suffix: 'M' };
    } else if (parts.suffix === 'M') {
      parts = { amount: rounded / 1_000_000_000_000, suffix: 'T' };
    }
    scaled = Math.round(parts.amount * 10) / 10;
  }
  return `Rp ${formatDecimal(scaled, 1)} ${parts.suffix}`.replace(/\s+$/, '');
}

/** Format Rupiah penuh: "Rp 1.250.000". */
export function formatIDR(
  amount: number | null | undefined,
  nullValue: string = '-'
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return nullValue;
  }
  return `Rp ${new Intl.NumberFormat(ID_LOCALE, {
    maximumFractionDigits: 0,
  }).format(Math.round(amount))}`;
}

/** Format angka non-uang: "24,8 jt", "6,9 jt", "33,2 rb". */
export function formatCompactNumber(
  value: number | null | undefined,
  nullValue: string = '-'
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return nullValue;
  }
  const rounded = Math.round(value);
  if (Math.abs(rounded) < 1_000) {
    return new Intl.NumberFormat(ID_LOCALE).format(rounded);
  }

  let parts = compactParts(rounded);
  let scaled = Math.round(parts.amount * 10) / 10;
  if (Math.abs(scaled) >= 1000) {
    if (parts.suffix === 'rb') parts = { amount: rounded / 1_000_000, suffix: 'jt' };
    else if (parts.suffix === 'jt') parts = { amount: rounded / 1_000_000_000, suffix: 'M' };
    else if (parts.suffix === 'M') parts = { amount: rounded / 1_000_000_000_000, suffix: 'T' };
    scaled = Math.round(parts.amount * 10) / 10;
  }
  return `${formatDecimal(scaled, 1)} ${parts.suffix}`.trim();
}

/** "Rp 33 per 1.000 tayangan" — null bila views kosong/nol. */
export function formatGmvPerThousandViews(
  estimatedGmv: number | null | undefined,
  views: number | null | undefined
): string | null {
  if (
    estimatedGmv === null ||
    estimatedGmv === undefined ||
    !Number.isFinite(estimatedGmv) ||
    views === null ||
    views === undefined ||
    !Number.isFinite(views) ||
    views <= 0
  ) {
    return null;
  }
  const perThousand = (estimatedGmv / views) * 1000;
  return `Rp ${new Intl.NumberFormat(ID_LOCALE, { maximumFractionDigits: 0 }).format(
    Math.round(perThousand)
  )} per 1.000 tayangan`;
}

/** Kisaran harga produk: "Rp 22.500 - Rp 73.100". */
export function formatPriceRange(
  priceMin: number | null | undefined,
  priceMax: number | null | undefined
): string {
  const min = priceMin ?? null;
  const max = priceMax ?? null;
  if (min === null && max === null) return '-';
  if (min !== null && max !== null && min !== max) {
    return `${formatIDR(min)} - ${formatIDR(max)}`;
  }
  return formatIDR(min ?? max);
}

/** Waktu relatif berbahasa Indonesia, mis. "Diposting 6 hari yang lalu". */
export function formatRelativeTime(
  iso: string | null | undefined,
  now: Date = new Date()
): string {
  if (!iso) return '-';
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return '-';

  const diffMs = target.getTime() - now.getTime();
  const absMs = Math.abs(diffMs);
  const minutes = Math.round(absMs / 60_000);
  const hours = Math.round(absMs / 3_600_000);
  const days = Math.round(absMs / 86_400_000);
  const weeks = Math.round(absMs / 604_800_000);
  const months = Math.round(absMs / 2_629_800_000);
  const years = Math.round(absMs / 31_557_600_000);

  let value = 0;
  let unit: Intl.RelativeTimeFormatUnit = 'day';
  if (minutes < 1) {
    value = 0;
    unit = 'minute';
  } else if (minutes < 60) {
    value = minutes;
    unit = 'minute';
  } else if (hours < 24) {
    value = hours;
    unit = 'hour';
  } else if (days < 7) {
    value = days;
    unit = 'day';
  } else if (weeks < 5) {
    value = weeks;
    unit = 'week';
  } else if (months < 12) {
    value = months;
    unit = 'month';
  } else {
    value = years;
    unit = 'year';
  }

  const rtf = new Intl.RelativeTimeFormat('id', { numeric: 'auto' });
  const sign = diffMs < 0 ? -1 : 1;
  return rtf.format(sign * value, unit);
}

/** "Diposting 6 hari yang lalu". */
export function formatPostedAgo(
  iso: string | null | undefined,
  now: Date = new Date()
): string {
  if (!iso) return 'Tanggal tidak tersedia';
  const rel = formatRelativeTime(iso, now);
  if (rel === '-') return 'Tanggal tidak tersedia';
  return `Diposting ${rel}`;
}

/** Durasi "00:25" atau "1:02" dari detik. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '-';
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Persen dengan koma desimal: "3,5%". */
export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  return `${formatDecimal(value, 1)}%`;
}

/** Pertumbuhan dengan tanda: "+34,5%". */
export function formatGrowth(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatDecimal(value, 1)}%`;
}

/** Komisi: "15%". */
export function formatCommission(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Tidak tersedia';
  }
  return `${formatDecimal(value, 1)}%`;
}

/** Rating: "4,9". */
export function formatRating(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  return formatDecimal(value, 1);
}
