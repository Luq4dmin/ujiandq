# Ujian DTP1183 Ulum Quran

Aplikasi kuiz/ujian satu fail (single-page) untuk **DTP1183 Ulum Quran**. Antara muka Bahasa Melayu, soalan Bahasa Arab, dan skrip jawapan PDF Bahasa Arab.

- **Hosting:** GitHub Pages (statik, tiada pelayan aplikasi)
- **Pangkalan data:** Google Sheets (CSV terbitan awam)
- **Penghantaran markah:** Google Apps Script Web App melalui lajur `link_sheets`

## Fail

| Fail | Tujuan |
|---|---|
| `index.html` | Keseluruhan aplikasi (HTML + CSS + JS) |
| `vendor/jspdf.umd.min.js` | Penjanaan PDF |
| `vendor/html2canvas.min.js` | Render templat PDF (sokongan aksara Arab) |
| `vendor/papaparse.min.js` | Parsing CSV Google Sheets |

Pustaka disimpan secara tempatan supaya aplikasi tidak bergantung pada CDN pihak ketiga.

## Sumber data (Google Sheets)

Semua kandungan diambil daripada satu helaian yang diterbitkan (*Publish to web*) dan dirujuk melalui pemalar di bahagian atas `<script>`:

```js
const SHEET_BASE = 'https://docs.google.com/spreadsheets/d/e/.../pub';
const SHEET_TAJUK_GID = '0';          // konfigurasi
const SHEET_SOALAN_GID = '400525730'; // soalan
```

### Lajur helaian konfigurasi (gid `0`)

| Lajur | Keterangan |
|---|---|
| `kod` | Kod subjek, cth. `DTP1183` |
| `subjek` | Nama subjek, cth. `ULUM QURAN` |
| `semester` | Teks semester pada tajuk |
| `max_time` | Had masa setiap soalan (saat), lalai `180` |
| `pw` | Kata laluan akses (kosong = tiada kunci) |
| `link_sheets` | URL Web App Apps Script untuk simpan markah |
| `link_gdrive` | Pautan Google Drive untuk muat naik PDF |

### Lajur helaian soalan (gid `400525730`)

| Lajur | Keterangan |
|---|---|
| `soalan` | Teks soalan |
| `pilihan_1` … `pilihan_4` | Empat pilihan jawapan |
| `jawapan` | Jawapan betul (1–4) |
| `keterangan` | Penerangan jawapan |

Baris yang tidak lengkap akan diabaikan secara automatik. Bilangan soalan dan had masa pada skrin arahan dikemas kini mengikut data sebenar.

## Pembangunan setempat

Muat turun CSV disekat oleh CORS pada protokol `file://`. Jalankan pelayan statik:

```powershell
python -m http.server 8000
# buka http://localhost:8000/
```

## Markah dan penghantaran

- Jumlah markah tetap **20**; `markah setiap soalan = 20 / bilangan soalan`.
- Selepas kuiz tamat, aplikasi menghantar JSON ke `link_sheets` (jika ditetapkan). Muatan kini turut mengandungi:
  - `submissionId` — pengecam unik setiap percubaan (mengelakkan pendua)
  - `submittedAt` — cap masa ISO
  - `answers` — senarai `{ q, selected, correct }` (indeks asal soalan/pilihan) untuk pengesahan pihak pelayan

## Had keselamatan (penting)

Kerana aplikasi ini **statik sepenuhnya**, perkara berikut *tidak boleh* dijamin:

1. **Kunci jawapan boleh dilihat.** `jawapan` dan `keterangan` dihantar ke pelayar untuk maklum balas segera. Pelajar yang membuka CSV boleh melihat semua jawapan.
2. **Kata laluan bukan perlindungan sebenar.** `pw` dibandingkan di pelayar dan status buka kunci disimpan dalam `localStorage`; ia boleh dipintas.
3. **Markah dihitung di pelayar.** Penghantaran boleh dipalsukan/diulang oleh pengguna yang mahir.

Untuk integriti peperiksaan sebenar, gunakan **Apps Script sebagai backend pengesahan**: hantar `answers` ke webhook, kira semula markah di pelayan menggunakan helaian soalan, dan abaikan markah dari pelayar. Kunci jawapan juga perlu dipindahkan keluar daripada CSV awam.

## Nota operasi

- Pangkalan data: `main` (produksi), `dev` (pembangunan).
- Perubahan kuiz harian boleh dibuat terus dalam Google Sheets tanpa deploy semula.
- Jika muat turun data gagal (rangkaian terputus), skrin akan memaparkan butang **Muat Semula Soalan** untuk mencuba lagi.
- Google Sheets "Publish to web" menyokong CORS (`Access-Control-Allow-Origin: *`), jadi tiada proksi pihak ketiga diperlukan.
