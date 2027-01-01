# Market Deck (Next.js)

Versi Next.js dari prototype Market Deck: halaman **Market Deck** (`/`) dan **Trading Deck** (`/trading`).

```bash
npm ci
npm test
npm run dev      # http://localhost:3000
npm run build && npm start
```

## Struktur

| Lokasi | Isi |
| --- | --- |
| `src/app/(market)/` | Layout + halaman `/` (CSS Market Deck) |
| `src/app/(trading)/trading/` | Layout + halaman `/trading` (CSS Trading Deck) |
| `src/app/api/[endpoint]/route.js` | 34 endpoint `/api/*` yang dipakai widget |
| `src/lib/market-data.js` | Sumber data endpoint: snapshot + sumber live |
| `src/components/market`, `src/components/trading` | Markup halaman sebagai komponen React |
| `src/components/LegacyScripts.jsx` | Menjalankan modul interaktif di browser setelah hydration |
| `src/legacy/` | Logika interaktif (chart TradingView, kartu, dialog, kalender, setup) dari prototype |
| `src/styles/` | CSS asli prototype |
| `src/data/` | Snapshot JSON tiap endpoint |

Dua route group punya root layout sendiri, jadi pindah antara `/` dan `/trading` adalah navigasi halaman penuh — sama seperti prototype.

## Hasil strategi di /trading

Buka **Hasil strategi → Otomatis** untuk jurnal bersama atau **Pindaian saya** untuk hasil pemindaian di browser ini. Keduanya menampilkan 90 hari terakhir dan dihitung terpisah. Catatan pribadi tetap di localStorage. Tab hasil meminta pembaruan setiap menit saat dibuka.

