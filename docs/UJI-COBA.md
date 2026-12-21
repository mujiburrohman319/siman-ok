# Uji coba SIMANTAP di proyek Firebase sungguhan

Panduan untuk dosen sebelum aplikasi dipakai satu kelas penuh. Emulator (`npm run test:emulator`) sudah menguji
rules dan alur, tetapi **tidak menegakkan indeks** dan tidak memakai akun Google sungguhan. Karena itu, pemeriksaan
di bawah wajib dijalankan di proyek asli.

## A. Persiapan proyek (sekali, ±15 menit)

1. **Database**: Firebase Console → Firestore Database → pastikan database bernama `siman` ada (mode produksi).
2. **Rules**: tab *Rules* database `siman` → ganti seluruh isi dengan `firestore.rules` terbaru → **Publish**.
3. **Indeks**, pilih salah satu cara:
   - Terminal: `firebase use <project-id>` lalu `firebase deploy --only firestore:indexes`.
   - Tanpa terminal: jalankan langkah B; setiap indeks yang kurang muncul sebagai tautan **Buat indeks**.
4. **Authentication** → *Sign-in method*: aktifkan *Email/Password* dan *Google*. Di *Settings → Authorized domains*,
   tambahkan domain App Hosting (mis. `xxx.hosted.app`).
5. **App Hosting**: rollout dari cabang `main`. `apphosting.yaml` sudah mengisi `VITE_FIRESTORE_DB=siman`.

## B. Cek kesiapan (setiap selesai deploy rules/indeks)

1. Masuk sebagai dosen (email di `DOSEN_AWAL`), lalu buat minimal satu kelas di **Kelas & Satker**.
2. Buka menu **Cek kesiapan** → **Mulai periksa**.
3. Ikuti saran pada hasil yang merah:
   - *Rules belum terbaru*: publikasikan ulang rules.
   - *Indeks belum tersedia*: klik tiap tautan → Create. Status indeks *Building* butuh beberapa menit.
4. Periksa ulang sampai muncul **Siap dipakai**. Peringatan kuning (mis. database `(default)`) perlu dibereskan dulu.

Selama aplikasi dipakai, bila ada kueri realtime yang gagal, dosen akan melihat pita kuning **"… kueri gagal"**
yang mengarah ke halaman ini.

## C. Uji kelas kecil (1 dosen + 3 akun mahasiswa, ±60 menit)

Siapkan 3 akun (boleh akun Google pribadi atau email uji): **M1** dan **M2** di Satker 01, **M3** di Satker 02.

| # | Siapa | Langkah | Hasil yang diharapkan |
|---|---|---|---|
| 1 | M1, M2, M3 | Daftar/masuk Google → Lengkapi profil → pilih kelas | Muncul di menu **Pengguna** dosen |
| 2 | Dosen | Tempatkan M1, M2 di Satker 01 dan M3 di Satker 02; jadikan M2 APIP Satker 01 | Header mahasiswa menampilkan satkernya |
| 3 | Dosen | Kelas & Satker → Satker 01 dan 02 → *Isi data contoh* | 12 NUP per satker; Dashboard tab Penatausahaan/Pengamanan terisi |
| 4 | M1 | Transaksi: pembelian 1 laptop (dengan lampiran PDF ≤2 MB) | Buku Barang, LBKP, dan lampiran tampil |
| 5 | M3 | Coba buka data Satker 01 lewat URL | Ditolak / kosong (isolasi satker) |
| 6 | M1 | Usulan Pengelolaan: penghapusan 1 aset RB → lengkapi dokumen → kirim sampai KPB | Tiket `PGL-…` berstatus *Menunggu disposisi*; aset terkunci |
| 7 | Dosen | Tugas Saya → disposisi ke M3 sebagai analis (Pengguna → penugasan analis Satker 01) | Tiket muncul di Tugas Saya M3 |
| 8 | M3 | Analisis + catatan → teruskan | Kembali ke koordinator |
| 9 | Dosen | Setujui → SK terbit → M1 kerjakan tindak lanjut → tutup tiket | Transaksi penghapusan terbukukan; status 9.1 |
| 10 | M1, M2 | RKBMN pengadaan → reviu APIP (M2) → ajukan | Status berjenjang sesuai penugasan |
| 11 | Dosen | Wasdal → periode baru (generate hari ini) | Satker dapat *generate* laporan |
| 12 | M1, M3 | Isi & kirim laporan wasdal | Ketepatan waktu tercatat dari jam server |
| 13 | Dosen | Inventarisasi → tingkat Pengguna Barang → rencana + tim → turunkan | Lembar kerja muncul di kedua satker |
| 14 | M1, M3 | Selesaikan lembar kerja inventarisasi | Rekap payung 100% → dosen terbitkan laporan |
| 15 | Dosen | Dashboard → Rekapitulasi per tingkat; Wasdal → Konsolidasi berjenjang | Angka per satker sesuai; jenjang terkirim berurutan |
| 16 | Dosen | Skenario: terbitkan 1 kasus → M1 kerjakan → nilai | Nilai otomatis + rekap Excel |

Catat setiap kendala (langkah, akun, pesan galat, tangkapan layar). Pesan galat teknis juga terlihat di
konsol browser (F12) dengan awalan `[SIMANTAP]`.

## D. Setelah uji coba

- Hapus akun uji dari **Pengguna** bila perlu, atau biarkan sebagai satker contoh.
- Pantau pemakaian di Console → Firestore → *Usage* (paket gratis: 50 rb baca & 20 rb tulis per hari). Catat angka
  sesudah uji kelas kecil untuk memperkirakan kebutuhan satu kelas penuh. Lampiran disimpan di Firestore (base64), jadi batasi unggahan besar.
