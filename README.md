# Ujian DTP — DTP1183 / DTP2193 Ulum Quran

Aplikasi kuiz/ujian moden untuk **DTP1183 / DTP2193 Ulum Quran** dengan:

- **Antara muka:** Vue 3 + Vite + Tailwind CSS (hash router, responsif, tema terang kemas)
- **Hosting:** GitHub Pages (statik, tanpa pelayan aplikasi berasingan)
- **Backend:** Google Apps Script Web App + Google Sheets (authoritative grader — markah dikira di pelayan)
- **Panel admin:** `/#/admin` untuk mengurus **Config**, **Tetapan Akses** dan **Roster** tanpa menyunting spreadsheet secara manual

---

## Struktur repositori

```text
index.html, assets/        Output build Vite (committed; dihidangkan oleh GitHub Pages)
app/                       Sumber front-end Vue 3 + Vite + Tailwind CSS v4
  src/lib/api.js           Klien API (POST text/plain JSON ke Apps Script)
  src/lib/pdf.js           Penjana skrip jawapan PDF (jsPDF + html2canvas, fon Amiri)
  src/lib/roster.js        Parser import Roster (TSV/CSV/titik koma)
  src/views/QuizView.vue   Aliran pelajar: log masuk → jawab → hantar → keputusan
  src/views/AdminView.vue  Aliran admin: log masuk → dashboard
  src/components/quiz/     QuizLogin, QuizRunner, QuizResult
  src/components/admin/    AdminLogin, AdminDashboard, AdminConfigTab, AdminSettingsTab, AdminRosterTab
apps-script/Code.gs        Backend Apps Script v1.2.0 (satu fail, tampal ke editor Apps Script)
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

---

## Backend Apps Script v1.2.0

### Pemasangan / kemas kini

1. Buka spreadsheet ujian → **Extensions → Apps Script**.
2. Tampal keseluruhan kandungan `apps-script/Code.gs` ke `Code.gs` (ganti versi lama).
3. **Project Settings → Script Properties** → tambah sifat:
   - `ADMIN_PASSWORD` — kata laluan admin/lecturer (contoh: kata laluan panjang & unik). Jangan simpan dalam spreadsheet atau kod front-end.
   - `ADMIN_SESSIONS` — **jangan** isi manual; backend mengurus token sesi admin di sini.
   - (Pilihan) `SPREADSHEET_ID` — jika skrip tidak terikat terus kepada spreadsheet ujian.
4. Jalankan fungsi `setupTestData` sekali dari editor (**Run**). Ia memastikan tab `Settings`, `Roster`, `Attempts`, `Submissions` dan lajur `Config` (`mode`, `total_min`) wujud, serta mengisi tetapan lalai.
5. **Deploy → New deployment → Web app**
   - *Execute as:* **Me**
   - *Who has access:* **Anyone**
   - Salin URL `/exec` dan pastikan ia sepadan dengan `DEFAULT_BACKEND_URL` dalam `app/src/lib/api.js` (atau tetapkan `VITE_BACKEND_URL` semasa build).
6. Selepas setiap perubahan kod: **Deploy → Manage deployments → Edit (pensel) → New version → Deploy**.

> Aplikasi menggunakan POST `Content-Type: text/plain` membawa JSON (cth. `{"action":"start","matric":"...","code":"..."}`) kerana Apps Script tidak menyokong preflight CORS. Semua tindakan awam dan admin melalui laluan POST ini.

### Tindakan API (`action` dalam badan JSON)

| Tindakan | Awam/Admin | Keterangan |
|---|---|---|
| `ping` | Awam | Semakan versi & masa pelayan |
| `public_config` | Awam | Konfigurasi paparan (`kod`, `subjek`, `semester`, `maxTime`, `totalMin`, `driveLink`, `mode`), `questionCount`, `totalMarks`, `serverTime` — tanpa rahsia |
| `start` | Awam | `{matric, code}` → sahkan kod + roster, cipta/sambung percubaan, pulangkan token, `expires`, `serverTime`, susunan soalan dan soalan (tanpa `correct`/`explanation` dalam mod `exam`) |
| `submit` | Awam | `{token, matric, answers, kod, subject, semester}` → pelayan kira semula markah; `details` hanya dipulangkan dalam mod `practice` |
| `admin_login` | Admin | `{password}` → `{token, expiresAt}`; ralat `ADMIN_LOGIN` / `ADMIN_NOT_SET` |
| `admin_logout` | Admin | `{token}` → batalkan sesi |
| `admin_bootstrap` | Admin | Muat config, settings, roster, `passwordSet`, `serverTime` |
| `admin_save_config` | Admin | Simpan config dengan pengesahan pelayan |
| `admin_save_settings` | Admin | Simpan `access_code`, `code_mode`, `require_roster` |
| `admin_save_roster` | Admin | Simpan keseluruhan roster (normalisasi matrik huruf besar, semak pendua, had 1000 baris) |
| `admin_change_password` | Admin | `{token, currentPassword, newPassword}` → tukar `ADMIN_PASSWORD`, **putarkan semua sesi**, pulangkan token baharu |

Semua tindakan admin (kecuali `admin_login`) memerlukan `token` dalam badan POST. Token tidak sah/tamat tempoh memulangkan `{ok:false, code:'ADMIN_AUTH', ...}` dan UI admin akan kembali ke skrin log masuk. Muatan lama (`submit` tanpa token) masih diterima sebagai `LEGACY_UNVERIFIED` untuk kesinambungan.

Token sesi admin: rawak, sah **4 jam**, maksimum **20 sesi** aktif, disimpan dalam Script Property `ADMIN_SESSIONS`. Log masuk admin mempunyai kelewatan kecil (800 ms) untuk melambatkan cubaan teka.

---

## Sumber data (Google Sheets)

| Tab | Status | Lajur |
|---|---|---|
| `Config` | Boleh diterbitkan (paparan sahaja) | `kod`, `subjek`, `semester`, `max_time`, `total_min`, `mode`, `link_gdrive`, `link_sheets` |
| `Soalan` | **Peribadi — jangan terbitkan** | `soalan`, `pilihan_1` … `pilihan_4`, `jawapan` (1–4), `keterangan` |
| `Settings` | **Peribadi — jangan terbitkan** | `key`, `value`: `access_code`, `code_mode` (`shared`/`per_student`), `require_roster` (`ya`/`tidak`) |
| `Roster` | **Peribadi — jangan terbitkan** | `matric`, `name`, `className`, `code`, `active` (`ya`/`tidak`) |
| `Attempts` | **Peribadi** | `token`, `matric`, `start`, `expires`, `orderJson`, `used`, `score` |
| `Submissions` | **Peribadi** | `submittedAt`, `token`, `matric`, `name`, `className`, `kod`, `subject`, `semester`, `score`, `percentage`, `correct`, `incorrect`, `time`, `detailsJson` |

- Nilai `Config` kini diambil melalui `public_config` (bukan CSV terbitan awam), jadi `link_sheets` boleh menunjuk ke URL `/exec` semasa. Front-end tidak lagi membaca CSV `Config`/`Soalan`.
- Baris `Soalan` yang tidak lengkap diabaikan secara automatik.
- Jumlah markah tetap **20**; markah setiap soalan = `20 / bilangan soalan` (dibundarkan 1 tempat perpuluhan).

---

## Aliran ujian

1. **Log masuk** — pelajar memasukkan matrik + kod akses kelas. Konfigurasi subjek, bilangan soalan, jumlah markah, had masa dan mod dipaparkan daripada `public_config`.
2. **Mula / sambung** — `start` mencipta percubaan baharu atau menyambung percubaan belum tamat untuk matrik yang sama (susunan soalan dan token digunakan semula).
3. **Menjawab**
   - **Mod latihan (`practice`):** maklum balas segera (betul/salah + penerangan), markah dikemas kini serta-merta, masa tamat setiap soalan mengunci soalan dan membenarkan soalan seterusnya.
   - **Mod peperiksaan (`exam`):** tiada maklum balas segera; jawapan dikunci apabila menekan **Seterusnya**; panel sisi menyediakan navigasi & semakan soalan terkunci; pengesahan sebelum hantar. Kunci jawapan **tidak** dihantar ke pelayar.
4. **Hantar** — `submit` mengira markah di pelayan. Jika rangkaian gagal, jawapan disimpan dalam `localStorage` (kunci mengikut token percubaan) dan butang **Cuba Hantar Semula** dipaparkan.
5. **Keputusan** — markah disahkan pelayan, muat turun **Skrip Jawapan PDF** (templat Arab RTL Amiri), pautan Google Drive pensyarah. Semakan jawapan terperinci hanya dipaparkan dalam mod latihan; mod peperiksaan memaparkan ringkasan sahaja.
6. **Pemasa keseluruhan** — disegerakkan dengan `expires`/`serverTime` pelayan; apabila tamat, jawapan dihantar automatik. Pemasa setiap soalan disimpan setempat supaya kekal selepas muat semula halaman.

### Model akses & keselamatan

- **Kod akses bersama** (`Settings!access_code`, mod `shared`, lalai) + **senarai putih `Roster`**. Pelajar dalam `Roster` dengan `active` bukan `tidak` sahaja diterima. Nama & kelas diambil daripada `Roster`, bukan pelayar.
- Mod `per_student` turut disokong: setiap pelajar mempunyai `code` sendiri dalam `Roster` (gunakan tab Tetapan Akses di panel admin untuk bertukar).
- `require_roster = tidak` membenarkan pendaftaran sendiri (tidak disyorkan untuk peperiksaan; UI admin memberi amaran).
- Setiap matrik hanya boleh mencuba **sekali**; percubaan yang belum dihantar boleh disambung sehingga tamat masa.
- Kunci jawapan dan penerangan tidak pernah sampai ke pelayar dalam mod `exam`.
- Markah pelayar diabaikan sepenuhnya; pelayan mengira semula daripada `Soalan`.
- `ADMIN_PASSWORD` dan token sesi hanya wujud dalam Script Properties; UI admin menyimpan token dalam `sessionStorage` (bukan `localStorage`) dan mengosongkannya apabila log keluar, tamat sesi, atau kata laluan ditukar.
- **Had:** ini aplikasi statik + Apps Script tanpa pengguna berdaftar; sesiapa yang tahu kod akses kelas boleh menggunakan matrik rakan yang belum mencuba. Gunakan kod kelas yang kuat, pantau `Attempts`/`Submissions`, dan tukar kod selepas peperiksaan jika perlu.

---

## Panel admin (`/#/admin`)

