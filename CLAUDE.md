# SIMANTAP — catatan untuk Claude Code

Simulator Manajemen Aset Negara untuk praktikum MK Manajemen Barang Milik Negara,
Prodi Akuntansi Sektor Publik, Politeknik Negeri Sambas. Meniru alur kerja SIMAN untuk
pembelajaran; **bukan** sistem resmi, tanpa logo/branding Kemenkeu atau DJKN.

PRD: https://claude.ai/artifact/Dkqb4L4oJzxDpCyAphfJHv

## Perintah

```bash
npm install
cp .env.example .env.local   # isi kredensial Firebase
npm run dev                  # http://localhost:5173
npm test                     # uji logika domain (node:test, tanpa Firebase)
npm run test:emulator        # uji firestore.rules + alur end-to-end db.js di Firebase Emulator (butuh Java)
npm run emulators            # Auth + Firestore lokal; app memakainya bila VITE_USE_EMULATOR=true
npm run build
firebase deploy --only firestore:rules,firestore:indexes   # setelah `firebase use <project>`
npm start                    # server.js menyajikan dist/ di $PORT (dipakai Firebase App Hosting)
```

Deploy App Hosting: `apphosting.yaml` + `server.js` (tanpa dependensi). `vite.config.js` memetakan
`FIREBASE_WEBAPP_CONFIG` (disediakan App Hosting saat build) ke `VITE_FIREBASE_*`.

## Stack dan prinsip

- React 18 + Vite 6 + Tailwind 4, react-router 7 (paket `react-router`, bukan `react-router-dom`), lucide-react, Firebase JS SDK 13.
- `firebase-tools` sengaja tetap seri 15: seri 16 mewajibkan Java 25 untuk emulator.
- Firebase Auth (email/kata sandi + Google) + Cloud Firestore named database `siman`.
  Masuk Google: popup, beralih ke redirect bila diblokir; pengguna tanpa profil diarahkan ke "Lengkapi profil".
- **100% online**: Firestore satu-satunya sumber data. Jangan menambah localStorage/mode offline untuk data.
- Antarmuka dan istilah berbahasa Indonesia, mengikuti PP 27/2014 jo. PP 28/2020, PMK 150/2014, PMK 181/2016.
- Label "Aplikasi Simulasi Pembelajaran" harus tetap tampil di setiap halaman.

## Peta kode

