# Panduan Pengguna — Angkutan Felix

Sistem manajemen **angkutan hauling batubara**: operasional ritase (DO), master data, keuangan berbasis kas, breakdown unit, stok gudang, dan laporan.

Dokumen ini menjelaskan **semua fitur untuk pengguna akhir** (bukan panduan teknis developer).

---

## Daftar isi

1. [Konsep penting](#1-konsep-penting)
2. [Login & peran](#2-login--peran)
3. [Dashboard](#3-dashboard)
4. [Operasional](#4-operasional)
5. [Master Data](#5-master-data)
6. [Keuangan](#6-keuangan)
7. [Breakdown & Stok Gudang](#7-breakdown--stok-gudang)
8. [Laporan](#8-laporan)
9. [Settings](#9-settings)
10. [Alur kerja ujung ke ujung](#10-alur-kerja-ujung-ke-ujung)
11. [Akun demo (seed)](#11-akun-demo-seed)
12. [FAQ singkat](#12-faq-singkat)

---

## 1. Konsep penting

### Laba-rugi vs Kas

| Konsep | Artinya | Dimana terlihat |
|--------|---------|-----------------|
| **Laba-rugi (akrual)** | Pendapatan diakui saat DO **Verified** (tonase × tarif), meski customer belum bayar | Dashboard, Buku Harian, Profitabilitas Unit |
| **Kas (cash basis)** | Uang yang benar-benar masuk / keluar | Kas Keseluruhan, ringkasan cash di Dashboard |

### Status Delivery Order (DO)

| Status | Arti |
|--------|------|
| **Verified** | Sudah diverifikasi, siap ditagih |
| **Sudah Ditagih** | Masuk invoice |
| **Lunas** | Invoice sudah dibayar penuh (termasuk perhitungan PPh 23 bila ada) |

### Biaya yang otomatis masuk Kas

| Kategori | Kapan muncul | Efek |
|----------|--------------|------|
| **BIAYA_STOK** | Beli barang di **Stok Gudang** | Kas keluar |
| **BIAYA_BREAKDOWN** | Isi **Biaya luar** saat Catat Breakdown | Kas keluar |
| Pemakaian stok di Breakdown | Pilih barang gudang di form Breakdown | Stok turun + biaya ke unit (**bukan** kas) |

### Mesin HPP teoritis

Di **HPP Settings**, toggle **Mesin HPP Teoritis** default **OFF**.  
Keuangan memakai biaya **aktual** (DO, stok, breakdown, jurnal). Nyalakan **ON** hanya jika ingin alokasi teoritis (ban, cicilan, depresiasi, dll.) untuk evaluasi.

---

## 2. Login & peran

### Cara masuk

1. Buka aplikasi → halaman **Masuk**
2. Isi **Email / Username** dan **Password**
3. Klik **Login**

Supir bisa login dengan **username** (contoh: `budi`), bukan hanya email.

### Peran (role)

| Role | Label di UI | Fokus kerja |
|------|-------------|-------------|
| **OWNER** | Owner | Akses penuh, hapus DO, kelola user & hak akses |
| **MANAGER** | Manager | Verifikasi, pantau DO/dashboard/laporan (default baca) |
| **ADMIN** | Admin | Operasional, master data, breakdown, stok |
| **OPERATOR** | Supir / Operator | Hanya upload dokumen lapangan |
| **FINANCE** | Finance | Keuangan, penagihan, pembayaran, stok |

Hak akses per role bisa diubah Owner di **Settings → Users & Role → Hak Akses Role**.

### Aturan khusus

- **Akun supir** dibuat dari **Master Driver** (username + password), bukan dari “Tambah User” biasa.
- **Hapus DO** hanya **Owner**.
- **Penyimpanan Foto** hanya terlihat oleh **Owner**.
- Setelah login, Operator diarahkan ke **Upload Dokumen**; role lain biasanya ke **Dashboard**.

---

## 3. Dashboard

**Menu:** Dashboard  
**Judul:** Owner Dashboard

Ringkasan produksi & finansial untuk periode yang dipilih (filter tanggal).

### Yang ditampilkan

- **Total Armada** — Running / Standby / Breakdown / Maintenance  
- **Produksi** — ritase, tonase, rata-rata ton/rit, KM, solar  
- **Finansial** — Revenue, HPP, Profit, cash out & kas masuk  
- Grafik **Revenue vs HPP vs Profit**  
- Tabel **Performa per Unit**

**Catatan:** Revenue di dashboard bersifat akrual (dari DO verified). Kas masuk terpisah (dari pembayaran).

**Siapa yang bisa akses (default):** Owner, Manager, Admin, Finance (bukan Operator).

---

## 4. Operasional

Menu **Operasional** berisi:

| Submenu | Fungsi singkat |
|---------|----------------|
| Upload Dokumen | Supir kirim foto lapangan |
| Verifikasi Dokumen | Admin/Manager buat DO dari upload |
| Data DO | Daftar & detail semua trip/DO |
| Konsumsi Solar | Analisa liter & biaya solar per unit |

### 4.1 Upload Dokumen

**Untuk:** Supir (Operator) — atau Admin yang upload atas nama supir.

**Langkah (supir):**

1. Login sebagai akun driver (unit harus sudah di-assign di Master Unit).
2. Pilih **Trip** (rute customer).
3. Upload **Foto Surat Jalan / Tiket Timbangan** (wajib).
4. Opsional: foto nota solar, nota biaya lain, catatan.
5. Kirim — status menjadi **Menunggu verifikasi**.

**Riwayat status upload:**

- Menunggu verifikasi  
- Sudah jadi DO  
- Ditolak (lihat alasan)

Belum ada efek keuangan sampai diverifikasi.

### 4.2 Verifikasi Dokumen

**Untuk:** Admin / Manager / Owner (izin verifikasi).

**Langkah:**

1. Buka antrian upload **Menunggu**.
2. Cek foto.
3. Isi data dari tiket:
   - No. tiket, **Netto (ton)**, KM hauling  
   - Rate/ton & uang jalan (default dari master trip)  
   - Solar (liter, Rp/liter) jika ada nota  
   - Biaya lain (nominal + keterangan)  
   - Mode **gaji supir** (ikut Master Driver atau override)
4. Klik **Verifikasi & Buat DO** — atau **Tolak** dengan alasan.

**Efek:** DO status **Verified** → masuk laba-rugi (revenue & biaya aktual). Belum ada kas masuk dari customer.

### 4.3 Data DO

Daftar semua Delivery Order.

**KPI tipikal:** menunggu verifikasi, total DO, belum ditagih, total tonase.

**Per baris DO:** No. DO, tanggal, unit, driver, customer/trip, tiket, tonase, rate, revenue, status.

**Aksi:**

- Klik baris → **detail** (foto, ongkosan, untung).
- **Edit DO** (jika punya izin) — unit, driver, trip, netto, tiket, KM, solar, uang jalan, gaji.  
  DO yang sudah ditagih juga bisa diedit; total invoice dihitung ulang.
- **Hapus DO** — hanya Owner (di halaman detail).

### 4.4 Konsumsi Solar

Analisa konsumsi solar per unit: liter, L/km, biaya, status (**Boros** / **Normal** / **Hemat** / data kurang).

- Filter periode & unit  
- Export CSV  

Hanya membaca data dari biaya solar yang sudah diverifikasi; tidak mengubah kas.

---

## 5. Master Data

Menu **Master Data** → Unit | Driver | Customer.

### 5.1 Master Unit

Kelola armada dump truck / unit.

**Field penting:** nomor unit, merek/tipe, tahun, plat, kapasitas (ton), status, KM, driver default.

**Aksi:** tambah, edit, hapus, assign / ganti driver.

Status unit ikut sinkron dengan breakdown terbuka (bisa jadi **Breakdown** otomatis).

### 5.2 Master Driver

Kelola data supir & akun login.

**Field penting:** nama, ID driver, sistem gaji (per ton / bulanan / harian), tarif, status kehadiran, **username + password** (membuat akun Operator).

Satu driver idealnya di-link ke satu unit.

### 5.3 Master Customer

Kelola customer / project hauling.

**Field penting:**

- Nama customer, lokasi muat & bongkar, jarak, rate/ton, target tonase  
- **Tempo pembayaran (hari)** → menentukan jatuh tempo invoice  
- **Trip** anak: nama rute, jarak, rate (opsional), uang jalan  

Trip inilah yang dipilih supir saat upload dokumen.

**Siapa yang biasanya mengubah master:** Admin / Owner.  
Finance & Manager default hanya **lihat**.

---

## 6. Keuangan

Menu **Keuangan** (default: Finance, Owner, Manager baca; Admin biasanya **tidak** melihat menu ini).

Tab internal di setiap halaman keuangan:

**Buku Harian** | **Profitabilitas Unit** | **Kas Keseluruhan** | **Penagihan & Piutang** | **Riwayat Pembayaran**

### 6.1 Buku Harian

Laba-rugi operasional per DO terverifikasi:

**Revenue − (uang jalan + solar + gaji driver + biaya lain)** (+ komponen terkait stok/breakdown di ringkasan).

**KPI tambahan:**

- Pengeluaran Stok (kas) — **BIAYA_STOK**  
- Servis / Breakdown (kas) — **BIAYA_BREAKDOWN**

Tabel **Biaya per DO** menunjukkan rincian per trip.

### 6.2 Profitabilitas Unit

Rekap untung/rugi per unit. Klik unit untuk detail (biaya DO, breakdown, jurnal, pemakaian stok).

### 6.3 Kas Keseluruhan

Pandangan **cash basis**:

| KPI | Isi |
|-----|-----|
| Kas Masuk | Pembayaran customer + jurnal kas masuk |
| Kas Keluar | Uang jalan, solar/biaya ops, jurnal (termasuk stok & breakdown) |
| Net Kas | Masuk − Keluar |
| Pengeluaran Stok | Total **BIAYA_STOK** periode |
| Biaya Servis / Breakdown | Total **BIAYA_BREAKDOWN** periode |

Ada juga ringkasan piutang dan panel **Pergerakan Kas / Jurnal**:

- Entri otomatis (pembayaran, uang jalan, solar, stok, breakdown)  
- **Input Jurnal** manual (jika punya izin ubah HPP/jurnal)  
- Jurnal otomatis dari Stok/Breakdown **tidak dihapus** dari sini — ubah di sumbernya  

### 6.4 Penagihan & Piutang

**Fungsi:** buat invoice dari DO yang belum ditagih, pantau sisa tagihan & aging.

**Alur buat invoice:**

1. Di bagian **Siap Ditagih**, pilih customer.  
2. Centang DO status **Verified**.  
3. **Buat invoice** (tanggal, tempo hari, catatan).  
4. DO berubah **Sudah Ditagih**.

**KPI tipikal:** total piutang, belum ditagih, sisa tagihan, lewat jatuh tempo, umur piutang.

Di detail invoice bisa mencatat **pembayaran** (nominal kas, PPh 23, metode, referensi).  
Pembayaran → **kas masuk**. Jika lunas → status DO/invoice **Lunas**.

### 6.5 Riwayat Pembayaran

Daftar semua penerimaan pembayaran.

- Filter: periode, customer, metode (Transfer / Tunai / Giro / Lainnya)  
- Export Excel (CSV)  

Setiap baris = kas masuk pada tanggal bayar.

---

## 7. Breakdown & Stok Gudang

Menu **Breakdown** → **Riwayat Breakdown** | **Stok Gudang**

### 7.1 Riwayat Breakdown

Catat downtime & perbaikan unit.

**KPI bulan:** jam downtime, biaya maintenance, availability %, jumlah event (open/selesai).

**Filter:** bulan, unit.

#### Catat Breakdown

Isi:

| Field | Arti |
|-------|------|
| Unit | Unit yang rusak / servis |
| Tanggal, Mulai, Selesai | Downtime (kosongkan selesai = masih open) |
| Masalah | Deskripsi kerusakan |
| **Biaya luar / kas** | Bayar bengkel/jasa luar → **kas keluar BIAYA_BREAKDOWN** |
| **+ Barang** (dari stok) | Pakai ban/oli/sparepart gudang → stok turun, **tidak** mengurangi kas |

**Tips:**

- Belum ada barang? Isi dulu di **Stok Gudang** (beli stok).  
- Hapus breakdown → stok yang dipakai dikembalikan; jurnal biaya luar ikut dihapus.  
- Event open tanpa waktu selesai → unit bisa otomatis berstatus **Breakdown**.

### 7.2 Stok Gudang

Gudang sparepart / consumable.

**Tab:**

1. **Stok Saat Ini** — nama, kategori, qty, harga rata-rata (baris kuning jika stok &lt; 5)  
2. **Riwayat Transaksi** — IN (beli) / OUT (dipakai di breakdown)

**Kategori:** Ban, Oli, Sparepart, Lainnya.

**Aksi:**

| Tombol | Efek |
|--------|------|
| **+ Barang Baru** | Master barang (stok awal 0) |
| **🛒 Beli Stok (Kas Keluar)** | Stok naik, harga rata-rata dihitung ulang, **kas keluar BIAYA_STOK** |

Pemakaian barang ke unit dilakukan di form **Catat Breakdown**, bukan di halaman stok.

---

## 8. Laporan

Menu **Laporan**.

### 8.1 Laporan Operasional & Finansial

Filter tanggal, unit, customer.

**Tab tipikal:**

- Per DO / Trip  
- Rekap per Unit  
- Rekap per Customer  
- Rekap Harian  

Mendukung export / cetak sesuai tombol di layar.

### 8.2 Laporan Gaji Driver

Rekap gaji dari DO per periode & driver. Export CSV.

---

## 9. Settings

Ikon **gear** di kanan navbar.

### 9.1 HPP Settings

Variabel biaya referensi:

- Harga solar global, harga ban, umur ban  
- Budget maintenance, cicilan, depresiasi, moving  
- Hari operasi per bulan  
- **Mesin HPP Teoritis** ON/OFF (default OFF)  

Harga solar global juga dipakai sebagai default saat verifikasi nota solar.

### 9.2 Penyimpanan Foto (Owner saja)

Ringkasan pemakaian storage foto (UploadThing / proyeksi). Monitoring, bukan operasi harian.

### 9.3 Audit Trail

Log siapa mengubah apa (tambah / ubah / hapus), filter tabel, aksi, tanggal, user.

### 9.4 Users & Role

- Daftar user: tambah, edit, reset password, aktif/nonaktif  
- **Hak Akses Role:** centang permission per role (Umum, Operasional, Master Data, Keuangan, Sistem)  
- Simpan / reset ke default  

Hanya Owner (default) yang mengelola menu ini.

---

## 10. Alur kerja ujung ke ujung

### A. Ritase & penagihan

```text
Master (Unit, Driver, Customer+Trip)
        ↓
Supir: Upload Dokumen (+ foto)
        ↓
Admin/Manager: Verifikasi → DO Verified
        ↓
Finance: Buat Invoice → Sudah Ditagih
        ↓
Finance: Catat Pembayaran → Kas Masuk → Lunas
```

### B. Stok & perbaikan

```text
Finance/Admin: Beli Stok → Kas Keluar (BIAYA_STOK)
        ↓
Admin: Catat Breakdown
   ├─ Pakai barang gudang → stok OUT (bukan kas)
   └─ Biaya luar → Kas Keluar (BIAYA_BREAKDOWN)
```

### C. Pantauan Owner

```text
Dashboard → Profitabilitas / Kas / Laporan
Settings → User & Hak Akses bila perlu
```

---

## 11. Akun demo (seed)

Password semua akun seed: **`password123`**

| Login | Role |
|-------|------|
| `owner@felix.local` | OWNER |
| `admin@felix.local` | ADMIN |
| `finance@felix.local` | FINANCE |
| `budi` | OPERATOR (unit DT-01) |

Data demo juga mencakup: unit DT-01, driver DRV-001, customer PT Batubara Sejahtera + trip, config HPP Default 2026.

**Manager** tidak di-seed — buat manual di **Users & Role** bila dibutuhkan.

---

## 12. FAQ singkat

**Q: Kenapa revenue ada tapi kas kosong?**  
A: Revenue dari DO verified (akrual). Kas masuk baru muncul setelah pembayaran dicatat di Piutang.

**Q: Beli ban sudah kas keluar, kenapa pakai ban di breakdown tidak mengurangi kas lagi?**  
A: Benar — kas sudah keluar saat **Beli Stok**. Pemakaian hanya mengalokasikan biaya ke unit (HPP).

**Q: Supir tidak bisa upload?**  
A: Pastikan akun dibuat dari Master Driver, unit sudah di-assign ke driver tersebut, dan ada trip aktif di customer.

**Q: Tidak melihat menu Keuangan?**  
A: Role Admin default tidak punya akses keuangan. Minta Owner centang hak di **Hak Akses Role**, atau login sebagai Finance/Owner.

**Q: Jurnal stok/breakdown tidak bisa dihapus di Kas?**  
A: Sengaja. Hapus/ubah dari **Stok Gudang** (dengan proses yang sesuai) atau **Breakdown**.

**Q: Foto gagal upload di production?**  
A: Pastikan `UPLOADTHING_TOKEN` terpasang. Tanpa itu, sistem memakai upload lokal (kurang cocok di Railway).

---

## Ringkasan menu cepat

| Menu | Isi utama |
|------|-----------|
| Dashboard | KPI armada, produksi, profit, chart |
| Operasional | Upload → Verifikasi → Data DO → Solar |
| Master Data | Unit, Driver, Customer (+ trip) |
| Keuangan | Buku Harian, Profit Unit, Kas, Piutang, Pembayaran |
| Breakdown | Riwayat downtime + Stok Gudang |
| Laporan | Operasional & Gaji Driver |
| Settings | HPP, Storage (Owner), Audit, Users |

---

*Angkutan Felix — dokumentasi fitur pengguna. Untuk panduan uji QA teknis, lihat juga `docs/TESTING.md`.*
