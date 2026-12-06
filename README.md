# NotaRasa (Tim Astrabara)

Aplikasi web mobile-first untuk pemilik katering rumahan di Yogyakarta (Jogja AI Innovation Sprint 2026). Pemilik menempel chat WhatsApp pesanan yang penuh revisi (campur bahasa Jawa), melampirkan opsional screenshot WA, voice note, atau foto nota belanja. AI hanya membaca dan mengekstrak fakta beserta kutipan sumber (*quote grounding*), sementara seluruh perhitungan HPP, margin, konversi satuan, dan rekap belanja dilakukan secara deterministik di TypeScript.

## Alur Inti 3 Langkah

1. **Langkah 1 - Input Pesanan:** Tempel teks chat WA, unggah 1-3 screenshot WA, 1 foto nota belanja (kompresi `<canvas>` <200 KB/foto), 1 voice note WA (<=4 MB), atau pilih 2 Preset Demo (0 kuota API, `<200ms`, bisa langsung diedit juri).
2. **Langkah 2 - Periksa & Amankan Margin (Gerbang Manusia):** Tinjau hasil ekstraksi + kutipan sumber, revisi batal dicoret merah, item ragu/estimasi bertanda kuning `Perlu dicek`, perbandingan **Sebelum Revisi vs Sesudah Revisi**, slider Target Margin (default 50%), dan toggle Biaya Operasional/Ongkir. Tombol penerbitan terkunci sampai seluruh item kuning dikonfirmasi pemilik.
3. **Langkah 3 - 3 Dokumen Sinkron:**
   - **Faktur DP** (salin WA, tautan `wa.me`, ekspor PNG/PDF)
   - **SPK Dapur** (tanpa angka harga/profit, sorotan merah revisi & jam antar, checklist masak)
   - **Daftar Belanja Pasar** per lapak + checkbox "Sudah Ada di Rumah" yang memotong Uang Belanja Pasar tanpa mengubah Modal Bahan (HPP).

## Halaman Tersedia

- `/` - Landing page 3D scrollytelling (pengenalan produk & pintu masuk ke ruang kerja)
- `/pesan` - Workspace utama 3 langkah (Input -> Periksa & Gerbang Manusia -> 3 Dokumen)
- `/resep` - 4 Master Resep Jogja + CRUD lokal (`localStorage`) + AI Recipe Onboarding (`/api/parse-recipe`, teks santai atau foto catatan resep)
- `/belanja` - Rekap Belanja Gabungan Harian (gabung 2+ pesanan pada tanggal kirim sama dengan normalisasi satuan `g/ml/pcs`)
- `/harga-pasar` - Snapshot harga pasar Jogja (Beringharjo, Prawirotaman, PIHPS BI rata-rata DIY) + simulasi lonjakan harga (+10% / +25%)

## Menjalankan Secara Lokal

```bash
npm install
cp .env.example .env.local
# Isi GEMINI_API_KEY di .env.local (jangan commit file .env/.env.local)
npm run dev
```

Buka `http://localhost:3000`.

### Perintah Verifikasi

```bash
npx tsc --noEmit   # cek tipe TypeScript strict
npm run lint       # ESLint
npm test           # seluruh unit test
npm run build      # production build Next.js
```

## Arsitektur AI & Ketahanan Kuota

- **Rantai 3 Model (`src/lib/ai/provider.ts`):**
  - Default `AI_MODE=lite`: `gemini-3.5-flash-lite` (`minimal`, 8 dtk) -> `gemini-3.6-flash` (`low`, 8 dtk) -> Lapis 4 Mode Manual.
  - Mode demo `AI_MODE=demo`: `gemini-4-hydrogen` (`low`, 10 dtk) -> `gemini-3.5-flash-lite` -> `gemini-3.6-flash` -> Lapis 4 Mode Manual.