| Path | Isi |
| --- | --- |
| `src/lib/bmn.js` | **Logika domain murni** (tanpa Firebase): jenis transaksi, kapitalisasi, penyusutan, LBKP, aturan RKBMN, aksi persetujuan usulan. Semua aturan bisnis baru masuk ke sini dan diuji di `tests/`. |
| `src/lib/wasdal.js` | Temuan wasdal otomatis (14 jenis aset tetap + 5 jenis persediaan/rekonsiliasi, = "Pemantauan oleh Sistem") + skor kepatuhan; ringkasan Neraca BMN (Buku Barang vs Daftar Barang). |
| `src/lib/wasdalPersediaan.js` | Temuan persediaan & rekonsiliasi (`temuanPersediaan`, digabung ke `temuanWasdal` bila datanya diberikan): opname semesteran (`statusOpnameSemester`, jendela bulan terakhir semester + 31 hari), persediaan berpotensi usang (`persediaanUsang`, `ref.batasUsangHari`), mutasi usang tanpa BA, selisih rekonsiliasi SIMAK–SAKTI tanpa penjelasan, BAR belum final (`periodeRekonsiliasi`). Tanpa `asetIds` (tidak masuk baris laporan wasdal per aset). |
| `src/lib/penilaian.js` | Pencocokan jawaban skenario dengan kunci (transaksi BMN, mutasi persediaan — nilai keluar diuji FIFO —, tiket), skor per kriteria/rubrik Sub-CPMK, nilai huruf, templat skenario mutasi BMN (`templatSkenario`) dan persediaan (`templatSkenarioPersediaan`), salin skenario antar kelas (`salinSkenario`, geser tahun opsional). |
| `src/lib/persediaan.js` | Mutasi persediaan FIFO, opname (selisih), LBKP persediaan. |
| `src/lib/rekonsiliasi.js` | Rekonsiliasi SIMAK-BMN vs SAKTI per akun & per nomor SP2D. |
| `src/lib/kodefikasi.js` | Parser CSV kodefikasi (impor dosen). Daftar aktif dipasang di `src/data/kodeBarang.js` (`setKodefikasi`). |
| `src/lib/lampiran.js` | Validasi & pemotongan berkas lampiran (base64 di Firestore). |
| `src/lib/ekspor.js` | Penulis .xlsx (fflate) dan PDF (jsPDF, dimuat saat dibutuhkan). Dipakai lewat `<TombolEkspor>`. |
| `src/lib/tiket.js` | Mesin tiket ala SIMAN: status bernomor (1.1 Draf Satker … 9.x akhir), peran (operator, KPB, koordinator, analis), aksi + transisi (termasuk koordinator `tarik_disposisi`/`ambil_alih` dari 2.2), tenggat per status (`TENGGAT_DEFAULT`, `tenggatTiket`; diubah di Referensi → `ref.tenggatStatus`), nomor tiket `PGL-{kodeSatker}-{tahun}-{urut}`. Daftar transisi wajib sama dengan `TRANSISI_TIKET()` di rules (dijaga `tests/tiket.test.js`). |
| `src/lib/pengelolaan.js` | Pengelolaan tiga tahap: matriks kewenangan (`pemutusUsulan`, latihan, dapat diedit di Referensi), dokumen wajib per tahap, langkah tindak lanjut per jenis, syarat aksi tiket, billing/NTPN/jadwal PNBP simulasi, lelang, jangka waktu SK, validasi SK & ralat. |
| `src/lib/cetakSK.js` | Cetak SK persetujuan (PDF, simulasi) + lampiran daftar aset. |
| `src/lib/cetakKIB.js` | Cetak KIB per aset (PDF + QR) dan label NUP ber-QR (3×8 per A4); `isiKartu()`/`isiQR()` murni. |
| `src/lib/wasdalPeriodik.js` | Laporan wasdal periodik: waktu periode (WIB), baris otomatis/manual, rekap, syarat kirim, ketepatan, konsolidasi, penertiban; kode formulir latihan (`FORMULIR_WASDAL`: PL-1 laporan, PL-2 BA pemantauan, PL-3 penertiban, PB-1…PB-5 konsolidasi), konsolidasi berjenjang (`TINGKAT_KONSOLIDASI` Eselon I → Pengguna Barang → Kantor Wilayah → Direktorat, `snapshotKonsolidasi`, `syaratKonsolidasi`). |
| `src/lib/penilaianProses.js` | Ringkasan tiket dari log, skor proses satker (lama tiket, kelengkapan dokumen, pengembalian, ketepatan wasdal), skor analis, langkah skenario bertipe tiket. |
| `src/lib/idle.js` | BMN idle: status & aksi (identifikasi → klarifikasi KPKNL → jawaban satker → penetapan/tidak idle → penyerahan), nomor `IDL-`, kandidat. `TRANSISI_IDLE()` di rules wajib sama (dijaga `tests/r5a.test.js`). |
| `src/lib/evaluasi.js` | Evaluasi kinerja BMN: indikator teknis, utilisasi, finansial (komersial) / ekonomi (non komersial), scorecard berbobot, kategori + rekomendasi, syarat laporan & selesai. |
| `src/lib/asuransi.js` | Asuransi BMN: objek (gedung/AAB), profil risiko, harga pertanggungan, premi latihan, sinkron RKBMN pemeliharaan. |
| `src/lib/perencanaan.js` | Perencanaan lanjutan: jenis RKBMN + RP3BMN (penggunaan, pemanfaatan, pemindahtanganan, penghapusan) dan syarat objeknya, alur berjenjang (`AKSI_RKBMN`; `TRANSISI_RKBMN()` di rules wajib sama, dijaga `tests/perencanaan.test.js`), penelitian KPKNL, rekap kolektif, baris Hasil Penelaahan, SBSK eksisting, cek usulan terhadap RP3BMN. |
| `src/lib/inventarisasiPayung.js` | Inventarisasi payung tingkat Pengguna Barang: nomor `INV-`, syarat turunkan (ST, tim + ketua, satker, jadwal), sesi turunan per satker, rekap per tingkat + ketepatan, syarat tutup (laporan). |
| `src/lib/dasbor.js` | Dashboard per fungsi (penatausahaan, pengamanan, pemeliharaan, pemanfaatan, pemindahtanganan & penghapusan) + rekapitulasi per tingkat (`INDIKATOR_REKAP`, `rekapTingkat`). UI: `src/components/DasborFungsi.jsx`. |
| `src/lib/kesiapan.js`, `src/pages/Kesiapan.jsx` | Cek kesiapan proyek sungguhan (dosen): konfigurasi, probe rules, indeks collection group (`DAFTAR_CEK`, `klasifikasiGalat` → tautan Buat indeks). `src/lib/galatKueri.js` mencatat kueri realtime yang gagal (banner dosen). Kueri collection group baru → tambah ke `DAFTAR_CEK` + `firestore.indexes.json` (dijaga `tests/kesiapan.test.js`). Panduan: `docs/UJI-COBA.md`. |
| `src/lib/cetakHP.js` | Cetak Hasil Penelaahan (PDF) per satker atau kolektif. |
| `src/components/RKBMNBerjenjang.jsx` | Tahapan, jejak verifikasi, panel verifikasi Eselon I/Pengguna Barang, kertas kerja penelitian analis, antrean verifikator di Tugas Saya. |
| `src/pages/Optimalisasi.jsx` | Menu Idle, Evaluasi & Asuransi (tiga tab). |
| `src/lib/tugas.js` | `useTugasSaya()`: tiket yang menunggu tindakan pengguna (satker sendiri, analis, koordinator). |
| `src/lib/db.js` | Penulisan Firestore. `catatTransaksi()`/`catatMutasiPersediaan()` memakai `runTransaction` agar data induk dan bukunya selalu konsisten. |
| `src/lib/akses.js` | Peran, daftar dosen awal (`DOSEN_AWAL`), sinkron profil setelah verifikasi email, aturan ubah peran. |
| `src/lib/auth.jsx` | Login, verifikasi email, profil `users/{uid}`, peran, referensi aktif (`referensi/config` digabung dengan `REFERENSI_DEFAULT`). |
| `src/lib/satker.jsx` | Satker aktif (mahasiswa: miliknya; dosen: dipilih di header) + langganan realtime aset & transaksi. |
| `src/data/kodeBarang.js` | Kodefikasi barang **contoh** + registri kodefikasi aktif (hasil impor CSV). Pakai `cariKode()`/`daftarKode()`, jangan `KODE_BARANG` langsung. |
| `src/components/TiketDetail.jsx` | Detail tiket: tahapan, info + pemutus, panel SK, dokumen wajib per tahap, tindak lanjut berurutan, aksi sesuai peran (diblokir bila syarat belum lengkap), log status. |
| `src/components/ui.jsx`, `umpan.jsx` | Komponen dasar (Card, Table, Tabs, Paging, TombolEkspor…), toast `useToast()`, dialog `useKonfirmasi()`. Aksi yang tidak dapat dibatalkan wajib dikonfirmasi. |
| `src/data/kib.js` | Field KIB per jenis. |
| `src/pages/WasdalPeriodik.jsx` | Tab Wasdal: laporan periodik satker, penertiban, pemantauan insidentil, konsolidasi Pengguna Barang (dosen). |
| `src/pages/*` | Dashboard, Skenario (soal/penilaian), Aset/KIB, Transaksi (Buku Barang), Persediaan, Inventarisasi, Laporan (LBKP, Neraca BMN, DBKP, Intra/Ekstra, DBR, RB/Hilang, PNBP), Rekonsiliasi, Wasdal, RKBMN, Usulan, Telaah (dosen), Tugas Saya, Kelas, Pengguna (dosen), Referensi. Halaman dimuat per bagian (`React.lazy` di `App.jsx`). |
| `firestore.rules` | Keamanan per peran. Transaksi tidak bisa diubah/dihapus (jejak audit). |

