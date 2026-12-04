// "1.234,56" → 1234.56; "80,90" → 80.9; "80.90" → 80.9
export function parseMoney(text) {
  const raw = String(text || '').trim().replace(/[^\d.,]/g, '');
  if (!raw) return NaN;
  let normalized = raw;
  if (raw.includes(',')) normalized = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) normalized = raw.replace(/\./g, ''); // "2.000" = dois mil
  return parseFloat(normalized);
}
