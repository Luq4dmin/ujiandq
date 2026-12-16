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

Helaian ini **diterbitkan** dan boleh dibaca sesiapa. Jangan simpan kod akses di sini.

| Lajur | Keterangan |
|---|---|
| `kod` | Kod subjek, cth. `DTP1183` |
| `subjek` | Nama subjek, cth. `ULUM QURAN` |
| `semester` | Teks semester pada tajuk |
| `max_time` | Had masa setiap soalan (saat), lalai `180` |
| `mode` | `practice` (lalai) atau `exam` |
| `total_min` | Had masa keseluruhan percubaan (minit), lalai `120` |
| `link_sheets` | URL Web App Apps Script untuk simpan markah |
| `link_gdrive` | Pautan Google Drive untuk muat naik PDF |

`pw` tidak lagi digunakan oleh backend. Kod akses kini disimpan dalam tab **Settings** yang tidak diterbitkan.

### Tab peribadi (jangan diterbitkan)

| Tab | Lajur | Keterangan |
|---|---|---|
| `Settings` | `key`, `value` | Tetapan pelayan: `access_code`, `code_mode`, `require_roster` |
| `Roster` | `matric`, `name`, `className`, `code`, `active` | Senarai putih pelajar; `code` hanya untuk mod per-student |
| `Attempts` | `token`, `matric`, `start`, `expires`, `orderJson`, `used`, `score` | Satu baris setiap percubaan |
| `Submissions` | lihat `setupTestData()` | Satu baris setiap penghantaran, markah dikira pelayan |

Tetapan `Settings`:

| Key | Nilai | Keterangan |
|---|---|---|
| `access_code` | teks | **Satu** kod untuk seluruh kelas (wajib dalam mod shared) |
| `code_mode` | `shared` (lalai) / `per_student` | `shared` = satu kod + roster; `per_student` = kod unik setiap pelajar |
| `require_roster` | `ya` (lalai) / `tidak` | `ya` = hanya matrik dalam `Roster` diterima; `tidak` = pendaftaran sendiri dibenarkan |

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
- **Keadaan semasa:** pelayar masih mengira markah dan menghantar JSON lama ke `link_sheets`. Backend menerima muatan lama sebagai `LEGACY_UNVERIFIED` supaya markah tidak hilang semasa peralihan.
- **Sasaran selepas integrasi front-end:** aliran `start` → `submit` melalui Apps Script.
  - `start`: pelayar hantar `matric` + `code`; pelayan sahkan kod/roster, cipta token percubaan, pulangkan soalan (tanpa kunci jawapan dalam mod `exam`).
  - `submit`: pelayar hantar `token`, `matric`, `answers`; pelayan kira semula markah daripada tab `Soalan` dan tulis ke `Submissions`. Markah pelayar diabaikan.
  - Jawapan dihantar sebagai `q:sel` (indeks 0-based; `-1` atau tiada = tidak dijawab).
  - Respons menggunakan JSONP GET (`?action=start|submit&callback=...`) atau POST `text/plain` untuk `curl`.
  - `submit` diterima sehingga 2 minit selepas `expires` (kelonggaran masa penghantaran).

## Model akses (shared code + roster)

- **Satu kod untuk kelas** disimpan dalam `Settings!access_code`. Kod tidak diterbitkan.
- Pelajar memasukkan **matrik + kod**. Nama dan kelas diambil daripada `Roster`, bukan daripada pelayar.
- Hanya matrik dalam `Roster` (dan `active` bukan `tidak`) diterima.
- Setiap matrik hanya boleh mencuba **sekali**; percubaan yang belum dihantar boleh disambung semula sehingga tamat masa.
- Risiko: sesiapa yang tahu kod boleh menggunakan matrik rakan. Ini dikesan jika pelajar asal tidak dapat memulakan percubaan.
- Untuk mod kod unik setiap pelajar, tukar `Settings!code_mode` kepada `per_student` dan isi lajur `code` dalam `Roster`.

## Deployment backend (Apps Script)

1. Buka spreadsheet ujian → **Extensions → Apps Script**.
2. Tampal kandungan `apps-script/Code.gs` ke `Code.gs`.
3. Jalankan `setupTestData` sekali (tab `Settings`, `Roster`, `Attempts`, `Submissions` akan dicipta/dipastikan).
4. Isi `Settings!B2` dengan kod akses kelas dan tambah pelajar dalam `Roster!A:E`.
5. Pastikan tab `Settings`, `Soalan`, `Roster`, `Attempts`, `Submissions` **tidak** diterbitkan.
6. **Deploy → New deployment → Web app**; *Execute as* **Me**, *Who has access* **Anyone**.
7. Uji dengan `curl`:
   - `?action=ping`
   - `?action=start&matric=...&code=...`
   - `?action=submit&token=...&matric=...&answers=0:1,1:2`
8. Selepas setiap perubahan kod, **Deploy → Manage deployments → Edit → New version**.

## Had keselamatan (penting)

Sehingga integrasi front-end selesai, aplikasi ini masih **statik sepenuhnya** dan perkara berikut belum dijamin:

1. **Kunci jawapan masih diterbitkan.** `jawapan` dan `keterangan` masih berada dalam CSV awam (`Soalan` diterbitkan) untuk maklum balas segera. Pelajar boleh melihat semua jawapan.
2. **`pw` di Config bukan perlindungan sebenar.** Ia dibandingkan di pelayar dan status buka kunci disimpan dalam `localStorage`; ia boleh dipintas. Jangan gunakan nilai sebenar; kod akses sebenar berada dalam `Settings` peribadi.
3. **Markah masih dikira di pelayar** sehingga front-end bertukar kepada aliran `start`/`submit`.

Selepas integrasi: hentikan penerbitan tab `Soalan`, buang `pw` daripada `Config` yang diterbitkan, dan pastikan mod `exam` tidak menghantar `correct`/`explanation` kepada pelayar.

## Nota operasi

- Pangkalan data: `main` (produksi), `dev` (pembangunan).
- Perubahan kuiz harian boleh dibuat terus dalam Google Sheets tanpa deploy semula.
- Jika muat turun data gagal (rangkaian terputus), skrin akan memaparkan butang **Muat Semula Soalan** untuk mencuba lagi.
- Google Sheets "Publish to web" menyokong CORS (`Access-Control-Allow-Origin: *`), jadi tiada proksi pihak ketiga diperlukan.
