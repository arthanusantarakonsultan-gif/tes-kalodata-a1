/**
 * Ekstraksi Product ID aman di sisi klien (8-24 digit) tanpa import server-store.
 */
export function extractProductIdFromInput(raw: string): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const urlMatch = text.match(/\/product\/(\d{8,24})/i);
  if (urlMatch) return urlMatch[1];
  const digits = text.match(/(\d{8,24})/);
  return digits ? digits[1] : '';
}