1. Tetapkan `ADMIN_PASSWORD` dalam **Project Settings → Script Properties** (lihat di atas).
2. Buka `https://<halaman-anda>/#/admin`, log masuk dengan kata laluan admin.
3. **Config** — sunting kod subjek, nama subjek, semester, had masa setiap soalan (10–3600 saat), had masa keseluruhan (1–600 minit), mod (`Latihan`/`Peperiksaan`), pautan Google Drive dan pautan sheet/backend. Pengesahan dibuat di klien dan pelayan.
4. **Tetapan Akses** — tukar `access_code` (jana kod rawak 8 aksara / salin), mod kod (`shared`/`per_student`), dan togol `require_roster`. Tukar kata laluan admin di bahagian bawah (kata laluan baharu ≥ 8 aksara; semua sesi lain dibatalkan serta-merta).
5. **Roster** — cari/tapis pelajar, tambah baris, edit inline (matrik, nama, kelas, kod, status aktif), padam baris, atau **Import** pukal:
   - Tampal TSV ( terus dari Google Sheets/Excel), CSV atau teks dipisahkan titik koma.
   - Pengepala yang dikenali: `matrik`/`matric`, `nama`/`name`, `kelas`/`class`/`classname`, `kod`/`code`, `aktif`/`active` (`ya`/`tidak`, `1`/`0`, `true`/`false`).
   - Tanpa pengepala: susunan `matrik, nama, kelas, kod, aktif`.
   - Pratonton menunjukkan bilangan sedia ditambah, pendua yang wujud, baris tidak sah (matrik/nama kosong, matrik pendua) dan baris yang akan dilangkau. Had 1000 pelajar.