## Model data Firestore

```
users/{uid}            nama, nim, email, role: kpb|pengelola|admin, kelasId, satkerId, emailTerverifikasi
kelas/{id}             nama, mk, tahunAkademik, semester, dosenUid
  penugasan/{uid}      peran ['analis_kpknl'], satkerTugas[satkerId], eselon1[satkerId], penggunaBarang[satkerId], nama
                       (diatur dosen di menu Pengguna; eselon1/penggunaBarang = verifikator RKBMN berjenjang)
  periodeWasdal/{id}   nama, jenis, tahun, tglGenerate, batasKirim (ISO) + generateAt/batasAt (Timestamp WIB; dipakai rules)
  inventarisasiPayung/{id} nomor INV-, judul, jenis, tahun, mulai, batas, nomorST, tim[{nama,peran}], satkerIds[], status draft→berjalan→selesai,
                       sesiIds{satkerId: inventarisasiId}, laporan{nomor,tanggal,catatan,rekap} (dosen)
  konsolidasiWasdal/{id} periodeId, tingkat eselon1|pengguna_barang|kanwil|direktorat, uid, nama, satkerIds[], rekap{}, catatan, dikirimPada
                       (id = periode-tingkat, eselon1: periode-eselon1-uid; sekali kirim; eselon1 oleh mahasiswa ditugaskan atas satker binaannya)
referensi/config       batasKapitalisasi{peralatan,gedung}, batasPemeliharaan, sbsk[{id,jenis,dasar,standar,satuan,kodeAwalan,ukur}],
                       tahunAnggaran, kewenangan[]|null, tenggatStatus{status: jam}|null, batasUsangHari
referensi/kodefikasi   jumlah, jumlahBagian, sumber   (+ referensi/kodefikasi_{i}: daftar[] ≤2.500 kode)
skenario/{id}          kelasId, judul, petunjuk, batas, status draft|terbit|ditutup, rubrik[], langkah[], disalinDari
  kunci/jawaban        langkah{langkahId: {jenis, tanggal, nomorDokumen, kodeBarang|target, nilai, kondisiBaru}
                       | {tipe:'tiket', jenisUsulan, target, batas} | {tipe:'persediaan', jenis, tanggal, kodeBarang, qty, nilai, nomorDokumen}}  (dosen saja)
  nilai/{satkerId}     total, huruf, rubrik[], langkah[], proses{skor, komponen[]}, manual{}, catatan, terbit
satker/{id}            kode, nama, kelasId, anggota[uid], apipUids[uid], kpbUids[uid] (kosong = semua anggota KPB)
  tiket/{id}           nomor, modul pengelolaan, jenis, judul, asetIds[], data{}, status, posisi, statusSejak,
                       logTerakhir, analisUid, analisNama, keputusan{nomorSK,tanggal,pemutus,skId,jangkaWaktu},
                       tindakLanjut{kodeLangkah:{selesai,...}}, data{nilaiPerolehan, pemutus, rincianAset[]...}, dibuatOleh
    log/{id}           aksi, dari, ke, uid, nama, peran, catatan (wajib kecuali 'buat'), waktu   (tidak dapat diubah)
  penomoran/{modul-tahun} n (hanya naik 1)
  asetKunci/{asetId}   tiketId, nomor  (aset dikunci selama tiket belum final)
  sk/{id}              nomor, tanggal, jenis, asetIds[], pemutus, jangkaWaktu{mulai,bulan,selesai}, tiketId|lama:true, ralat[]
                       (diterbitkan dosen saat menyetujui; satker hanya merekam SK lama)
  aset/{id}            kodeBarang, nup, namaBarang, merk, nilai, tglPerolehan, kondisi B|RR|RB,
                       status aktif|rusak_berat|hilang|dihentikan|dihapus, statusPenggunaan, trxTerakhir,
                       pemanfaatan{}, intrakomptabel, bersejarah, lokasiRuang, kib{} (AAB: stnk, stnkBerlaku),
                       foto{lampiranId, thumb: data URL JPEG ≤40.000 karakter}
  laporanWasdal/{periodeId} status draft|dikirim|dikembalikan|diterima, manual{asetId:{jenis[],keterangan}} (hanya sebelum
                       generateAt), otomatis{asetId:{jenis[]}} (sekali, setelah generateAt), digenerate, isian{asetId:{administrasi,
                       lapangan,rencana}}, dikirimPada (= request.time), tepatWaktu (dicek rules), catatanPB, riwayat[]
  penertiban/{id}      nomor PNT-, asetId, jenisTemuan[], sumber{tipe laporan|pemantauan,id}, status terbuka|proses|selesai (final),
                       bentuk, surat{nomor,tanggal}, catatan, riwayat[]
  pemantauan/{id}      nomor PMT-, judul, tanggal, tim[], temuan{asetId:{jenis,uraian}}, status berjalan|selesai, baNomor (dosen)
  idle/{id}            nomor IDL-, asetId, status identifikasi→klarifikasi→dijawab→ditetapkan→diserahkan | tidak_idle, klarifikasi{},
                       jawaban{}, penetapan{}, bast{}, trxId (penyerahan = transaksi penyerahan_ke_pengelola satu batch), riwayat[]
  evaluasi/{id}        nomor EVK-, asetId, sifat komersial|nonkomersial, tim{nomorST,anggota[]}, teknis{}, utilisasi{}, finansial{},
                       simpulan, skor, kategori, status draft→laporan→selesai (dosen/analis), monitoring[{triwulan,realisasi}] (satker)
  asuransi/{tahun}     baris[{asetId,faktor{},taksiran}], status draft→diajukan→disetujui|dikembalikan, telaah (dosen)
  transaksi/{id}       jenis, tanggal, asetId, efek[{akun,nilai}], dokumen{jenis,nomor}, dibuatOleh
  rkbmn/{tahun-jenis}  jenis pengadaan|pemeliharaan|penggunaan|pemanfaatan|pemindahtanganan|penghapusan (empat terakhir = RP3BMN,
                       baris aset {asetId,label,bentuk,uraian,biaya}); status draft→reviu_apip→verif_es1→verif_pb→diajukan→disetujui
                       | dikembalikan; baris[], reviuApip, verifikasi{es1,pb:{hasil,catatan,oleh,tanggal}}, penelitian{centang,
                       rekomendasi{barisKey},simpulan,oleh} (analis), telaah, tandaTangan[],
                       perubahan{status draft|diajukan|disetujui|ditolak, alasan, baris[], telaah}, revisi, riwayatRevisi[]
  sbskEksisting/{tahun} dasar{sbskId: jumlah}, hasil[], digenerate
  usulan/{id}          jenis, asetIds[], status diajukan|disetujui|ditolak, nomorSK
  inventarisasi/{id}   jenis sensus|opname_kdp, hasil{asetId:{ditemukan,kondisi}}, status, selesaiPada; turunan payung: payungId, payungNomor,
                       batas, tim[], nomorST (tidak dapat diubah/dihapus satker)
  pnbp/{id}            sumber, nilai, nomorSK, kodeBilling, ntpn, tiketId
  persediaan/{id}      kode, nama, satuan, saldoQty, lapisan[{tanggal,qty,harga}] (FIFO), tglTerakhir, mutasiTerakhir
  mutasiPersediaan/{id} jenis, arah masuk|keluar, tanggal, barangId, qty, nilai, rincian[] FIFO, dokumen, dibuatOleh, sumber{opname}  (tidak dapat diubah)
  opnamePersediaan/{id} tanggal, nomorBA, hasil{barangId:{buku,fisik}}, jumlahBarang, jumlahSelisih, dibuatOleh  (bukti opname, juga tanpa selisih; tidak dapat diubah)
  sakti/{id}           tanggal, akunBelanja, akun, uraian, nilai, nomorSP2D   (diisi dosen)
  rekonsiliasi/{periode} penjelasan{akun: teks}, status draft|final, ringkasan[]
  lampiran/{id}        induk{tipe aset|transaksi|tiket, id}, jenisDokumen, nama, tipe (tiket: PDF saja), ukuran ≤2 MB, jumlahPotong, dibuatOleh
    potong/{i}         data (base64 ≤950.000 karakter)
```

