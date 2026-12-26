# UjianDQ — Ulum Quran · Sistem Penilaian

Aplikasi kuiz/ujian moden untuk **Ulum Quran** (contoh kod subjek DTP1183 / DTP2193 / ULQ2193) dengan:

- **Antara muka:** Vue 3 + Vite + Tailwind CSS (hash router, responsif desktop & mudah alih, tema terang kemas)
- **Hosting:** GitHub Pages (statik, tanpa pelayan aplikasi berasingan)
- **Backend:** Google Apps Script Web App + Google Sheets (authoritative grader — markah dikira di pelayan)
- **Panel admin:** `/#/admin` untuk mengurus **Konfigurasi**, **Soalan**, **Pelajar**, **Tetapan Akses** dan **Keputusan** tanpa menyunting spreadsheet secara manual
- **Keputusan pensyarah:** analisis ringkas mengikut sesi, butiran jawapan pelajar, muat turun **PDF** seorang pelajar dan **ZIP** semua pelajar (dijana di pelayar)
- **Sesi ujian:** arkib sesi semasa & mula sesi baharu tanpa memadam keputusan lama

---

## Struktur repositori

```text
index.html, assets/        Output build Vite (committed; dihidangkan oleh GitHub Pages)
app/                       Sumber front-end Vue 3 + Vite + Tailwind CSS v4
  src/lib/api.js           Klien API (POST text/plain JSON ke Apps Script)
  src/lib/pdf.js           Penjana skrip jawapan PDF pensyarah (jsPDF + html2canvas, fon Amiri)
  src/lib/questions.js     Normalisasi/pengesahan soalan + parser import TSV/CSV
  src/lib/results.js       Normalisasi butiran jawapan untuk paparan & PDF
  src/lib/instructions.js  Pemproses arahan ujian ({maxTime}, {totalMin}, {questionCount})
  src/lib/roster.js        Parser import Pelajar (TSV/CSV/titik koma)
  src/views/QuizView.vue   Aliran pelajar: log masuk → jawab → hantar → keputusan
  src/views/AdminView.vue  Aliran admin: log masuk → dashboard
  src/components/quiz/     QuizLogin, QuizRunner, QuizResult
  src/components/admin/    AdminLogin, AdminDashboard, AdminConfigTab, AdminQuestionsTab,
                           AdminRosterTab, AdminSettingsTab, AdminResultsTab
apps-script/Code.gs        Backend Apps Script v2.0.0 (satu fail, tampal ke editor Apps Script)
tests/                     Unit test logik tulen backend (node:test, tanpa dependensi)
  helpers/load-code.js     Memuatkan Code.gs dalam vm sandbox dengan perkhidmatan Apps Script dipalsukan
  *.test.js                parseAnswers_, normalizeQuestionsInput_, submissionSummary_, helper validasi, dll.
package.json (root)        Skrip `npm test` untuk test suite backend sahaja (tiada build di root)
```

> Jangan edit `index.html` atau `assets/` secara manual. Semua perubahan UI dibuat dalam `app/` dan dibina semula.

---

## Pembangunan setempat

