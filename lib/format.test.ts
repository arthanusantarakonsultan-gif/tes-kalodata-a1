import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCompactIDR,
  formatCompactNumber,
  formatGmvPerThousandViews,
  formatIDR,
  formatPostedAgo,
  formatPriceRange,
  formatRelativeTime,
} from './format';

test('formatCompactIDR memakai satuan Indonesia (rb/jt/M/T)', () => {
  assert.equal(formatCompactIDR(750), 'Rp 750');
  assert.equal(formatCompactIDR(999), 'Rp 999');
  assert.equal(formatCompactIDR(1000), 'Rp 1 rb');
  assert.equal(formatCompactIDR(49340), 'Rp 49,3 rb');
  assert.equal(formatCompactIDR(999999), 'Rp 1 jt');
  assert.equal(formatCompactIDR(1_000_000), 'Rp 1 jt');
  assert.equal(formatCompactIDR(5_600_000), 'Rp 5,6 jt');
  assert.equal(formatCompactIDR(999_999_999), 'Rp 1 M');
  assert.equal(formatCompactIDR(1_000_000_000), 'Rp 1 M');
  assert.equal(formatCompactIDR(1_200_000_000), 'Rp 1,2 M');
  assert.equal(formatCompactIDR(999_999_999_999), 'Rp 1 T');
  assert.equal(formatCompactIDR(1_000_000_000_000), 'Rp 1 T');
  assert.equal(formatCompactIDR(2_400_000_000_000), 'Rp 2,4 T');
  assert.equal(formatCompactIDR(null), '-');
  assert.equal(formatCompactIDR(undefined), '-');
  assert.equal(formatCompactIDR(Number.NaN), '-');
});

test('formatIDR memakai pemisah ribuan titik tanpa desimal', () => {
  assert.equal(formatIDR(89000), 'Rp 89.000');
  assert.equal(formatIDR(1_250_000), 'Rp 1.250.000');
  assert.equal(formatIDR(0), 'Rp 0');
  assert.equal(formatIDR(null), '-');
});

test('formatCompactNumber memakai rb/jt/M dan koma desimal', () => {
  assert.equal(formatCompactNumber(999), '999');
  assert.equal(formatCompactNumber(1000), '1 rb');
  assert.equal(formatCompactNumber(24_800_000), '24,8 jt');
  assert.equal(formatCompactNumber(6_900_000), '6,9 jt');
  assert.equal(formatCompactNumber(33_200), '33,2 rb');
  assert.equal(formatCompactNumber(1_250_000_000), '1,3 M');
  assert.equal(formatCompactNumber(null), '-');
});

test('formatGmvPerThousandViews menghitung di klien dan null saat views kosong', () => {
  assert.equal(formatGmvPerThousandViews(33_000_000, 1_000_000), 'Rp 33.000 per 1.000 tayangan');
  assert.equal(formatGmvPerThousandViews(50_000, 0), null);
  assert.equal(formatGmvPerThousandViews(null, 1000), null);
  assert.equal(formatGmvPerThousandViews(1000, null), null);
});

test('formatPriceRange menampilkan kisaran Rupiah', () => {
  assert.equal(formatPriceRange(22500, 73100), 'Rp 22.500 - Rp 73.100');
  assert.equal(formatPriceRange(50000, 50000), 'Rp 50.000');
  assert.equal(formatPriceRange(null, null), '-');
});

test('formatRelativeTime berbahasa Indonesia', () => {
  const now = new Date('2026-12-18T00:00:00.000Z');
  assert.equal(formatRelativeTime('2026-12-12T00:00:00.000Z', now), '6 hari yang lalu');
  assert.equal(formatRelativeTime('2026-12-18T00:00:00.000Z', now), 'menit ini');
  assert.equal(formatPostedAgo('2026-12-12T00:00:00.000Z', now), 'Diposting 6 hari yang lalu');
  assert.equal(formatPostedAgo(null), 'Tanggal tidak tersedia');
});