Catatan: PRD menulis `kelas/{k}/satker/{s}`; implementasi memakai koleksi `satker` tingkat atas
dengan field `kelasId` agar aturan keamanan dan query lebih sederhana.

## Aturan penting (jangan dilanggar)

1. Nilai, kondisi, dan status aset **hanya** berubah lewat `catatTransaksi()` → `terapkanTransaksi()`.
   Atribut lain (merk, lokasi, KIB, status penggunaan) lewat `ubahAtributAset()`.
   Ditegakkan juga oleh `firestore.rules`: perubahan field nilai/kondisi/status wajib satu batch dengan transaksi
   baru, dan `aset.trxTerakhir` menunjuk transaksi itu (transaksi pun harus berpasangan dengan asetnya).
   Mengubah `firestore.rules` atau `db.js` → jalankan `npm run test:emulator`.
2. `transaksi.efek` = pengaruh ke neraca intrakomptabel per akun. LBKP dihitung dari efek ini;
   uji `LBKP ... sama dengan saldo dari aset` menjaga konsistensinya. Jenis transaksi baru wajib menambah uji.
3. Koreksi = transaksi baru. Jangan pernah menambah update/delete pada `transaksi`.
4. Dokumen RKBMN baru selalu dibuat dengan status `draft` (diwajibkan rules). KPB hanya mengisi field penyusun;
   CHR APIP, verifikasi Eselon I/Pengguna Barang (lewat `aksiRKBMN()`), penelitian analis, telaah, dan tanda tangan diisi
   pihak masing-masing. Transisi berjenjang baru → ubah `AKSI_RKBMN` **dan** `TRANSISI_RKBMN()` di rules. Perubahan hasil penelaahan hanya lewat field `perubahan`.