- **Cache 2 Lapis:** Preset Demo Cache statis (`src/data/demoPresets.ts`, 0 kuota, `<200ms`) + SHA-256 Client Cache (`src/lib/ai/cache.ts`, `sessionStorage`, LRU maks. 5 entri).
- **Anti-413 Vercel Hobby:** Kompresi gambar di browser <200 KB/foto, batas VN <=4 MB, batas total file <=4 MB (aman di bawah limit 4,5 MB Vercel), validasi magic-byte di server.

### Diagram AI vs Kode Deterministik

```mermaid
flowchart LR
  IN["Input Pesanan\n(Chat WA, 1-3 Screenshot, 1 Nota, 1 VN)"] --> CACHE{"Preset / Cache\nSHA-256?"}
  CACHE -- "Ya (<200ms, 0 kuota)" --> EXT["JSON Fakta Terstruktur\n+ Kutipan Sumber"]
  CACHE -- "Tidak" --> AI["AI Gemini Cascade\n(HANYA membaca & ekstrak fakta\n+ sourceQuote + needsReview)"]
  AI -- "Gagal / Timeout" --> MANUAL["Mode Isi Manual\n(tetap lanjut tanpa blokir)"]
  AI --> EXT
  MANUAL --> EXT
  EXT --> ENGINE["Kode TypeScript Deterministik (src/lib/engine/)\n- unitConverter: konversi kg/ons/g/L/ml\n- hppCalculator: HPP 3 lapis, margin, saran Rp500, DP 50%\n- batchAggregator: gabung belanja per lapak"]
  ENGINE --> GATE{"Gerbang Manusia\n(Pemilik Cek Item Kuning)"}
  GATE -- "Setuju & Terbitkan" --> DOCS["3 Dokumen Sinkron\nFaktur DP | SPK Dapur (tanpa harga) | Daftar Belanja"]
```

### Batas Tegas AI vs Kode

| Aspek | Peran AI (`src/lib/ai/*`) | Peran Kode Deterministik (`src/lib/engine/*`) |
| :--- | :--- | :--- |
| **Ekstraksi Chat / VN / Nota** | Membaca chat campur bahasa Jawa, revisi batal, catatan, dan angka nota mentah beserta `sourceQuote`. | Validasi skema ketat (`Zod`), validasi tanggal/jam kalender (`dateTimeParser.ts`), dan deteksi kutipan (*quote grounding*). |
| **Harga Bahan & Add-on** | **Dilarang** menentukan harga pasar, HPP, atau biaya add-on. | Menggunakan 3 lapis: `ownerPrices` / Nota UMKM dikonfirmasi -> Snapshot Jogja (`marketPricesJogja.ts`) -> Estimasi kuning; add-on dari `addonCatalog.ts`. |
| **Perhitungan & Konversi** | **Dilarang** menghitung total, DP, margin, atau konversi satuan. | Konversi `kg`/`ons`/`gram` & `liter`/`ml` (`unitConverter.ts`), hitung HPP 3 lapis, margin 1 desimal, dan saran harga kelipatan Rp500 (`hppCalculator.ts`). |
| **Dokumen & Pengamanan** | Tidak boleh meloloskan angka ragu atau nota buram secara otomatis. | Mengunci penerbitan sampai item kuning dicentang pemilik (`canPublishDocuments`), menyaring kebocoran harga dari SPK Dapur (`docFormatter.ts`). |

## Etika Data & Privasi UMKM

