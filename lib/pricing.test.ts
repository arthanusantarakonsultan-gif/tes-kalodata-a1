import assert from 'node:assert/strict';
import test from 'node:test';
import {
  gmvPerThousandViewsWarning,
  gmvPerUnitWarning,
  gmvSalesConsistencyWarning,
  parseIndonesianNumber,
  parseIndonesianPriceRange,
  priceWarning,
  validatePriceFloor,
} from './import-validator';

test('parser harga Indonesia: Rp, ribuan titik, desimal koma, satuan ringkas', () => {
  { const r = parseIndonesianNumber('Rp49.340', { integer: true }); assert.equal(r.ok ? r.value : null, 49340); }
  { const r = parseIndonesianNumber('49.340', { integer: true }); assert.equal(r.ok ? r.value : null, 49340); }
  { const r = parseIndonesianNumber('Rp 1.250.000', { integer: true }); assert.equal(r.ok ? r.value : null, 1_250_000); }
  { const r = parseIndonesianNumber('1,5jt', { integer: true }); assert.equal(r.ok ? r.value : null, 1_500_000); }
  { const r = parseIndonesianNumber('2rb', { integer: true }); assert.equal(r.ok ? r.value : null, 2000); }
  { const r = parseIndonesianNumber('49k', { integer: true }); assert.equal(r.ok ? r.value : null, 49000); }
  { const r = parseIndonesianNumber('12,5', {}); assert.equal(r.ok ? r.value : null, 12.5); }
});

test('parser menolak simbol mata uang asing', () => {
  for (const raw of ['$29', 'USD 29', 'RM 29', 'SGD 29', '€29']) {
    const res = parseIndonesianNumber(raw, { integer: true });
    assert.equal(res.ok, false, raw);
  }
});

test('parser rentang harga menghasilkan priceMin/priceMax', () => {
  const range = parseIndonesianPriceRange('Rp 22.500 - Rp 73.100');
  assert.equal(range.ok, true);
  if (range.ok) {
    assert.equal(range.min, 22500);
    assert.equal(range.max, 73100);
  }
  const single = parseIndonesianPriceRange('Rp 1.250.000');
  assert.equal(single.ok, true);
  if (single.ok) {
    assert.equal(single.min, 1_250_000);
    assert.equal(single.max, 1_250_000);
  }
});

test('validasi harga: minimum Rp 100, warning di atas Rp 500 juta, konsistensi GMV', () => {
  assert.ok(validatePriceFloor(50));
  assert.equal(validatePriceFloor(100), null);
  assert.ok(priceWarning(600_000_000));
  assert.equal(priceWarning(100_000), null);
  assert.ok(gmvPerUnitWarning(1_000_000, 10, 10_000, 20_000));
  assert.equal(gmvPerUnitWarning(150_000, 10, 10_000, 20_000), null);
  assert.ok(gmvSalesConsistencyWarning(500_000, 0));
  assert.equal(gmvSalesConsistencyWarning(500_000, 10), null);
  assert.ok(gmvPerThousandViewsWarning(10_000_000_000, 100));
  assert.equal(gmvPerThousandViewsWarning(1_000_000, 1_000_000), null);
});