5. Saldo persediaan hanya berubah lewat `catatMutasiPersediaan()` (pasangan `mutasiTerakhir`, pola sama dengan `trxTerakhir`).
6. Kunci jawaban skenario hanya di `skenario/{id}/kunci/*`; jangan pernah menaruh kunci di dokumen skenario.
7. Lampiran disimpan di Firestore (bukan Cloud Storage: Storage proyek baru butuh paket Blaze dan rules-nya tidak dapat
   membaca keanggotaan satker di named database). Lampiran transaksi tidak dapat dihapus.
8. Status tiket hanya berubah lewat `jalankanAksiTiket()`/`setujuiTiketPengelolaan()`: satu batch tiket + log baru
   (`logTerakhir`). Transisi baru → ubah `AKSI_TIKET` di `tiket.js` **dan** `TRANSISI_TIKET()` di rules.
   Usulan pengelolaan baru selalu berupa tiket; koleksi `usulan` lama hanya dibaca.
   Pengelolaan: setujui (2.3→3.1) menerbitkan SK + memperbarui status penggunaan; transaksi pengurangan & PNBP
   hanya lewat `kerjakanTindakLanjut()` (berurutan, menurut `langkahTindakLanjut`). Tiket ditutup KPB (3.2→9.1).
9. Aturan bisnis baru → fungsi murni di `src/lib/*.js` + uji di `tests/`; perubahan rules/db → uji di `tests/emulator/`.

