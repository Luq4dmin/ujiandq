const PLACEHOLDER_RE = /\{(maxTime|totalMin|questionCount)\}/g;

export const DEFAULT_ARAHAN = [
  'Log masuk menggunakan nombor matrik dan kod akses kelas anda.',
  'Setiap soalan mempunyai had masa {maxTime} saat. Jika masa tamat, soalan itu dikira salah dan ujian bergerak ke soalan seterusnya.',
  'Jumlah masa keseluruhan ialah {totalMin} minit. Jawapan dihantar secara automatik apabila masa tamat.',
  'Markah dikira dan disahkan oleh pelayan. Dalam mod peperiksaan, jawapan dikunci apabila anda meneruskan ke soalan seterusnya. Dalam mod latihan, maklum balas dan penerangan dipaparkan serta-merta.'
].join('\n');

export const ARAHAN_PLACEHOLDERS = [
  { token: '{maxTime}', label: 'Had masa setiap soalan (saat)' },
  { token: '{totalMin}', label: 'Jumlah masa keseluruhan (minit)' },
  { token: '{questionCount}', label: 'Bilangan soalan' }
];

/**
 * Turns the configured instructions text into render-ready lines.
 * One instruction per line; empty lines are ignored. Supports the
 * {maxTime}, {totalMin} and {questionCount} placeholders.
 */
export function resolveInstructions(arahan, vars = {}) {
  const text = String(arahan == null ? '' : arahan).replace(/\r\n?/g, '\n');
  if (!text.trim()) return [];
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      line.replace(PLACEHOLDER_RE, (match, key) => {
        const value = vars[key];
        return value === null || value === undefined ? '' : String(value);
      })
    );
}