- Pemindaian menggunakan candle M15 tertutup dari Binance Spot dan Yahoo Finance untuk saham IDX. Setiap batch mencatat sinyal terbaru dengan bias H1 atau H4 saat bias, sweep, MSS, dan retest pertama OB/FVG terpenuhi (≥ 4/6). Filter tampilan tidak mengubah pencatatan. Data lama dan tertunda dilewati.
- Kunci satu setup terdiri dari pasar, simbol, arah dan waktu sweep. Skor saat pertama terdeteksi disimpan apa adanya. Sinyal yang berkembang dari 4/6 menjadi 6/6 tetap masuk kelompok 4/6. Saat membandingkan kelompok, perhatikan jumlah observasi yang sudah terukur.
- Acuan adalah penutupan M15 pertama sesudah deteksi. Hasil pada 1, 4 dan 16 candle dihitung dengan 100 × (harga akhir − acuan) / acuan, dengan tanda dibalik untuk bearish. Persentase searah memakai jumlah perubahan positif dibagi seluruh hasil terukur, termasuk yang datar. Tidak ada transaksi uang atau biaya yang dimodelkan.
- Waktu mengikuti slot perdagangan, termasuk jeda dan libur BEI sesuai kalender aplikasi. Periode yang tidak terpindai tidak membuat sinyal susulan. Harga yang hilang hanya dapat diisi dengan penutupan pada waktu yang tepat untuk setup yang sudah tersimpan. Setelah sembilan hari dari slot terakhir, observasi yang masih kosong dibiarkan kosong. Ketersediaan bergantung pada riwayat sumber.
- Workflow **SMC forward log** memulai pencatatan saat perubahan masuk ke main. Jadwal berikutnya pada menit 03, 18, 33 dan 48 setiap jam. [GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) dapat menunda atau melewatkan jadwal. Periksa waktu jurnal di halaman dan gunakan Run workflow pada main untuk memicu ulang. GitHub perlu mengizinkan Actions menulis ke cabang data. Saat PR diuji, job preview hanya melakukan pemindaian sementara.
- Workflow menyimpan forward.json di cabang publik strategy-data yang terpisah dari kode, tanpa kredensial bursa atau data pengguna. Riwayat commit menyimpan versi sebelumnya. Endpoint GET /api/strategy hanya membaca jurnal. [Deployment Vercel otomatis](https://vercel.com/docs/project-configuration/git-configuration) dinonaktifkan pada cabang data. Jeda cache sumber dapat membuat tampilan terlambat beberapa menit.

Untuk pengujian lokal, jalankan `npm run strategy` sekali per siklus. Perintah ini memperbarui `.cache/strategy.json`. Jalankan server dengan `STRATEGY_LOCAL=1` agar endpoint membaca jurnal tersebut. Tanpa pengaturan ini server membaca jurnal publik.

## Data

Endpoint **live** (cache server singkat; widget di halaman memuat ulang tiap 60 detik). Saat pembaruan gagal, cache diberi label `stale` hingga usia empat kali TTL. Setelah itu server mencoba arsip atau snapshot yang tersedia, lalu HTTP 503 jika kosong.

| Endpoint | Sumber |
| --- | --- |
| `/api/usd-idr` | Riwayat kurs referensi ECB (via Frankfurter), IHSG Yahoo `^JKSE`, kuotasi intraday Yahoo `IDR=X` (hanya bila selisih < 1,5% dari ECB) |
| `/api/vix` | Cboe VIX CSV |
| `/api/us10y-quote` | Yahoo Finance `^TNX`, dengan kuotasi tertunda Cboe yang masih baru dan par yield harian U.S. Treasury sebagai cadangan |
| `/api/treasury-seed`, `/api/treasury-curve` | Yahoo `^TNX` intraday, U.S. Treasury CSV |
| `/api/context-prices` | TradingView (endpoint scanner publik, tidak resmi): ICE Newcastle coal, Bursa Malaysia FCPO, ICE Brent, LME nikel, TVC emas; penundaan bursa ditampilkan di tile. Cadangan: tabel intraday Trading Economics |
| `/api/macro-id` | TradingView: TVC:ID10Y (yield SBN 10Y, realtime), spread terhadap TVC:US10Y (realtime), AMEX:EIDO (tertunda 15 mnt). Cadangan EOD: Trading Economics + Yahoo. `releaseIndicator()` untuk rilis bulanan disimpan untuk Global Macro |
| `/api/macro-scores` | Skor 0–100 untuk likuiditas empat ekonomi dan cadangan Fed, growth dan inflasi AS, serta risk appetite pasar AS. Respons menyertakan nilai, periode, sumber, rumus, bobot, dan riwayat. Nowcast Growth dan Inflasi menyertakan tanggal pembaruan, input, serta kontribusi per indikator jika tersedia. |
| `/api/btc-m2` | FRED (AS), ECB (euro area), BOJ (Jepang), kurs ECB via Frankfurter; China: tabel bulanan terverifikasi (`src/data/m2-china-seed.json`) + Trading Economics untuk bulan terbaru |
| `/api/btc-spot`, `/api/eth-btc` | Binance spot |
| `/api/btc-perpetual` | Binance USDⓈ-M BTCUSDT, dengan ticker dan riwayat Gate BTC_USDT saat Binance tidak tersedia. Arsip harian Binance menjadi cadangan jika kedua ticker gagal. Kartu Nilai Transaksi BTC menjumlahkan nilai kuotasi USDT spot dan perpetual pada hari UTC yang sama atau pada jendela 24 jam yang selaras. |
| `/api/btc-perpetual-position` | Funding rate BTC perpetual, pembayaran funding 7 hari, serta perubahan dan riwayat open interest 24 jam dalam satuan BTC. Binance USDⓈ-M dengan cadangan Gate. Semua data memakai kontrak dari bursa yang sama. |
| `/api/btc-etf-turnover` | Nilai transaksi ETF spot Bitcoin AS dalam USD, arus bersih, aset bersih, dan riwayat per ETF dari data SoSoValue yang dipakai `/api/btc-etf`. Cadangan Yahoo Finance memakai estimasi harga penutupan × jumlah saham dan diberi label. |
| `/api/ihsg-fear-greed` | Skor IHSG dari momentum indeks, breadth, arus asing, dan volatilitas BEI. Estimasi intraday memakai komponen sesi yang tersedia. |
| `/api/btc-fear-greed` | Skor BTC dari momentum, volatilitas, volume berarah, dan taker buy/sell BTCUSDT Binance Spot pada hari UTC yang selesai. |
| `/api/fear-greed` | Indeks Alternative.me untuk konteks Risk appetite makro. |
| `/api/idx-summary`, `/api/idx-turnover` | Ringkasan saham harian BEI (lihat di bawah) |
| `/api/corporate-actions` | Kalender aksi korporasi BEI (`idx.id/primary/Home/GetCalendar`, bulan ini + bulan depan): dividen, HMETD, saham bonus, RUPS, public expose, laporan buyback; agenda obligasi/sukuk disaring. Ditambah UMA dan suspensi (100 pengumuman terakhir); status "sedang disuspensi" dibatalkan bila saham itu bertransaksi setelah tanggal suspensi |
| `/api/idx-turnover` (popup) | Per sesi: nilai reguler/negosiasi, frekuensi, breadth, beli/jual asing, IHSG, 5 saham penggerak. Popup menghitung RVOL & MA dari nilai reguler, persentil 60 sesi, hari akumulasi/distribusi, dan menandai blok nego (≥ 30%) |
| `/api/idx-summary` (popup) | Per sesi: beli/jual/net asing, nilai reguler, IHSG, 15 net beli & jual terbesar. Popup: kumulatif, MA5, jumlah 5/20 sesi, streak, partisipasi, z-score intensitas (|z| ≥ 2 = ekstrem), divergensi IHSG 5 sesi, saham pilihan asing 1/5/20 sesi, unduh CSV |
| `/api/idx-live` | Feed beranda BEI selama sesi (`home/GetIndexList`, `Home/GetTopValue`): level IHSG/LQ45/sektor, nilai transaksi reguler, frekuensi, breadth. Dipakai kartu NILAI TRANSAKSI (LIVE) dan strip sektoral sampai ringkasan EOD terbit. Net asing tidak tersedia intraday |
| `/api/commodity-stocks` | Emiten terkait tiap komoditas (`src/lib/commodity-stocks.js`): diuntungkan saat harga naik/turun, dengan harga, perubahan 1 hari dan 1 minggu (TradingView). Popup komoditas: angka live dari /api/context-prices (harga, 1 hari, 1 minggu, 1 bulan, high/low hari ini) dan tabel emiten. Daftar emiten adalah kurasi umum, bukan rekomendasi; ubah di `COMMODITY_STOCKS` |
| `/api/idx-sectors` | Ringkasan indeks BEI (`GetIndexSummary` per tanggal): 11 sektor IDX-IC, IHSG, LQ45, perubahan 1/5/20 sesi dan porsi nilai transaksi |

Data harian Yahoo `IDR=X` tidak dipakai untuk riwayat karena memuat penutupan di luar rentang harian (lonjakan palsu ±3%).

**Global Macro** memperbarui seri FRED melalui API resmi jika `FRED_API_KEY` tersedia. CSV publik FRED dan ALFRED dicoba sebagai cadangan. Jika sumber tersebut gagal, seri ekonomi dan cadangan Fed memakai arsip bertanggal selama observasinya masih memenuhi batas usia model. Risk Appetite dapat memakai VIX Cboe dan penutupan S&P 500 dari Yahoo Finance saat FRED tidak tersedia. Untuk menambahkan kunci FRED di Vercel, isi `FRED_API_KEY` di **Settings → Environment Variables** untuk Production, lalu redeploy.

### Net asing & nilai transaksi (BEI)

`/api/idx-summary` dan `/api/idx-turnover` membaca ringkasan saham harian BEI (`idx.id/primary/TradingSummary/GetStockSummary`, seluruh saham). Riwayat awal berasal dari arsip BEI di `src/data/idx-daily.json`. Setelah 16.00 WIB sesi hari itu dicek ulang sampai terbit.

- **Nilai transaksi** = Σ (Value + NonRegularValue), definisi resmi BEI (30 Okt 2026: 11,64 T, sama dengan laporan BEI).
- **Net asing** diestimasi: BEI menerbitkan beli/jual asing sebagai volume, jadi tiap saham dinilai dengan VWAP pasar reguler. Uji 12 Nov 2026: +508,9 M vs +510,5 M yang dilaporkan untuk pasar reguler.

**ETF Bitcoin** (`/api/btc-etf`, `src/lib/btc-etf.js`): SoSoValue OpenAPI (perlu `SOSOVALUE_API_KEY` gratis; API hanya memberi 1 bulan terakhir, settle T+1) digabung di atas snapshot Farside `src/data/btc-etf.json`. Cache 30 menit, 14 request per penyegaran. Untuk pembaruan otomatis di Vercel, isi `SOSOVALUE_API_KEY` di **Settings → Environment Variables** untuk Production, lalu redeploy.

Cache sesi BEI dan riwayat gabungan ETF disimpan di `.cache/` saat dijalankan lokal. Di Vercel, cache disimpan di `/tmp`; instance baru mulai dengan snapshot yang disertakan dalam proyek.

**Kalender ekonomi** memakai snapshot bertanggal di src/data/economic-calendar.json. Periksa [BLS](https://www.bls.gov/schedule/2027/), [BEA](https://bea.gov/news/schedule/next-year), [BI](https://www.bi.go.id/id/publikasi/kalender/default.aspx) dan [Fed](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm) saat jadwal direvisi. Perbarui events, checkedAt dan coverageThrough per sumber. CI mingguan memeriksa sisa cakupan 30 hari. Hari libur BEI di src/client/market-hours.mjs baru mencakup pengumuman akhir tahun sampai 5 Januari 2027. Tambahkan tanggal saat pengumuman bursa terbit.

**Arsip ETF** dapat memakai Upstash Redis REST. Isi UPSTASH_REDIS_REST_URL dan UPSTASH_REDIS_REST_TOKEN pada server bersama SOSOVALUE_API_KEY. Refresh menyimpan baris settle per tanggal ke hash market-deck:btc-etf:v1. Tanpa Redis hanya cache lokal dan snapshot yang tersedia. Sesi sebelum jendela API yang hilang perlu diisi dari arsip terverifikasi.

**Inventaris API** mengikuti registry endpoints di src/lib/market-data.js. Endpoint tambahan mencakup eido, rates-id, market-news, idx-sector-stocks dan commodity-history.

Data live disimpan di memori server. Setelah cache kedaluwarsa, endpoint yang mengutamakan kesegaran menunggu sumber, sementara endpoint lainnya mengirim data yang tersedia dan menjadwalkan penyegaran setelah respons.

**Chart:** IHSG dan Bitcoin digambar dengan Lightweight Charts (`src/client/market-chart.mjs`), tanpa desimal. IHSG: `/api/ihsg-ohlc[-5m]` (candle Yahoo ^JKSE, candle terakhir dari feed live BEI, tiap 15 detik). Bitcoin: `/api/btc-ohlc[-5m]` (Binance) lalu stream kline publik Binance per tick. Interval 1D/5m dan legenda OHLC muncul saat tombol pengaturan chart aktif. Status pasar di header chart memakai jadwal di `src/client/market-hours.mjs` (Sen–Kam 09:00–12:00 & 13:00–15:59, Jum 09:00–11:30 & 14:00–15:59).