## Bootstrap dosen pertama (tanpa Firebase Console)

Email di `DOSEN_AWAL` (`src/lib/akses.js`) — saat ini `mujiburrohman319@gmail.com` — otomatis berperan
Pengelola Barang setelah **emailnya terverifikasi**: masuk dengan Google (email Google sudah terverifikasi,
langsung aktif), atau daftar email/kata sandi → klik tautan verifikasi → "Saya sudah verifikasi". Daftar yang sama ada di fungsi `dosenAwal()` di `firestore.rules`; keduanya wajib
sama (dijaga `tests/akses.test.js`) dan rules harus di-deploy agar berlaku. Verifikasi wajib karena
pendaftaran email/kata sandi tidak membuktikan kepemilikan email.
Dosen/asisten berikutnya, penurunan peran, dan penempatan satker diatur di menu **Pengguna** (`src/pages/Pengguna.jsx`).
Dosen tidak dapat menurunkan perannya sendiri; dosen awal tidak dapat diturunkan dari panel.

## Status terhadap PRD

Selesai (R1 + sebagian R2):
- M0 dashboard + referensi (batas kapitalisasi, batas pemeliharaan, SBSK latihan dapat diedit).
- M1 daftar aset, NUP otomatis, KIB (tanah, gedung, bangunan air, AAB, alat besar), intra/ekstrakomptabel, aset bersejarah.
- M2 29 jenis transaksi PMK 181/2016, penyusutan garis lurus semesteran, inventarisasi (sensus/opname KDP) dengan pembukuan otomatis,
  LBKP semesteran/tahunan + cek silang, DBKP, Buku Intra/Ekstra/Bersejarah, DBR, Daftar RB/Hilang, Buku PNBP, cetak via browser.