6. Perubahan yang belum disimpan ditanda (**Perubahan belum disimpan**), butang **Simpan** & **Set Semula** melekat di bawah, dan pelayar meminta pengesahan sebelum meninggalkan halaman/muat semula jika ada perubahan belum disimpan.
7. **Log Keluar** membatalkan sesi di pelayan dan mengosongkan token pelayar.

---

## Migrasi daripada versi lama (senarai semak)

- [ ] Tampal `apps-script/Code.gs` v1.2.0 dan deploy versi baharu (langkah di atas).
- [ ] Tetapkan `ADMIN_PASSWORD` dalam Script Properties; jalankan `setupTestData`.
- [ ] **Hentikan penerbitan (Publish to web)** tab `Soalan` dan `Config` kerana kedua-duanya mengandungi kunci jawapan / `pw`. Front-end baharu tidak lagi membacanya.
- [ ] Buang lajur `pw` daripada `Config` (tidak lagi digunakan; nilai `abcde123456` dalam CSV terbitan lama mesti dianggap terdedah).
- [ ] Tukar `Settings!access_code` kepada kod kelas baharu yang kuat melalui panel admin (jangan kekalkan `ujian.1234` — ia kod ujian sahaja).
- [ ] Semak `Roster`: buang matrik ujian (`TEST123456`, `abc123456`, dll.) dan pastikan pelajar sebenar berstatus aktif.
- [ ] Folder `vendor/` lama telah dipadam; pustaka (jsPDF, html2canvas, fon) kini digabungkan melalui npm/Vite.
- [ ] Bina semula front-end (`cd app && bun run build`) dan commit `index.html` + `assets/`.
- [ ] Uji `ping`, `public_config`, satu percubaan latihan dan log masuk admin terhadap backend sebenar sebelum membuka peperiksaan sebenar.

---

## Nota operasi

- Markah & kehadiran: lihat tab `Submissions` (satu baris setiap penghantaran, termasuk `detailsJson` untuk semakan pensyarah) dan `Attempts`.
- Jika pelajar terputus sambungan semasa menjawab, mereka boleh log masuk semula dengan matrik + kod yang sama untuk menyambung sehingga `expires`.
- Sekiranya berlaku ralat rangkaian semasa `submit`, jangan muat semula halaman sebelum mencuba semula; jawapan disimpan setempat dan token percubaan masih sah.
- Untuk menyekat pelajar daripada memulakan atau menyambung percubaan, tetapkan `active = tidak` dalam `Roster` melalui panel admin. Pelajar yang sedang berada dalam percubaan masih boleh menghantar jawapan sehingga `expires`.
- Untuk menukar URL backend tanpa build semula kod: kemas kini `DEFAULT_BACKEND_URL` dalam `app/src/lib/api.js` atau tetapkan `VITE_BACKEND_URL`, kemudian bina semula.