- **Data Demo Tersamar:** Seluruh contoh chat (`Bu Rina`, `Pak Budi`), nomor rekening fiktif (`BCA 1234 5678 90 a.n. Dapur Contoh`), serta lampiran demo adalah data simulasi, bukan data pelanggan asli.
- **Tanpa Login & Tanpa Database Cloud:** Tidak ada pembuatan akun, database server, maupun tracker analitik. Pesanan, resep kustom, dan harga pasar tersimpan lokal di browser pemilik (`localStorage` & `sessionStorage`).
- **Minimasi Media & Metadata:** Foto dikompresi di browser lewat `<canvas>` (<200 KB) sehingga metadata EXIF terhapus sebelum dikirim ke API; file tidak disimpan permanen di server dan log terstruktur hanya mencatat metadata teknis (`evt`, `modelUsed`, `latencyMs`, `errorCode`) tanpa isi chat, nama pelanggan, atau API key.
- **Transparansi Sumber Harga:** Data `hargapangan.jogjakota.go.id` dan PIHPS BI memakai snapshot bertanggal (2 Des 2026) tanpa *scraping* live; angka yang belum memiliki sumber resmi selalu ditandai kuning (`Lapis 3 · Estimasi`) agar pemilik tidak menganggapnya harga resmi.
- **Kendali Penuh di Tangan Pemilik (*Human-in-the-Loop*):** AI hanya menyusun draf dengan kutipan sumber; pemilik usaha selalu memverifikasi dan menyetujui angka sebelum dokumen diterbitkan.

## Audit Guardrail Daftar Blokir (PRD Bagian 03)

Audit kode dilakukan langsung terhadap `package.json`, struktur route `src/app/`, kode sumber `src/`, `.env.example`, dan `.gitignore`.

**Tanggal audit:** 2026-12-05 (sebelum code freeze)  
**Status:** **LULUS (10/10 pemeriksaan guardrail hijau)**

| No | Larangan PRD Bagian 03 / Guardrail | Bukti Verifikasi Kode | Status |
| :-: | :--- | :--- | :-: |
| 1 | **Tanpa Auth / Login** | 0 paket auth di `package.json`, 0 route `/login`/`/auth`, 0 `middleware.ts`/`proxy.ts`. Workspace langsung terbuka berbasis `localStorage`. | LULUS |
| 2 | **Tanpa DB Cloud (Supabase / Postgres / ORM)** | 0 paket DB/ORM di `package.json`, 0 `DATABASE_URL`/`SUPABASE_URL`/`POSTGRES_URL` di `src/` dan `.env.example`. | LULUS |
| 3 | **Tanpa Bot WA Live / Webhook** | 0 SDK bot WA (`baileys`, `whatsapp-web.js`, `twilio`), 0 route `/api/webhook`, 0 panggilan `graph.facebook.com`. Tautan `wa.me` murni pasif sisi klien. | LULUS |
| 4 | **Tanpa Auto-Reply WA Negosiasi / Marketing** | Endpoint `src/app/api/` hanya `extract/route.ts` dan `parse-recipe/route.ts`. Tidak ada generator balasan otomatis. | LULUS |
| 5 | **Tanpa Addendum Revisi Pasca-DP** | 0 route/modul `addendum`. `StepDocuments.tsx` mengunci dokumen terbit pasca-DP dan mengarahkan perubahan pasca-DP ke pesanan baru. | LULUS |
| 6 | **Tanpa Laporan Akuntansi / Neraca Penuh** | Halaman `src/app/` hanya 5 route resmi (`/`, `/pesan`, `/resep`, `/belanja`, `/harga-pasar`). 0 modul neraca, buku besar, jurnal umum, atau arus kas. | LULUS |
| 7 | **Tanpa Model Gemini Usang** | 0 referensi `gemini-2.5`, `gemini-2.0`, atau `gemini-1.5` di seluruh `src/`. | LULUS |
| 8 | **Tanpa Hardcoded Secret / API Key** | 0 pola key (`AIza...`, `sk-...`) di `src/`, `public/`, dan `.env.example`. `.gitignore` mengabaikan `.env*` dan hanya melacak `.env.example`. | LULUS |
| 9 | **Tanpa Eksekusi Dinamis Berbahaya** | 0 pemakaian `eval()`, `new Function()`, dan `dangerouslySetInnerHTML` di seluruh `src/`. | LULUS |
| 10 | **Pembatasan Endpoint Klien** | Pemanggilan `fetch()` di `src/` hanya ke `/api/extract` dan `/api/parse-recipe` same-origin; tidak ada tracker atau panggilan pihak ketiga tersembunyi. | LULUS |