- M3 RKBMN pengadaan (uji SBSK + ketersediaan + BMN idle) dan pemeliharaan (uji objek PMK 150/2014), reviu APIP, penelaahan, tanda tangan simulasi.
- M4–M6 usulan 13 jenis; persetujuan dosen membukukan transaksi/ubah status penggunaan; sewa mencatat PNBP.
- Kelas, satker, anggota, peran APIP, data contoh 12 NUP.
- R2/R3 (sesi berikutnya): ekspor Excel/PDF semua laporan, toast & konfirmasi, paging Buku Barang/Daftar Aset,
  code-splitting; wasdal otomatis + Neraca BMN; skenario kasus dengan penilaian otomatis, rubrik Sub-CPMK, rekap Excel;
  persediaan (FIFO, opname, LBKP persediaan); usulan perubahan hasil penelaahan RKBMN; rekonsiliasi SIMAK–SAKTI;
  lampiran dokumen sumber & foto (≤2 MB); impor kodefikasi CSV.
- Uji: `npm test` (domain) + `npm run test:emulator` (aturan keamanan + alur end-to-end dosen/KPB/APIP).

- R4a: mesin tiket bernomor + log status, peran berjenjang (operator → KPB → koordinator/dosen → analis KPKNL/mahasiswa
  yang ditugaskan), menu Tugas Saya, disposisi; Usulan Pengelolaan memakai tiket, aset terkunci selama tiket berjalan.
- R4b: pengelolaan tiga tahap (permohonan → penetapan/SK → tindak lanjut), matriks kewenangan, dokumen wajib PDF per tahap,
  SK + cetak PDF + ralat, tindak lanjut (perjanjian, billing & NTPN simulasi → Buku PNBP, lelang, BAST/BA → pembukuan),
  perekaman SK lama, pemantauan jangka waktu, Tiket & SK di detail aset.
- R4c: laporan wasdal periodik (periode dosen, generate otomatis, baris manual sebelum generate, isian status/rencana TL,
  kirim dengan waktu server + ketepatan, BA PDF, bebas ketidaksesuaian), konsolidasi Pengguna Barang (terima/kembalikan,
  rekap gabungan), penertiban otomatis (selesai bila temuan sistem hilang), pemantauan insidentil + BA;
  Master Aset (tab detail, foto utama, cetak KIB + QR, label NUP, STNK); rubrik sumber "proses", skor analis,
  langkah skenario bertipe tiket.
- R5a: BMN idle (identifikasi, surat klarifikasi, jawaban, penetapan, penyerahan ke Pengelola → pembukuan), evaluasi kinerja
  (tim, kertas kerja, scorecard, laporan, monitoring triwulan), asuransi BMN (profil risiko, harga pertanggungan, premi, sinkron RKBMN).
- R5b: RKBMN berjenjang (APIP → Eselon I → Pengguna Barang → penelitian analis KPKNL → penelaahan Pengelola), verifikator
  mahasiswa via penugasan, RP3BMN (penggunaan, pemanfaatan, pemindahtanganan, penghapusan) + syarat objek, SBSK eksisting
  (generate dari Daftar Barang, isi baris pengadaan dari kekurangan), penelaahan kolektif, cetak Hasil Penelaahan (per satker/kolektif),
  peringatan usulan pengelolaan yang belum tercantum di RP3BMN.
- R5c: inventarisasi payung tingkat Pengguna Barang (rencana + tim ber-ST, diturunkan ke satker, rekap per tingkat, laporan),
  dashboard per fungsi (5 tab) + rekapitulasi per tingkat (dosen), konsolidasi wasdal berjenjang (Eselon I mahasiswa → Pengguna Barang
  → Kantor Wilayah → Direktorat, snapshot rekap per jenjang, ekspor).
- Sisa PRD: tenggat per status tiket (penanda di Tugas Saya, detail, Usulan, Telaah; dapat diubah di Referensi), koordinator
  menarik tiket dari analis (2.2→2.1, analis dilepas) atau mengambil alih analisis (2.2→2.3); tiket di analis yang lewat tenggat
  muncul di Tugas Saya dosen; label Formulir PL/PB (latihan) pada ekspor wasdal.