Keperluan: [Bun](https://bun.sh/) (disyorkan) atau Node.js 20+.

```powershell
cd app
bun install
bun run dev      # pelayan pembangunan Vite (lalai http://localhost:5173)
bun run build    # bina ke root repo: index.html + assets/
```

- `bun run build` menulis output ke **root repositori** (`outDir: '..'`, `base: './'`) supaya GitHub Pages terus menghidangkan dari branch root tanpa perubahan tetapan Pages.
- Folder `assets/` lama dipadam automatik setiap kali build.
- Untuk menguji terhadap backend Apps Script yang berbeza tanpa mengubah kod, tetapkan `VITE_BACKEND_URL`:

```powershell
$env:VITE_BACKEND_URL = 'https://script.google.com/macros/s/<DEPLOY_ID>/exec'
bun run build
```

- URL backend lalai dipin dalam `app/src/lib/api.js` (`DEFAULT_BACKEND_URL`).

### Ujian unit backend (`Code.gs`)

Backend diuji **terhadap kod produksi sebenar** — tiada kod diekstrak atau diduplikasi:

- `tests/helpers/load-code.js` memuatkan `apps-script/Code.gs` dalam `vm` sandbox Node dengan
  perkhidmatan Apps Script dipalsukan (gagal dengan ralat jelas jika disentuh) — untuk ujian
  logik tulen (`parseAnswers_`, `normalizeQuestionsInput_`, `submissionSummary_`,
  `safeCell_`, `timingSafeEqual_`, pengurusan sesi, dll.).
- `tests/helpers/sheet-mock.js` menambah mock `SpreadsheetApp`/`LockService` in-memory
  (termasuk jam boleh-kawal `__setNow`) supaya aliran penuh `submitAttempt_` — pemarkahan,
  tetingkap grace 2 minit, identiti dari Roster, mod exam tanpa bocor kunci jawapan, dan
  penulisan semula tab Attempts/Submissions — boleh diuji tanpa Google Sheets.

```powershell
npm test         # semua 71 ujian (node --test, Node.js 20+)
npm run test:watch
```

- Diperlukan **Node.js** sahaja (tiada pakepanan; menggunakan `node:test` terbina dalam).
- Jika anda mengubah `Code.gs` (terutamanya kontrak tab: nama, header, susunan lajur),
  kemas kini mock dalam `tests/helpers/sheet-mock.js` dan fixture dalam `tests/*.test.js`.
- Mock ini lokal sahaja — ia **tidak** menyentuh Google Sheet produksi anda.


### Deployment GitHub Pages

```powershell
cd app
bun run build
cd ..
git add index.html assets app apps-script README.md .gitignore
git commit -m "..."
git push
```

GitHub Pages menghidangkan `index.html` + `assets/` dari branch yang dikonfigurasi (tiada perubahan tetapan diperlukan). Aplikasi menggunakan **hash router**, jadi `/#/admin` berfungsi terus tanpa konfigurasi 404 SPA.

**Build-drift check** — kerana bundle dibina terus ke root repo, bundle yang committed mesti sepadan dengan `app/`. Workflow GitHub Actions `Build drift check` (pada push/PR ke `main`/`dev`) membina semula dan gagal jika ada perbezaan. Untuk check tempatan:

```powershell
node scripts/check-build-drift.mjs
```

---

## Backend Apps Script v2.0.0

> **Penting sebelum naik taraf:** buat salinan sandaran (backup) spreadsheet terlebih dahulu. `setupTestData` menambah lajur/tab baharu secara idempotent dan tidak memadam data lama, tetapi sandaran tetap disyorkan.

### Pemasangan / kemas kini

1. Buka spreadsheet ujian → **Extensions → Apps Script**.
2. Tampal keseluruhan kandungan `apps-script/Code.gs` ke `Code.gs` (ganti versi lama).
3. **Project Settings → Script Properties** → pastikan sifat:
   - `ADMIN_PASSWORD` — kata laluan admin/lecturer (contoh: kata laluan panjang & unik). Jangan simpan dalam spreadsheet atau kod front-end.
   - `ADMIN_SESSIONS` — **jangan** isi manual; backend mengurus token sesi admin di sini.
   - (Pilihan) `SPREADSHEET_ID` — jika skrip tidak terikat terus kepada spreadsheet ujian.
4. Jalankan fungsi `setupTestData` sekali dari editor (**Run**). Ia:
   - memastikan tab `Settings`, `Roster`, `Soalan`, `Attempts`, `Submissions` dan `Sesi` wujud;
   - menambah lajur `Config!arahan` (default arahan tanpa langkah PDF/Drive jika kosong);
   - menambah `Attempts!session_id` (lajur 8), `Submissions!session_id` (lajur 15) dan `Submissions!mode` (lajur 16);
   - mencipta sesi aktif pertama (`sesi-1`, nama `Sesi 1`), menyimpan `Settings!active_session_id` dan snapshot config/soalan;
   - menandakan baris `Attempts`/`Submissions` lama tanpa `session_id` dengan sesi aktif.
5. **Deploy → New deployment → Web app**
   - *Execute as:* **Me**
   - *Who has access:* **Anyone**
   - Salin URL `/exec` dan pastikan ia sepadan dengan `DEFAULT_BACKEND_URL` dalam `app/src/lib/api.js` (atau tetapkan `VITE_BACKEND_URL` semasa build).
6. Selepas setiap perubahan kod: **Deploy → Manage deployments → Edit (pensel) → New version → Deploy**.

> Aplikasi menggunakan POST `Content-Type: text/plain` membawa JSON (cth. `{"action":"start","matric":"...","code":"..."}`) kerana Apps Script tidak menyokong preflight CORS. Semua tindakan awam dan admin melalui laluan POST ini. Laluan GET lama (`ping`, `public_config`, `start`, `submit`) masih wujud untuk keserasian.

### Tindakan API (`action` dalam badan JSON)

| Tindakan | Awam/Admin | Keterangan |
|---|---|---|
| `ping` | Awam | Semakan versi (`2.0.0`) & masa pelayan |
| `public_config` | Awam | Konfigurasi paparan (`kod`, `subjek`, `semester`, `maxTime`, `totalMin`, `arahan`, `mode`), `questionCount`, `totalMarks`, `serverTime` — tanpa rahsia |
| `start` | Awam | `{matric, code}` → sahkan kod + roster, cipta/sambung percubaan **dalam sesi aktif**, pulangkan token, `expires`, `serverTime`, susunan soalan dan soalan (tanpa `correct`/`explanation` dalam mod `exam`) |
| `submit` | Awam | `{token, matric, answers}` → pelayan kira semula markah menggunakan `Soalan` semasa dan snapshot identiti/config sesi aktif; `details` (termasuk teks soalan, pilihan, jawapan dipilih/betul, penerangan) hanya dipulangkan dalam mod `practice` |
| `admin_login` | Admin | `{password}` → `{token, expiresAt}`; ralat `ADMIN_LOGIN` / `ADMIN_NOT_SET` |
| `admin_logout` | Admin | `{token}` → batalkan sesi |
| `admin_bootstrap` | Admin | Muat config, settings, roster, `session`, `sessions`, `passwordSet`, `serverTime` |
| `admin_save_config` | Admin | Simpan config (`kod`, `subjek`, `semester`, `max_time`, `total_min`, `mode`, `arahan`) dengan pengesahan pelayan; `arahan` maksimum 4000 aksara (boleh kosong) |
| `admin_save_settings` | Admin | Simpan `access_code`, `code_mode`, `require_roster` |
| `admin_save_roster` | Admin | Simpan keseluruhan roster (normalisasi matrik huruf besar, semak pendua, had 1000 baris) |
| `admin_change_password` | Admin | `{token, currentPassword, newPassword}` → tukar `ADMIN_PASSWORD`, **putarkan semua sesi**, pulangkan token baharu |
| `admin_get_questions` | Admin | `{token}` → `{questions, questionCount, activeAttempts, session}` |
| `admin_save_questions` | Admin | `{token, questions}` → ganti senarai `Soalan` (maks 500 soalan; setiap soalan: teks ≤ 2000, 4 pilihan ≤ 500 setiap satu, jawapan betul 1–4 / `correct` 0–3, keterangan ≤ 2000); ditolak dengan kod `ACTIVE_ATTEMPTS` jika ada percubaan aktif dalam sesi semasa |
| `admin_results` | Admin | `{token, sessionId}` → `{sessions, activeSessionId, sessionId, submissions}`; `sessionId` boleh ID sesi, kosong (sesi aktif) atau `all` |
| `admin_result_detail` | Admin | `{token, row}` → `{submission, details}`; `details` diperkaya daripada snapshot sesi jika rekod lama hanya ada `q/selected/correct` |
| `admin_archive_session` | Admin | `{token, newName?, force?}` → arkib sesi aktif & mula sesi baharu; tanpa `force:true` ia menolak dengan `ACTIVE_ATTEMPTS` jika masih ada percubaan terbuka; `force:true` menamatkan percubaan aktif tanpa markah (`used=true`, `score=''`), mengekalkan semua `Attempts`/`Submissions`, mengosongkan `Soalan` untuk sesi baharu (mod 1A) |

Semua tindakan admin (kecuali `admin_login`) memerlukan `token` dalam badan POST. Token tidak sah/tamat tempoh memulangkan `{ok:false, code:'ADMIN_AUTH', ...}` dan UI admin akan kembali ke skrin log masuk. Muatan lama (`submit` tanpa token) masih diterima sebagai `LEGACY_UNVERIFIED` untuk kesinambungan.

Token sesi admin: rawak, sah **4 jam**, maksimum **20 sesi** aktif, disimpan dalam Script Property `ADMIN_SESSIONS`. Log masuk admin mempunyai kelewatan kecil (800 ms) untuk melambatkan cubaan teka.

---

## Sumber data (Google Sheets)

| Tab | Status | Lajur |
|---|---|---|
| `Config` | Boleh diterbitkan (paparan sahaja) | `kod`, `subjek`, `semester`, `max_time`, `total_min`, `mode`, `arahan` (+ `link_gdrive`, `link_sheets` lama diabaikan) |
| `Soalan` | **Peribadi — jangan terbitkan** | `soalan`, `pilihan_1` … `pilihan_4`, `jawapan` (1–4), `keterangan` |
| `Settings` | **Peribadi — jangan terbitkan** | `key`, `value`: `access_code`, `code_mode` (`shared`/`per_student`), `require_roster` (`ya`/`tidak`), `active_session_id` |
| `Roster` | **Peribadi — jangan terbitkan** | `matric`, `name`, `className`, `code`, `active` (`ya`/`tidak`) |
| `Sesi` | **Peribadi** | `id`, `nama`, `status` (`aktif`/`arkib`), `created_at`, `archived_at`, `kod`, `subjek`, `semester`, `mode`, `max_time`, `total_min`, `arahan`, `questions_json`, `attempt_count`, `submission_count` |
| `Attempts` | **Peribadi** | `token`, `matric`, `start`, `expires`, `orderJson`, `used`, `score`, `session_id` |
| `Submissions` | **Peribadi** | `submittedAt`, `token`, `matric`, `name`, `className`, `kod`, `subject`, `semester`, `score`, `percentage`, `correct`, `incorrect`, `time`, `detailsJson`, `session_id`, `mode` |

- Nilai `Config` diambil melalui `public_config` (bukan CSV terbitan awam); front-end tidak membaca CSV `Config`/`Soalan`.
- Lajur lama `link_gdrive` / `link_sheets` dikekalkan untuk keserasian tetapi **diabaikan** dan tidak lagi dipaparkan atau dihantar oleh API awam.
- Baris `Soalan` yang tidak lengkap diabaikan secara automatik semasa memuatkan soalan.
- Jumlah markah tetap **20**; markah setiap soalan = `20 / bilangan soalan` (dibundarkan 1 tempat perpuluhan).
- **Arahan Ujian** (`Config!arahan`): satu baris = satu arahan. Placeholder disokong: `{maxTime}` (saat setiap soalan), `{totalMin}` (minit keseluruhan), `{questionCount}` (bilangan soalan). Teks kosong menyembunyikan keseluruhan bahagian Arahan pada skrin log masuk.
- Setiap `Attempts`/`Submissions` bertanda `session_id`; pelajar hanya boleh mencuba **sekali dalam setiap sesi**, jadi sesi baharu membolehkan percubaan baharu walaupun pelajar pernah menghantar dalam sesi lama. Rekod tanpa `session_id` dianggap milik sesi aktif semasa dibaca dan dipinkan kepada sesi yang diarkibkan semasa arkib.

---

## Aliran ujian

1. **Log masuk** — pelajar memasukkan matrik + kod akses kelas. Konfigurasi subjek, bilangan soalan, jumlah markah, had masa, mod dan **Arahan Ujian** (jika diisi) dipaparkan daripada `public_config`.
2. **Mula / sambung** — `start` mencipta percubaan baharu atau menyambung percubaan belum tamat untuk matrik yang sama **dalam sesi aktif** (susunan soalan dan token digunakan semula).
3. **Menjawab**
   - **Mod latihan (`practice`):** maklum balas segera (betul/salah + penerangan), markah dikemas kini serta-merta, masa tamat setiap soalan mengunci soalan dan membenarkan soalan seterusnya.
   - **Mod peperiksaan (`exam`):** tiada maklum balas segera; jawapan dikunci apabila menekan **Seterusnya**; panel sisi menyediakan navigasi & semakan soalan terkunci; pengesahan sebelum hantar. Kunci jawapan **tidak** dihantar ke pelayar.
4. **Hantar** — `submit` mengira markah di pelayan. Jika rangkaian gagal, jawapan disimpan dalam `localStorage` (kunci mengikut token percubaan) dan butang **Cuba Hantar Semula** dipaparkan.
5. **Keputusan** — markah disahkan pelayan dan pengesahan **“Jawapan telah dihantar”** dipaparkan. Semakan jawapan terperinci hanya dipaparkan dalam mod latihan; mod peperiksaan memaparkan ringkasan sahaja. **Muat turun PDF/Google Drive untuk pelajar telah dibuang**; pensyarah memuat turun skrip jawapan daripada panel admin.
6. **Pemasa keseluruhan** — disegerakkan dengan `expires`/`serverTime` pelayan; apabila tamat, jawapan dihantar automatik. Pemasa setiap soalan disimpan setempat supaya kekal selepas muat semula halaman.

### Model akses & keselamatan

- **Kod akses bersama** (`Settings!access_code`, mod `shared`, lalai) + **senarai putih `Roster`**. Pelajar dalam `Roster` dengan `active` bukan `tidak` sahaja diterima. Nama & kelas diambil daripada `Roster`, bukan pelayar.
- Mod `per_student` turut disokong: setiap pelajar mempunyai `code` sendiri dalam `Roster` (gunakan tab Tetapan Akses di panel admin untuk bertukar).
- `require_roster = tidak` membenarkan pendaftaran sendiri (tidak disyorkan untuk peperiksaan; UI admin memberi amaran).
- Setiap matrik hanya boleh mencuba **sekali dalam setiap sesi**; percubaan yang belum dihantar boleh disambung sehingga tamat masa. Mengarkibkan sesi & memulakan sesi baharu membolehkan pelajar mencuba semula dalam sesi baharu.
- Kunci jawapan dan penerangan tidak pernah sampai ke pelayar dalam mod `exam`.
- Markah pelayar diabaikan sepenuhnya; pelayan mengira semula daripada `Soalan` semasa.
- `ADMIN_PASSWORD` dan token sesi hanya wujud dalam Script Properties; UI admin menyimpan token dalam `sessionStorage` (bukan `localStorage`) dan mengosongkannya apabila log keluar, tamat sesi, atau kata laluan ditukar.
- **Had:** ini aplikasi statik + Apps Script tanpa pengguna berdaftar; sesiapa yang tahu kod akses kelas boleh menggunakan matrik rakan yang belum mencuba. Gunakan kod kelas yang kuat, pantau `Attempts`/`Submissions`, dan tukar kod selepas peperiksaan jika perlu.

---

## Panel admin (`/#/admin`)

1. Tetapkan `ADMIN_PASSWORD` dalam **Project Settings → Script Properties** (lihat di atas).
2. Buka `https://<halaman-anda>/#/admin`, log masuk dengan kata laluan admin.
3. Susun atur: **sidebar 248px** dengan kad sesi aktif, kiraan dan penunjuk perubahan belum disimpan pada desktop; **kepala melekat + tab boleh tatal mendatar** pada mudah alih. Semua tab direka muat tanpa tatal mendatar pada lebar 390px.
4. **Konfigurasi**
   - **Maklumat Subjek:** kod subjek, nama subjek, semester.
   - **Masa & Mod Ujian:** had masa setiap soalan (10–3600 saat), jumlah masa keseluruhan (1–600 minit), mod (`Latihan`/`Peperiksaan`).
   - **Arahan Ujian:** teks bebas (satu baris satu arahan, maks 4000 aksara) dengan butang sisip placeholder (`{maxTime}`, `{totalMin}`, `{questionCount}`) dan pratonton langsung. Kosongkan untuk menyembunyikan bahagian arahan pada skrin log masuk.
   - **Sesi Ujian:** paparan sesi aktif (nama, bilangan soalan/pelajar/percubaan/keputusan), amaran percubaan aktif, butang **Urus Soalan**, dan **Arkib Sesi & Mula Sesi Baharu**.
   - Pautan Google Drive / Sheet telah dibuang daripada UI dan konfigurasi.
5. **Soalan**
   - Tambah, sunting, susun semula (naik/turun) dan padam soalan; setiap soalan mempunyai 4 pilihan jawapan, satu jawapan betul dan keterangan pilihan (Arab RTL dipaparkan dengan baik).
   - **Import pukal** TSV (tampal terus dari Excel/Google Sheets), CSV atau titik koma dengan pratonton, pengesahan baris dan pilihan **Ganti senarai sedia ada**:
     - Susunan tanpa pengepala: `soalan, pilihan_1, pilihan_2, pilihan_3, pilihan_4, jawapan, keterangan`.
     - Pengepala yang dikenali (boleh susun semula): `soalan`/`question`, `pilihan_1..4`/`pilihan 1..4`, `jawapan`/`jawab`/`correct` (1–4), `keterangan`/`penjelasan`/`explanation` (pilihan).
     - Baris tidak sah dilaporkan dengan nombor baris dan diabaikan; had 500 soalan.
   - Perubahan belum disimpan ditanda; butang **Simpan Soalan** & **Set Semula** melekat. Jika masih ada percubaan aktif dalam sesi semasa, editor **dikunci** dan pelayan turut menolak simpanan dengan `ACTIVE_ATTEMPTS`.
6. **Pelajar** — cari/tapis pelajar, tambah baris, edit inline (matrik, nama, kelas, kod, status aktif), padam baris, atau **Import** pukal:
   - Tampal TSV (terus dari Google Sheets/Excel), CSV atau teks dipisahkan titik koma.
   - Pengepala yang dikenali: `matrik`/`matric`, `nama`/`name`, `kelas`/`class`/`classname`, `kod`/`code`, `aktif`/`active` (`ya`/`tidak`, `1`/`0`, `true`/`false`).
   - Tanpa pengepala: susunan `matrik, nama, kelas, kod, aktif`.
   - Pratonton menunjukkan bilangan sedia ditambah, pendua yang wujud, baris tidak sah dan baris yang akan dilangkau. Had 1000 pelajar.
7. **Tetapan Akses** — tukar `access_code` (jana kod rawak 8 aksara / salin), mod kod (`shared`/`per_student`), dan togol `require_roster`. Tukar kata laluan admin di bahagian bawah (kata laluan baharu ≥ 8 aksara; semua sesi lain dibatalkan serta-merta).
8. **Keputusan**
   - Pilih sesi: sesi aktif, mana-mana sesi arkib, atau **Semua Sesi**.
   - Statistik ringkas sahaja: **Responden**, **Purata markah /20 & peratus**, **Markah tertinggi**, **Markah terendah**.
   - Cari (nama/matrik/kelas), tapis kelas, dan susun (terbaharu, markah tertinggi/terendah, nama).
   - **Butiran** pelajar: ringkasan markah + semakan setiap soalan (teks soalan, pilihan, jawapan dipilih/betul, penerangan). Rekod lama tanpa teks soalan diperkaya daripada snapshot sesi; jika tiada butiran, nota “Rekod lama tidak disahkan” dipaparkan.
   - **PDF** setiap baris: `Skrip_Jawapan_<Matrik>_<Nama>.pdf` (templat pensyarah UjianDQ: kepala, nama/matrik/kelas, sesi/subjek, markah, soalan & pilihan Arab RTL, jawapan dipilih/betul, penerangan).
   - **Muat Turun Semua (ZIP)**: menjana PDF secara berurutan untuk baris yang sedang dipaparkan (mengikut tapisan/susunan) dengan kemajuan “Menjana X/Y…”, dimuat turun sebagai `Skrip_Jawapan_<Sesi>_<Tarikh>.zip` dengan entri `<No>_<Matrik>_<Nama>.pdf`. Kegagalan satu baris dilaporkan tanpa menggagalkan keseluruhan ZIP. ZIP dijana di pelayar menggunakan `fflate`.
9. Perubahan yang belum disimpan (Konfigurasi/Pelajar/Tetapan/Soalan) ditanda, butang **Simpan** & **Set Semula** melekat di bawah, dan pelayar meminta pengesahan sebelum meninggalkan halaman/muat semula. Perubahan soalan yang belum disimpan dikekalkan apabila bertukar tab dalam sesi yang sama.
10. **Log Keluar** / **Muat** membatalkan sesi di pelayan (bagi log keluar) dan mengosongkan token pelayar.

### Arkib Sesi & Mula Sesi Baharu

- Boleh dilakukan dari kad **Sesi Ujian** dalam tab **Konfigurasi**.
- **Kesan:** sesi aktif ditanda `arkib` dengan snapshot config/soalan dan kiraan; sesi baharu `aktif` dicipta (nama boleh ditentukan, lalai `Sesi N`); **`Soalan` dikosongkan** supaya set soalan baharu boleh dimasukkan/diimport; `Config` (termasuk arahan), `Tetapan Akses` dan `Pelajar` dikekalkan; semua `Attempts`/`Submissions` lama **tidak dipadam** dan kekal boleh dilihat dalam **Keputusan**.
- Jika masih ada percubaan aktif dalam sesi semasa:
  1. Permintaan pertama tanpa `force` ditolak (`ACTIVE_ATTEMPTS`) dan modal memaparkan amaran bilangan percubaan aktif.
  2. Pengesahan kedua diperlukan; hanya selepas itu `force:true` dihantar.
  3. Percubaan aktif ditamatkan **serta-merta tanpa markah** (`used=true`, `score=''`) dan pelajar tersebut tidak boleh menghantar jawapan; mereka perlu menunggu sesi baharu dan log masuk semula.
- Selepas arkib berjaya, dashboard memuat semula data; tab **Keputusan** dimuat semula untuk sesi baharu dan tab **Soalan** menunjukkan keadaan kosong sedia untuk set soalan baharu.

---

## Migrasi daripada versi lama (senarai semak)

- [ ] **Backup** spreadsheet ujian (Fail → Make a copy).
- [ ] Tampal `apps-script/Code.gs` v2.0.0 dan deploy versi baharu (langkah di atas).
- [ ] Tetapkan `ADMIN_PASSWORD` dalam Script Properties; jalankan `setupTestData` (migrasi idempotent: tab `Sesi`, lajur `arahan`/`session_id`/`mode`, sesi aktif `sesi-1`).
- [ ] **Hentikan penerbitan (Publish to web)** tab `Soalan` dan `Config` kerana kedua-duanya mengandungi kunci jawapan. Front-end baharu tidak lagi membacanya.
- [ ] Buang lajur `pw` daripada `Config` jika masih ada (tidak lagi digunakan; nilai `abcde123456` dalam CSV terbitan lama mesti dianggap terdedah).
- [ ] Semak `Config!arahan` selepas migrasi — default baharu tidak lagi menyebut PDF/Google Drive. Sunting melalui tab **Konfigurasi** mengikut keperluan.
- [ ] Tukar `Settings!access_code` kepada kod kelas baharu yang kuat melalui panel admin (jangan kekalkan `ujian.1234` — ia kod ujian sahaja).
- [ ] Semak `Pelajar`: buang matrik ujian (`TEST123456`, `abc123456`, dll.) dan pastikan pelajar sebenar berstatus aktif.
- [ ] Lajur lama `link_gdrive`/`link_sheets` dalam `Config` boleh dibiarkan; ia diabaikan dan tidak dihantar ke pelayar.
- [ ] Bina semula front-end (`cd app && bun run build`) dan commit `index.html` + `assets/` + `app/bun.lock` (termasuk pakej `fflate`).
- [ ] Uji `ping` (versi `2.0.0`), `public_config`, satu percubaan latihan, satu log masuk admin, **Soalan** (simpan/import), **Keputusan** (butiran + PDF + ZIP) dan aliran arkib pada salinan/sesi ujian sebenar sebelum membuka peperiksaan sebenar.

---

## Nota operasi

- Markah & kehadiran: lihat tab `Submissions` (satu baris setiap penghantaran, termasuk `detailsJson` yang kini menyimpan teks soalan/pilihan/jawapan untuk semakan pensyarah) dan `Attempts`. Setiap baris mempunyai `session_id`; `mode` direkodkan dalam `Submissions`.
- Jika pelajar terputus sambungan semasa menjawab, mereka boleh log masuk semula dengan matrik + kod yang sama untuk menyambung sehingga `expires` (selagi sesi yang sama masih aktif).
- Sekiranya berlaku ralat rangkaian semasa `submit`, jangan muat semula halaman sebelum mencuba semula; jawapan disimpan setempat dan token percubaan masih sah.
- Untuk menyekat pelajar daripada memulakan atau menyambung percubaan, tetapkan `active = tidak` dalam `Pelajar` melalui panel admin. Pelajar yang sedang berada dalam percubaan masih boleh menghantar jawapan sehingga `expires` (melainkan sesi diarkibkan dengan `force:true`).
- Untuk menukar URL backend tanpa build semula kod: kemas kini `DEFAULT_BACKEND_URL` dalam `app/src/lib/api.js` atau tetapkan `VITE_BACKEND_URL`, kemudian bina semula.