## Deploy Vercel & Pisah Key Dev vs Demo (Audit Fix U-06)

- **Production URL:** `https://notarasa.vercel.app/`
- **Verifikasi Live (2026-12-06, 360px mobile):**
  - 5 halaman publik (`/`, `/pesan`, `/resep`, `/belanja`, `/harga-pasar`): HTTP 200 tanpa login wall, **0 horizontal scroll (`360/360px`)**, **0 console error/warning**.
  - Alur penuh Step 1 -> Step 2 (`Rp485.050` & `Rp410.050`) -> Step 3 (Faktur DP, SPK Dapur, Daftar Belanja): **0 horizontal scroll (`360/360px`)**.
  - Live `POST https://notarasa.vercel.app/api/extract`: HTTP 200 (`gemini-3.5-flash-lite`, `source: "AI"`, ~3,9 dtk).

### Google Cloud Project ID (Audit Fix U-06)

Key Demo wajib berasal dari **Google Cloud Project yang berbeda** dari Key Dev (bukan sekadar API key baru di project yang sama agar kuota RPD terpisah penuh):

- **Dev Google Cloud Project ID (Sabtu):** `<DEV_GCP_PROJECT_ID>` (`Default Gemini Project`, Free tier, disimpan privat di Google AI Studio & Vercel)
- **Demo Google Cloud Project ID (Minggu 10.00 WIB):** *(buat project baru berbeda dari Dev Project saat ganti key Demo Minggu 10.00 WIB)*

### Kuota Aktual Gemini API (`aistudio.google.com/rate-limit`, Free Tier)

Dicatat langsung dari dashboard Google AI Studio (Dev Project, 2026-12-05 17.48 WIB, bukan angka estimasi/laporan):

| Model | RPM | TPM | RPD | Terpakai / Sisa (Sabtu 17.48 WIB) |
| :--- | :-: | :-: | :-: | :-: |
| `gemini-4-hydrogen` | 5 | 250K | 20 | 0 / 20 (sisa 20, peak RPM 7/5) |
| `gemini-3.5-flash-lite` | 15 | 250K | 500 | 38 / 500 (sisa 462, peak RPM 15/15) |
| `gemini-3.6-flash` | 5 | 250K | 20 | 0 / 20 (sisa 20, peak RPM 2/5) |

**Keputusan operasional Demoday:** Pertahankan **`AI_MODE=lite`** di Vercel Production karena `gemini-3.5-flash-lite` memiliki jatah **500 RPD & 15 RPM** (25x lipat RPD Hydrogen/3.6-Flash yang hanya 20 RPD), ditambah proteksi Preset Cache (0 kuota, `<200ms`) dan SHA-256 Client Cache (`sessionStorage`).

### SOP Ganti Key Demo & Rollback (Minggu 10.00 WIB)

1. Pasang `GEMINI_API_KEY` dari **Demo Project** di Vercel Dashboard -> Environment Variables (`Production`), lalu redeploy.
2. Uji 1 panggilan `POST https://notarasa.vercel.app/api/extract` dari browser di `/pesan` (atau via curl dengan `-H "Origin: https://notarasa.vercel.app"`) pada mode `AI_MODE=lite` (pastikan HTTP 200, `ok: true`, `meta.source: "AI"`).
3. Jika panggilan gagal (`AUTH`, `403`, atau `429`), segera **rollback** `GEMINI_API_KEY` ke Dev key di Vercel Dashboard dan redeploy.
4. Uji buka `https://notarasa.vercel.app/` lewat mode Incognito + QR di HP fisik (Chrome Android & iOS Safari), cek 0 horizontal scroll dan unduh PNG Faktur DP tajam.