- Wasdal persediaan: opname semesteran (catatan opname tanpa selisih + riwayat), persediaan berpotensi usang, mutasi usang tanpa BA,
  temuan dari hasil rekonsiliasi (selisih tanpa penjelasan, BAR belum final); label Persediaan/Rekonsiliasi di daftar temuan.
- Skenario persediaan: langkah bertipe mutasi persediaan (jenis, tanggal, barang, kuantitas, nilai FIFO, nomor dokumen)
  + templat contoh persediaan (pembelian, pemakaian FIFO, usang, selisih opname); salin skenario ke kelas lain sebagai draf
  (kunci ikut, nilai tidak, geser tahun opsional).
  Peta jalan R5 dst. ada di PRD SIMAN-like: https://claude.ai/artifact/9gZgnCFKePMgBPY9YiTxtx

Backlog (urutan disarankan):
1. Uji coba proyek sungguhan: alur 2–16, rules, dan 6 indeks collection group siap (Cek kesiapan 17/17; hasil di
   `docs/UJI-COBA.md` bagian E). Berikutnya uji kelas kecil dengan mahasiswa sungguhan. Di `npm run dev`, listener yang gagal (indeks belum ada)
   dapat membuat Firestore SDK 11 macet (StrictMode) — produksi tidak terdampak; SDK kini 13, belum diuji ulang pada kasus itu.
2. Pembatasan kuota lampiran per satker; pratinjau gambar langsung di aplikasi.

## Penyederhanaan yang disengaja

- Penyusutan memakai nilai aset saat ini sejak tanggal perolehan awal (pengembangan tidak dihitung terpisah).
- Tanda tangan Pengguna/Pengelola Barang berupa nama + tanggal, bukan TTE.
- Tarif sewa memakai rumus pembanding sederhana (nilai buku × 3,33% × bulan/12), bukan formula PMK sewa.
- Persediaan memakai FIFO dan mutasi wajib kronologis; kodefikasi persediaan & akun belanja SAKTI bersifat ilustratif.
- Rekonsiliasi hanya membandingkan perolehan yang dibiayai belanja (pembelian, pengembangan, pembelian persediaan).
- Matriks kewenangan & daftar dokumen wajib bersifat latihan; koordinator (dosen) menandatangani atas nama pemutus mana pun.
  Billing hanya untuk tagihan pertama; jadwal periode berikutnya ditampilkan tetapi tidak ditagih.
- Penilaian otomatis mencocokkan transaksi lewat nomor dokumen; skala huruf di `src/lib/penilaian.js` dapat disesuaikan.
- Skor proses & analis memakai ambang latihan (`AMBANG_PROSES`): tiket ideal ≤7 hari (0 pada 30 hari), analisis ideal ≤24 jam.
- Laporan wasdal: baris otomatis = temuan Pemantauan oleh Sistem tingkat aset saat generate (tidak ikut berubah sesudahnya);
  ketepatan dinilai terhadap batas kirim 23.59 WIB. Penertiban jenis manual selesai cukup dengan surat.
- Angka SBSK dan kodefikasi adalah contoh; dosen menyesuaikan.
- Eselon I dan Pengguna Barang diperankan mahasiswa yang ditugaskan atau dosen; pemetaan SBSK → kode barang dan daftar periksa
  penelitian bersifat latihan. RP3BMN tidak memblokir usulan pengelolaan, hanya memberi peringatan.
- Korwil digabung ke Eselon I; Kantor Wilayah dan Direktorat (sisi Pengelola) diperankan dosen. Indikator dashboard & skor pengamanan
  bersifat latihan (`dasbor.js`). Inventarisasi payung memakai satu tim untuk semua satker.
- Wasdal persediaan: jendela opname semesteran (bulan terakhir semester s.d. 31 hari sesudahnya) dan batas usang 365 hari bersifat latihan;
  temuan rekonsiliasi dihitung ulang dari data SAKTI per semester, bukan dari ringkasan BAR yang tersimpan.
- Tenggat per status tiket (jam) dan kode formulir PL/PB bersifat latihan, bukan ketentuan atau nomor formulir resmi.
- Tarif premi asuransi, bobot scorecard evaluasi (40/30/30) dan ambang kategori kinerja bersifat latihan (`asuransi.js`, `evaluasi.js`).
