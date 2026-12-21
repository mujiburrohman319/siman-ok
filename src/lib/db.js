// Lapisan data Firestore. Semua penulisan aset + transaksi dilakukan atomik (runTransaction)
// sehingga Daftar Barang dan Buku Barang selalu konsisten.
import {
  addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch, arrayRemove, arrayUnion, Timestamp,
} from 'firebase/firestore'
import { db } from './firebase.js'
import { terapkanTransaksi, aksiPersetujuan, JENIS_USULAN, REFERENSI_DEFAULT, TransaksiError } from './bmn.js'
import { PersediaanError, terapkanMutasi } from './persediaan.js'
import { potong } from './lampiran.js'
import { bagiKodefikasi } from './kodefikasi.js'
import { STATUS_TIKET, TiketError, logDibuat, nomorTiket, terapkanAksi } from './tiket.js'
import {
  JENIS_BERJANGKA, PengelolaanError, cekLangkahAktif, jadwalPembayaran, jangkaWaktu, kodeBilling, langkahTindakLanjut,
  nilaiTagihan, pemutusUsulan, syaratAksi, validasiLelang, validasiNTPN, validasiRalat, validasiSK,
} from './pengelolaan.js'
import {
  WasdalError, barisLaporan, barisOtomatis, cekSelesaiPenertiban, cekTambahManual, nomorPenertiban, penertibanBaru, syaratKirim,
  idKonsolidasi, tahapPeriode, tepatWaktu, waktuPeriode,
} from './wasdalPeriodik.js'
import { ringkasTiket, skorProses } from './penilaianProses.js'
import { IdleError, nomorIdle, terapkanAksiIdle } from './idle.js'
import { terapkanAksiRKBMN } from './perencanaan.js'
import { PayungError, nomorPayung, sesiTurunan, syaratTutup } from './inventarisasiPayung.js'

const col = (...p) => collection(db, ...p)

/**
 * Mencatat transaksi BMN. asetId = null untuk perolehan (aset baru dibuat).
 * @returns {Promise<string>} id aset
 */
export async function catatTransaksi({ satkerId, asetId, input, uid, ref = REFERENSI_DEFAULT, sumber = null, tambahan = null }) {
  return runTransaction(db, async (tx) => {
    let aset = null
    let asetRef
    if (asetId) {
      asetRef = doc(db, 'satker', satkerId, 'aset', asetId)
      const snap = await tx.get(asetRef)
      if (!snap.exists()) throw new TransaksiError('Aset tidak ditemukan')
      aset = snap.data()
    } else {
      asetRef = doc(col('satker', satkerId, 'aset'))
    }
    const hasil = terapkanTransaksi(aset, input, ref)
    const now = serverTimestamp()
    // trxTerakhir memasangkan aset dengan transaksi ini; firestore.rules menolak perubahan nilai tanpa pasangan.
    const trxRef = doc(col('satker', satkerId, 'transaksi'))
    if (asetId) tx.update(asetRef, { ...hasil.aset, trxTerakhir: trxRef.id, updatedAt: now })
    else tx.set(asetRef, { ...hasil.aset, trxTerakhir: trxRef.id, createdAt: now, updatedAt: now })
    tx.set(trxRef, { ...hasil.transaksi, asetId: asetRef.id, dibuatOleh: uid, sumber, createdAt: now })
    if (tambahan) tambahan(tx, { asetId: asetRef.id, trxId: trxRef.id }) // dokumen lain yang harus satu transaksi (mis. BMN idle)
    return asetRef.id
  })
}

export async function ubahAtributAset(satkerId, asetId, patch) {
  // Atribut non-nilai (lokasi, merk, KIB, status penggunaan). Nilai/kondisi wajib lewat transaksi.
  const terlarang = ['nilai', 'nilaiAwal', 'kondisi', 'status', 'intrakomptabel', 'bersejarah', 'kodeBarang', 'nup', 'trxTerakhir']
  for (const k of terlarang) if (k in patch) throw new Error(`Field ${k} hanya dapat diubah melalui transaksi`)
  await updateDoc(doc(db, 'satker', satkerId, 'aset', asetId), { ...patch, updatedAt: serverTimestamp() })
}

// ---------------------------------------------------------------- akun & kelas
/** role: 'kpb', atau 'pengelola' hanya untuk dosen awal yang emailnya terverifikasi (ditegakkan rules). */
export async function buatProfil(uid, { nama, nim, email, role = 'kpb', emailTerverifikasi = false }) {
  await setDoc(doc(db, 'users', uid), { nama, nim: nim || '', email, role, ...(emailTerverifikasi ? { emailTerverifikasi: true } : {}), createdAt: serverTimestamp() })
}

/** Simpan hasil sinkronProfil() (src/lib/akses.js) untuk pengguna yang sedang masuk. */
export async function simpanSinkronProfil(uid, patch) {
  await updateDoc(doc(db, 'users', uid), patch)
}

// ---------------------------------------------------------------- panel Pengguna (dosen)
export async function ubahPeran(uid, role) {
  await updateDoc(doc(db, 'users', uid), { role, peranDiubah: serverTimestamp() })
}

/**
 * Pindahkan pengguna ke satker lain (satkerBaru = null → keluarkan dari satker dan kelas).
 * Satu batch: anggota satker lama dihapus (termasuk peran APIP), satker baru ditambah.
 */
export async function pindahkanAnggota(user, satkerBaru, { apip = false } = {}) {
  const b = writeBatch(db)
  if (user.satkerId && user.satkerId !== satkerBaru?.id) {
    b.update(doc(db, 'satker', user.satkerId), { anggota: arrayRemove(user.id), apipUids: arrayRemove(user.id) })
  }
  if (satkerBaru) {
    b.update(doc(db, 'satker', satkerBaru.id), { anggota: arrayUnion(user.id), apipUids: apip ? arrayUnion(user.id) : arrayRemove(user.id) })
    b.update(doc(db, 'users', user.id), { satkerId: satkerBaru.id, kelasId: satkerBaru.kelasId })
  } else {
    b.update(doc(db, 'users', user.id), { satkerId: deleteField(), kelasId: deleteField() })
  }
  await b.commit()
}

export async function buatKelas(data, uid) {
  return addDoc(col('kelas'), { ...data, dosenUid: uid, aktif: true, createdAt: serverTimestamp() })
}

export async function buatSatker({ kelasId, kode, nama }) {
  return addDoc(col('satker'), { kelasId, kode, nama, anggota: [], apipUids: [], createdAt: serverTimestamp() })
}

export async function cariUserByEmail(email) {
  const s = await getDocs(query(col('users'), where('email', '==', email.trim().toLowerCase())))
  return s.docs.map((d) => ({ id: d.id, ...d.data() }))[0] || null
}

export async function tambahAnggota(satker, user, { apip = false } = {}) {
  const b = writeBatch(db)
  b.update(doc(db, 'satker', satker.id), {
    anggota: arrayUnion(user.id),
    ...(apip ? { apipUids: arrayUnion(user.id) } : {}),
  })
  b.update(doc(db, 'users', user.id), { satkerId: satker.id, kelasId: satker.kelasId })
  await b.commit()
}

export async function simpanReferensi(data) {
  await setDoc(doc(db, 'referensi', 'config'), { ...data, updatedAt: serverTimestamp() }, { merge: true })
}

// ---------------------------------------------------------------- RKBMN
export const rkbmnId = (tahun, jenis) => `${tahun}-${jenis}`

export async function simpanRKBMN(satkerId, id, data) {
  await setDoc(doc(db, 'satker', satkerId, 'rkbmn', id), { ...data, updatedAt: serverTimestamp() }, { merge: true })
}

/** KPB menyimpan/mengajukan Usulan Perubahan Hasil Penelaahan (field perubahan diganti utuh). */
export async function simpanPerubahanRKBMN(satkerId, id, perubahan) {
  await updateDoc(doc(db, 'satker', satkerId, 'rkbmn', id), { perubahan, updatedAt: serverTimestamp() })
}

/** Pengelola Barang memutus usulan perubahan. Bila disetujui, baris diganti dan nomor revisi bertambah. */
export async function putusPerubahanRKBMN({ satkerId, dok, setuju, baris, catatan, oleh }) {
  const waktu = new Date().toISOString()
  const p = dok.perubahan || {}
  const telaah = { catatan: catatan || '', oleh, tanggal: waktu }
  const patch = setuju
    ? {
        baris,
        revisi: (dok.revisi || 0) + 1,
        riwayatRevisi: [...(dok.riwayatRevisi || []), { ke: (dok.revisi || 0) + 1, tanggal: waktu, alasan: p.alasan || '', barisSebelum: dok.baris || [] }],
        perubahan: { ...p, status: 'disetujui', telaah },
      }
    : { perubahan: { ...p, status: 'ditolak', telaah } }
  patch.riwayat = [...(dok.riwayat || []), { status: setuju ? 'perubahan_disetujui' : 'perubahan_ditolak', oleh, waktu, catatan: catatan || '' }]
  await updateDoc(doc(db, 'satker', satkerId, 'rkbmn', dok.id), { ...patch, updatedAt: serverTimestamp() })
}

/** Verifikasi berjenjang (APIP, Eselon I, Pengguna Barang): status + jejak verifikasi + riwayat (lihat perencanaan.js). */
export async function aksiRKBMN({ satkerId, dok, kode, catatan = '', nama = '' }) {
  const patch = terapkanAksiRKBMN(dok, kode, { catatan, nama })
  await updateDoc(doc(db, 'satker', satkerId, 'rkbmn', dok.id), { ...patch, updatedAt: serverTimestamp() })
}

/** Analis KPKNL menyimpan kertas kerja penelitian (daftar periksa + rekomendasi per baris). */
export async function simpanPenelitianRKBMN(satkerId, id, penelitian) {
  await updateDoc(doc(db, 'satker', satkerId, 'rkbmn', id), { penelitian, updatedAt: serverTimestamp() })
}

/** Satker menyimpan jumlah dasar SBSK & hasil generate SBSK eksisting untuk satu tahun. */
export async function simpanSbskEksisting(satkerId, tahun, data) {
  await setDoc(doc(db, 'satker', satkerId, 'sbskEksisting', String(tahun)), { ...data, updatedAt: serverTimestamp() }, { merge: true })
}

// ---------------------------------------------------------------- Usulan
export async function ajukanUsulan(satkerId, data, uid) {
  return addDoc(col('satker', satkerId, 'usulan'), { ...data, status: 'diajukan', diajukanOleh: uid, createdAt: serverTimestamp() })
}

/**
 * Konsekuensi persetujuan usulan pengelolaan pada aset: bukukan transaksi atau ubah status penggunaan,
 * dan catat PNBP sewa. Dipakai usulan lama dan tiket pengelolaan. sumber = {usulanId} | {tiketId}.
 */
export async function konsekuensiPersetujuan({ satkerId, usulan, nomorSK, uid, ref, sumber }) {
  const u = { ...usulan, nomorSK }
  const tanggal = new Date().toISOString().slice(0, 10)
  for (const asetId of usulan.asetIds || []) {
    const aksi = aksiPersetujuan(u)
    if (aksi.tipe === 'transaksi') {
      await catatTransaksi({
        satkerId, asetId, uid, ref,
        input: { jenis: aksi.jenis, tanggal, dokumen: { jenis: 'SK Penghapusan', nomor: nomorSK }, keterangan: `Persetujuan usulan ${usulan.jenis}` },
        sumber,
      })
    } else if (aksi.tipe === 'patch') {
      await updateDoc(doc(db, 'satker', satkerId, 'aset', asetId), { ...aksi.patch, updatedAt: serverTimestamp() })
    }
  }
  if (usulan.jenis === 'sewa' && usulan.nilaiSewa) {
    await addDoc(col('satker', satkerId, 'pnbp'), {
      sumber: 'Sewa BMN', nilai: Number(usulan.nilaiSewa), mitra: usulan.mitra || '', nomorSK, tanggal, createdAt: serverTimestamp(),
    })
  }
}

/** Dosen (Pengelola Barang) menyetujui usulan lama (sebelum tiket): terbitkan SK dan jalankan konsekuensinya. */
export async function setujuiUsulan({ satkerId, usulan, nomorSK, catatan, uid, ref }) {
  await konsekuensiPersetujuan({ satkerId, usulan, nomorSK, uid, ref, sumber: { usulanId: usulan.id } })
  await updateDoc(doc(db, 'satker', satkerId, 'usulan', usulan.id), {
    status: 'disetujui', nomorSK, catatanPengelola: catatan || '', diputusOleh: uid, diputusPada: serverTimestamp(),
  })
}

export async function tolakUsulan({ satkerId, usulanId, catatan, uid }) {
  await updateDoc(doc(db, 'satker', satkerId, 'usulan', usulanId), {
    status: 'ditolak', catatanPengelola: catatan || '', diputusOleh: uid, diputusPada: serverTimestamp(),
  })
}

// ---------------------------------------------------------------- Inventarisasi
export async function buatInventarisasi(satkerId, data) {
  return addDoc(col('satker', satkerId, 'inventarisasi'), { ...data, status: 'berjalan', createdAt: serverTimestamp() })
}

export async function simpanInventarisasi(satkerId, id, patch) {
  await updateDoc(doc(db, 'satker', satkerId, 'inventarisasi', id), { ...patch, updatedAt: serverTimestamp() })
}

// ---------------------------------------------------------------- Inventarisasi payung (R5c)
/** Dosen menyimpan rencana inventarisasi payung (draf). Nomor dibuat saat pertama disimpan. */
export async function simpanPayung(kelasId, id, data) {
  if (id) return void (await updateDoc(doc(db, 'kelas', kelasId, 'inventarisasiPayung', id), { ...data, updatedAt: serverTimestamp() }))
  const ada = await getDocs(query(col('kelas', kelasId, 'inventarisasiPayung'), where('tahun', '==', Number(data.tahun))))
  const r = await addDoc(col('kelas', kelasId, 'inventarisasiPayung'), { ...data, nomor: nomorPayung(data.tahun, ada.size + 1), status: 'draft', createdAt: serverTimestamp() })
  return r.id
}

/** Turunkan payung ke satker sasaran: satu sesi inventarisasi per satker + status payung berjalan, dalam satu batch. */
export async function turunkanPayung(kelasId, payung) {
  const isi = sesiTurunan(payung, payung.id)
  const b = writeBatch(db)
  const sesiIds = {}
  for (const s of payung.satkerIds) {
    const r = doc(col('satker', s, 'inventarisasi'))
    sesiIds[s] = r.id
    b.set(r, { ...isi, status: 'berjalan', createdAt: serverTimestamp() })
  }
  b.update(doc(db, 'kelas', kelasId, 'inventarisasiPayung', payung.id), { status: 'berjalan', sesiIds, diturunkanPada: new Date().toISOString(), updatedAt: serverTimestamp() })
  await b.commit()
}

/** Tutup payung dengan Laporan Hasil Inventarisasi tingkat Pengguna Barang (rekap dibekukan). */
export async function tutupPayung(kelasId, payung, laporan, rekap) {
  const kurang = syaratTutup(payung, rekap, laporan)
  if (kurang.length) throw new PayungError(kurang.join('; '))
  await updateDoc(doc(db, 'kelas', kelasId, 'inventarisasiPayung', payung.id), {
    status: 'selesai', laporan: { ...laporan, rekap: { total: rekap.total, selesai: rekap.selesai, tepatWaktu: rekap.tepatWaktu, persenDitemukan: rekap.persenDitemukan } }, updatedAt: serverTimestamp(),
  })
}

// ---------------------------------------------------------------- Konsolidasi wasdal berjenjang (R5c)
export async function kirimKonsolidasiWasdal({ kelasId, periodeId, tingkat, uid, nama, satkerIds, rekap, catatan = '' }) {
  await setDoc(doc(db, 'kelas', kelasId, 'konsolidasiWasdal', idKonsolidasi(periodeId, tingkat, uid)), {
    periodeId, tingkat, uid, nama, satkerIds, rekap, catatan, status: 'dikirim', dikirimPada: serverTimestamp(),
  })
}

// ---------------------------------------------------------------- Data contoh
/** Mengisi satker dengan saldo awal contoh agar mahasiswa langsung punya data latihan. */
export async function isiDataContoh(satkerId, uid, ref) {
  const tahun = new Date().getFullYear() - 1
  const tgl = `${tahun}-12-31`
  const dokumen = { jenis: 'Dokumen Lainnya', nomor: `LBKP-${tahun}` }
  const contoh = [
    { kodeBarang: '2.01.01.01.001', nilai: 1_850_000_000, tglPerolehan: '2012-03-15', lokasiRuang: 'Kampus Utama', kib: { luas: 12000, alamat: 'Jl. Raya Sejangkung, Sambas', sertifikat: 'SHP 00012' } },
    { kodeBarang: '4.01.01.01.001', nilai: 6_200_000_000, tglPerolehan: '2014-08-20', lokasiRuang: 'Gedung A', kib: { luasBangunan: 1800, jumlahLantai: 3, alamat: 'Kampus Utama', imb: 'IMB/045/2013' } },
    { kodeBarang: '4.01.01.07.001', nilai: 4_750_000_000, tglPerolehan: '2018-11-05', lokasiRuang: 'Gedung B', kib: { luasBangunan: 1500, jumlahLantai: 2, alamat: 'Kampus Utama' } },
    { kodeBarang: '3.02.01.01.003', nilai: 385_000_000, tglPerolehan: '2019-04-10', lokasiRuang: 'Garasi', merk: 'Toyota Hiace', kib: { nopol: 'KB 1234 XA', noRangka: 'RNG-778812', noMesin: 'MSN-551200', bpkb: 'BPKB-99123' } },
    { kodeBarang: '3.02.01.04.001', nilai: 24_500_000, tglPerolehan: '2021-02-01', lokasiRuang: 'Garasi', merk: 'Honda Supra X', kib: { nopol: 'KB 3456 XB', noRangka: 'RNG-001233', noMesin: 'MSN-009871', bpkb: 'BPKB-11873' } },
    { kodeBarang: '3.10.01.02.002', nilai: 14_500_000, tglPerolehan: '2023-02-14', lokasiRuang: 'R. Prodi ASP', merk: 'Lenovo ThinkPad' },
    { kodeBarang: '3.10.01.02.002', nilai: 14_500_000, tglPerolehan: '2023-02-14', lokasiRuang: 'R. Prodi ASP', merk: 'Lenovo ThinkPad', kondisi: 'RR' },
    { kodeBarang: '3.10.02.03.003', nilai: 3_200_000, tglPerolehan: '2022-07-01', lokasiRuang: 'R. Prodi ASP', merk: 'Epson L3210' },
    { kodeBarang: '3.05.02.06.002', nilai: 6_800_000, tglPerolehan: '2020-09-12', lokasiRuang: 'R. Kelas 2.5', merk: 'Daikin 1.5 PK', kondisi: 'RB' },
    { kodeBarang: '3.05.01.05.010', nilai: 850_000, tglPerolehan: '2021-01-20', lokasiRuang: 'R. Prodi ASP', merk: 'Meja kayu' },
    { kodeBarang: '3.11.01.01.001', nilai: 165_000_000, tglPerolehan: '2017-06-30', lokasiRuang: 'Rumah Genset', merk: 'Perkins 100 kVA' },
    { kodeBarang: '8.01.01.01.001', nilai: 48_000_000, tglPerolehan: '2024-01-10', lokasiRuang: 'Server', merk: 'Sistem Informasi Akademik' },
  ]
  const nupMap = {}
  for (const c of contoh) {
    nupMap[c.kodeBarang] = (nupMap[c.kodeBarang] || 0) + 1
    await catatTransaksi({
      satkerId, asetId: null, uid, ref,
      input: { jenis: 'saldo_awal', tanggal: tgl, nup: nupMap[c.kodeBarang], dokumen, keterangan: 'Data contoh', ...c },
    })
  }
}

// ---------------------------------------------------------------- Skenario kasus & penilaian
// skenario/{id} dibaca mahasiswa kelasnya setelah terbit; kunci jawaban di skenario/{id}/kunci/jawaban (dosen saja).
export async function simpanSkenario(id, data, kunci, uid) {
  const ref = id ? doc(db, 'skenario', id) : doc(col('skenario'))
  const b = writeBatch(db)
  b.set(ref, { ...data, ...(id ? {} : { dosenUid: uid, createdAt: serverTimestamp() }), updatedAt: serverTimestamp() }, { merge: true })
  b.set(doc(db, 'skenario', ref.id, 'kunci', 'jawaban'), { langkah: kunci, updatedAt: serverTimestamp() })
  await b.commit()
  return ref.id
}

/** Simpan nilai beberapa satker sekaligus. nilai: {satkerId: {...}} */
export async function simpanNilai(skenarioId, nilai, uid) {
  const b = writeBatch(db)
  for (const [satkerId, v] of Object.entries(nilai)) {
    b.set(doc(db, 'skenario', skenarioId, 'nilai', satkerId), { ...v, dinilaiOleh: uid, updatedAt: serverTimestamp() }, { merge: true })
  }
  await b.commit()
}

// ---------------------------------------------------------------- Persediaan
// Barang menyimpan saldo FIFO berjalan; setiap mutasi dibukukan atomik bersama perubahan saldo barang
// (barang.mutasiTerakhir = id mutasi; ditegakkan firestore.rules). Mutasi tidak dapat diubah/dihapus.
export async function buatBarangPersediaan(satkerId, { kode, nama, satuan }) {
  return addDoc(col('satker', satkerId, 'persediaan'), { kode, nama, satuan, saldoQty: 0, lapisan: [], tglTerakhir: null, createdAt: serverTimestamp() })
}

export async function catatMutasiPersediaan({ satkerId, barangId, input, uid, sumber = null }) {
  return runTransaction(db, async (tx) => {
    const bRef = doc(db, 'satker', satkerId, 'persediaan', barangId)
    const snap = await tx.get(bRef)
    if (!snap.exists()) throw new PersediaanError('Barang persediaan tidak ditemukan')
    const h = terapkanMutasi(snap.data(), input)
    const mRef = doc(col('satker', satkerId, 'mutasiPersediaan'))
    tx.update(bRef, { saldoQty: h.barang.saldoQty, lapisan: h.barang.lapisan, tglTerakhir: h.barang.tglTerakhir, mutasiTerakhir: mRef.id, updatedAt: serverTimestamp() })
    tx.set(mRef, { ...h.mutasi, barangId, dibuatOleh: uid, sumber, createdAt: serverTimestamp() })
    return mRef.id
  })
}

/**
 * Catat pelaksanaan opname fisik persediaan (juga bila tanpa selisih) sebagai bukti opname semesteran.
 * hasil = {barangId: {buku, fisik}}; tidak dapat diubah/dihapus (rules).
 */
export async function catatOpnamePersediaan({ satkerId, uid, tanggal, nomorBA, hasil }) {
  const jumlahSelisih = Object.values(hasil).filter((h) => h.fisik !== h.buku).length
  const r = await addDoc(col('satker', satkerId, 'opnamePersediaan'), { tanggal, nomorBA, hasil, jumlahBarang: Object.keys(hasil).length, jumlahSelisih, dibuatOleh: uid, createdAt: serverTimestamp() })
  return r.id
}

/** Barang persediaan contoh dengan saldo awal, agar latihan opname dan pemakaian langsung dapat dikerjakan. */
export async function isiPersediaanContoh(satkerId, uid) {
  const tahun = new Date().getFullYear() - 1
  const dokumen = { jenis: 'Dokumen Lainnya', nomor: `LBKP-PSD-${tahun}` }
  const contoh = [
    ['1.01.03.01.002', 'Kertas HVS A4 70 gram', 'rim', 40, 52_000],
    ['1.01.03.01.001', 'Pulpen gel hitam', 'buah', 120, 4_500],
    ['1.01.03.01.005', 'Tinta printer hitam', 'botol', 12, 95_000],
    ['1.01.03.01.008', 'Cairan pembersih lantai', 'liter', 20, 18_000],
  ]
  for (const [kode, nama, satuan, qty, harga] of contoh) {
    const r = await buatBarangPersediaan(satkerId, { kode, nama, satuan })
    await catatMutasiPersediaan({ satkerId, barangId: r.id, uid, input: { jenis: 'saldo_awal', tanggal: `${tahun}-12-31`, qty, hargaSatuan: harga, dokumen, keterangan: 'Data contoh' } })
  }
}

// ---------------------------------------------------------------- Rekonsiliasi SIMAK vs SAKTI
// satker/{s}/sakti: realisasi belanja (diisi dosen sebagai unit akuntansi); satker/{s}/rekonsiliasi/{periode}: penjelasan & BAR.
export async function tambahSakti(satkerId, entri) {
  return addDoc(col('satker', satkerId, 'sakti'), { ...entri, nilai: Number(entri.nilai) || 0, createdAt: serverTimestamp() })
}
export async function tambahSaktiBanyak(satkerId, list) {
  const b = writeBatch(db)
  for (const e of list) b.set(doc(col('satker', satkerId, 'sakti')), { ...e, nilai: Number(e.nilai) || 0, createdAt: serverTimestamp() })
  await b.commit()
}
export async function hapusSakti(satkerId, id) {
  await deleteDoc(doc(db, 'satker', satkerId, 'sakti', id))
}
export async function simpanRekonsiliasi(satkerId, periode, data) {
  await setDoc(doc(db, 'satker', satkerId, 'rekonsiliasi', periode), { ...data, periode, updatedAt: serverTimestamp() }, { merge: true })
}

// ---------------------------------------------------------------- Lampiran (lihat src/lib/lampiran.js)
export async function unggahLampiran({ satkerId, induk, nama, tipe, ukuran, base64, uid, jenisDokumen = null }) {
  const bagian = potong(base64)
  const ref = doc(col('satker', satkerId, 'lampiran'))
  const b = writeBatch(db)
  b.set(ref, { induk, nama, tipe, ukuran, jumlahPotong: bagian.length, dibuatOleh: uid, ...(jenisDokumen ? { jenisDokumen } : {}), createdAt: serverTimestamp() })
  bagian.forEach((data, i) => b.set(doc(db, 'satker', satkerId, 'lampiran', ref.id, 'potong', String(i)), { data }))
  await b.commit()
  return ref.id
}

export async function ambilLampiran(satkerId, l) {
  const s = await getDocs(collection(db, 'satker', satkerId, 'lampiran', l.id, 'potong'))
  return s.docs.sort((a, b) => Number(a.id) - Number(b.id)).map((d) => d.data().data).join('')
}

export async function hapusLampiran(satkerId, l) {
  const b = writeBatch(db)
  for (let i = 0; i < l.jumlahPotong; i++) b.delete(doc(db, 'satker', satkerId, 'lampiran', l.id, 'potong', String(i)))
  b.delete(doc(db, 'satker', satkerId, 'lampiran', l.id))
  await b.commit()
}

// ---------------------------------------------------------------- Kodefikasi barang (impor CSV)
// referensi/kodefikasi = metadata; referensi/kodefikasi_{i} = {daftar:[...]} per ≤2.500 kode.
export async function simpanKodefikasi(list, { sumber, oleh, lamaBagian = 0 }) {
  const bagian = bagiKodefikasi(list)
  const b = writeBatch(db)
  bagian.forEach((daftar, i) => b.set(doc(db, 'referensi', `kodefikasi_${i}`), { daftar }))
  for (let i = bagian.length; i < lamaBagian; i++) b.delete(doc(db, 'referensi', `kodefikasi_${i}`))
  b.set(doc(db, 'referensi', 'kodefikasi'), { jumlah: list.length, jumlahBagian: bagian.length, sumber, oleh, tanggal: new Date().toISOString(), updatedAt: serverTimestamp() })
  await b.commit()
}

export async function hapusKodefikasi(lamaBagian = 0) {
  const b = writeBatch(db)
  for (let i = 0; i < lamaBagian; i++) b.delete(doc(db, 'referensi', `kodefikasi_${i}`))
  b.delete(doc(db, 'referensi', 'kodefikasi'))
  await b.commit()
}

export async function muatKodefikasi(meta) {
  const docs = await Promise.all(Array.from({ length: meta?.jumlahBagian || 0 }, (_, i) => getDoc(doc(db, 'referensi', `kodefikasi_${i}`))))
  return docs.flatMap((d) => (d.exists() ? d.data().daftar || [] : []))
}

// ---------------------------------------------------------------- Tiket (lihat src/lib/tiket.js)
// satker/{s}/tiket/{id} + log/{id}: setiap perubahan status membuat satu log baru dalam batch yang sama (rules).
const refTiket = (satkerId, id) => doc(db, 'satker', satkerId, 'tiket', id)

/**
 * Buat tiket berstatus 1.1 (Draf Satker): nomor urut per modul per tahun, kunci aset, log pertama — satu transaksi.
 * satker = {id, kode}; aktor = {uid, nama}. Gagal bila ada aset yang sedang dipakai tiket lain.
 */
export async function buatTiket({ satker, modul, jenis, judul, asetIds = [], data = {}, aktor, tahun = new Date().getFullYear() }) {
  return runTransaction(db, async (tx) => {
    const nomorRef = doc(db, 'satker', satker.id, 'penomoran', `${modul}-${tahun}`)
    const kunciRefs = asetIds.map((a) => doc(db, 'satker', satker.id, 'asetKunci', a))
    const [nomorSnap, ...kunciSnaps] = await Promise.all([tx.get(nomorRef), ...kunciRefs.map((r) => tx.get(r))])
    const dipakai = kunciSnaps.filter((k) => k.exists())
    if (dipakai.length) throw new TiketError(`${dipakai.length} aset sedang dipakai tiket lain (${dipakai.map((k) => k.data().nomor).join(', ')})`)
    const n = (nomorSnap.exists() ? nomorSnap.data().n : 0) + 1
    const tRef = doc(col('satker', satker.id, 'tiket'))
    const lRef = doc(col('satker', satker.id, 'tiket', tRef.id, 'log'))
    const nomor = nomorTiket(modul, satker.kode, tahun, n)
    tx.set(nomorRef, { n })
    tx.set(tRef, {
      modul, jenis, judul, nomor, asetIds, data, status: '1.1', posisi: 'operator', dibuatOleh: aktor.uid, dibuatNama: aktor.nama || '',
      logTerakhir: lRef.id, createdAt: serverTimestamp(), statusSejak: serverTimestamp(), updatedAt: serverTimestamp(),
    })
    tx.set(lRef, { ...logDibuat(aktor), waktu: serverTimestamp() })
    kunciRefs.forEach((r) => tx.set(r, { tiketId: tRef.id, nomor }))
    return { id: tRef.id, nomor }
  })
}

/** Ubah isi draf (status 1.1) oleh operator. */
export async function ubahDrafTiket(satkerId, id, { judul, data }) {
  await updateDoc(refTiket(satkerId, id), { judul, data, updatedAt: serverTimestamp() })
}

/** Dokumen yang diunggah pada tiket (lampiran berinduk tiket). */
export async function lampiranTiket(satkerId, tiketId) {
  const q = query(col('satker', satkerId, 'lampiran'), where('induk.id', '==', tiketId))
  return (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.induk?.tipe === 'tiket')
}

/**
 * Jalankan aksi tiket (lihat AKSI_TIKET). aktor = {uid, nama, peran[]}; opsi = {catatan, analisUid, analisNama};
 * keputusan = data keputusan koordinator (mis. nomor SK); tambahan(batch) = penulisan lain dalam batch yang sama.
 * Syarat dokumen/tindak lanjut (src/lib/pengelolaan.js) diperiksa lebih dulu. Aset dilepas dari kunci saat tiket berakhir.
 */
export async function jalankanAksiTiket({ satkerId, tiket, kodeAksi, aktor, opsi = {}, keputusan = null, patchTambahan = null, tambahan = null }) {
  const h = terapkanAksi(tiket, kodeAksi, aktor, opsi)
  if (tiket.modul === 'pengelolaan') {
    const perluDok = ['kirim', 'ajukan', 'selesai_analisis', 'ambil_alih'].includes(kodeAksi)
    const kurang = syaratAksi(tiket, kodeAksi, perluDok ? await lampiranTiket(satkerId, tiket.id) : [])
    if (kurang.length) throw new TiketError(kurang.join('; '))
  }
  const lRef = doc(col('satker', satkerId, 'tiket', tiket.id, 'log'))
  const b = writeBatch(db)
  b.update(refTiket(satkerId, tiket.id), {
    ...h.patch, ...(keputusan ? { keputusan } : {}), ...(patchTambahan || {}), logTerakhir: lRef.id, statusSejak: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  b.set(lRef, { ...h.log, waktu: serverTimestamp() })
  if (STATUS_TIKET[h.patch.status].akhir) for (const a of tiket.asetIds || []) b.delete(doc(db, 'satker', satkerId, 'asetKunci', a))
  if (tambahan) tambahan(b)
  await b.commit()
  return h
}

// ---------------------------------------------------------------- Pengelolaan tiga tahap (R4b, lihat src/lib/pengelolaan.js)
const hariIniISO = () => new Date().toISOString().slice(0, 10)

/** Patch aset saat penetapan (penggunaan/pemanfaatan): status penggunaan + data SK & jangka waktu. null bila jenis lain. */
function patchPenetapan(jenis, data, sk) {
  const aksi = aksiPersetujuan({ ...data, jenis, nomorSK: sk.nomor })
  if (aksi.tipe !== 'patch') return null
  const p = { ...aksi.patch }
  if (p.pemanfaatan) p.pemanfaatan = { ...p.pemanfaatan, tanggalSK: sk.tanggal, ...(sk.jangkaWaktu ? { mulai: sk.jangkaWaktu.mulai, selesai: sk.jangkaWaktu.selesai } : {}) }
  if (p.psp) p.psp = { ...p.psp, tanggal: sk.tanggal }
  if (jenis === 'penggunaan_sementara' && sk.jangkaWaktu) p.penggunaanSementara = { nomorSK: sk.nomor, ...sk.jangkaWaktu }
  return p
}

/**
 * Koordinator menyetujui tiket pengelolaan (2.3 → 3.1): SK terbit (satker/{s}/sk), status penggunaan aset
 * diperbarui untuk jenis penggunaan/pemanfaatan; transaksi pengurangan & PNBP menunggu tindak lanjut satker.
 * sk = {nomor, tanggal}; jangka waktu (jenis berjangka) dihitung sejak tanggal SK.
 */
export async function setujuiTiketPengelolaan({ satkerId, tiket, aktor, sk, catatan, ref = REFERENSI_DEFAULT }) {
  terapkanAksi(tiket, 'setujui', aktor, { catatan })
  validasiSK(sk)
  const d = tiket.data || {}
  const pemutus = d.pemutus?.label ? d.pemutus : pemutusUsulan(tiket.jenis, d.nilaiPerolehan ?? d.nilaiBuku ?? 0, ref.kewenangan)
  const jw = JENIS_BERJANGKA.includes(tiket.jenis) ? jangkaWaktu(sk.tanggal, d.durasiBulan) : null
  const skRef = doc(col('satker', satkerId, 'sk'))
  const isiSK = { nomor: sk.nomor.trim(), tanggal: sk.tanggal, jangkaWaktu: jw }
  const patchAset = patchPenetapan(tiket.jenis, d, isiSK)
  const otomatis = langkahTindakLanjut(tiket.jenis).some((l) => l.tipe === 'otomatis')
  return jalankanAksiTiket({
    satkerId, tiket, kodeAksi: 'setujui', aktor, opsi: { catatan },
    keputusan: { nomorSK: isiSK.nomor, tanggal: sk.tanggal, pemutus: pemutus.label, skId: skRef.id, ...(jw ? { jangkaWaktu: jw } : {}) },
    patchTambahan: { tindakLanjut: otomatis ? { catat: { selesai: true, otomatis: true, tanggal: sk.tanggal } } : {} },
    tambahan: (b) => {
      b.set(skRef, {
        ...isiSK, jenis: tiket.jenis, namaJenis: JENIS_USULAN[tiket.jenis]?.nama || tiket.jenis, asetIds: tiket.asetIds || [],
        ringkasAset: d.ringkasAset || [], mitra: d.mitra || '', pemutus: pemutus.label, tiketId: tiket.id, nomorTiket: tiket.nomor,
        ditetapkanOleh: aktor.uid, ditetapkanNama: aktor.nama || '', lama: false, ralat: [], createdAt: serverTimestamp(),
      })
      if (patchAset) for (const a of tiket.asetIds || []) b.update(doc(db, 'satker', satkerId, 'aset', a), { ...patchAset, updatedAt: serverTimestamp() })
    },
  })
}

/** Ralat persetujuan oleh koordinator: nomor/tanggal SK diganti, riwayat ralat tersimpan di SK, tercatat di log (3.1 → 3.1). */
export async function ralatSK({ satkerId, tiket, aktor, baru, catatan }) {
  validasiRalat(tiket, baru, hariIniISO())
  const k = tiket.keputusan || {}
  const d = tiket.data || {}
  const jw = JENIS_BERJANGKA.includes(tiket.jenis) ? jangkaWaktu(baru.tanggal, d.durasiBulan) : null
  const isiSK = { nomor: baru.nomor.trim(), tanggal: baru.tanggal, jangkaWaktu: jw }
  const patchAset = patchPenetapan(tiket.jenis, d, isiSK)
  return jalankanAksiTiket({
    satkerId, tiket, kodeAksi: 'ralat', aktor, opsi: { catatan },
    keputusan: { ...k, nomorSK: isiSK.nomor, tanggal: baru.tanggal, ...(jw ? { jangkaWaktu: jw } : {}) },
    tambahan: (b) => {
      if (k.skId) b.update(doc(db, 'satker', satkerId, 'sk', k.skId), {
        ...isiSK, ralat: arrayUnion({ nomorLama: k.nomorSK, tanggalLama: k.tanggal, alasan: catatan, oleh: aktor.nama || aktor.uid, waktu: new Date().toISOString() }),
      })
      if (patchAset) for (const a of tiket.asetIds || []) b.update(doc(db, 'satker', satkerId, 'aset', a), { ...patchAset, updatedAt: serverTimestamp() })
    },
  })
}

/**
 * Satker mengerjakan satu langkah tindak lanjut (berurutan). isi tergantung tipe langkah:
 * dokumen {nomor, tanggal} (dokumen PDF berjenis sama wajib sudah diunggah) · lelang {nilaiLimit, nomorRisalah, hargaLaku, tanggal}
 * billing {periodisitas, nilai?} · setoran {ntpn, tanggal} (mencatat Buku PNBP) · bukukan {tanggal} (transaksi pengurangan per aset).
 */
export async function kerjakanTindakLanjut({ satkerId, tiket, kode, isi = {}, aktor, ref = REFERENSI_DEFAULT }) {
  if (tiket.status !== '3.1') throw new PengelolaanError('Tindak lanjut hanya dapat dikerjakan saat tiket pada status 3.1')
  const tl = tiket.tindakLanjut || {}
  const langkah = cekLangkahAktif(tiket.jenis, tl, kode)
  const tRef = refTiket(satkerId, tiket.id)
  const jejak = { oleh: aktor.uid, nama: aktor.nama || '', waktu: new Date().toISOString() }
  const tanggal = isi.tanggal || hariIniISO()
  if (tanggal > hariIniISO()) throw new PengelolaanError('Tanggal tidak boleh melewati hari ini')
  const simpan = (data) => updateDoc(tRef, { [`tindakLanjut.${kode}`]: { ...data, selesai: true, ...jejak }, updatedAt: serverTimestamp() })

  if (langkah.tipe === 'dokumen') {
    if (!String(isi.nomor || '').trim()) throw new PengelolaanError(`Nomor ${langkah.dok} wajib diisi`)
    const ada = (await lampiranTiket(satkerId, tiket.id)).some((l) => l.jenisDokumen === langkah.dok)
    if (!ada) throw new PengelolaanError(`Unggah dulu PDF "${langkah.dok}"`)
    return simpan({ nomor: isi.nomor.trim(), tanggal })
  }
  if (langkah.tipe === 'lelang') {
    validasiLelang(isi)
    return simpan({ nilaiLimit: Number(isi.nilaiLimit), hargaLaku: Number(isi.hargaLaku), nomorRisalah: isi.nomorRisalah.trim(), tanggal })
  }
  if (langkah.tipe === 'billing') {
    const total = Number(isi.nilai) || nilaiTagihan(tiket)
    if (!(total > 0)) throw new PengelolaanError('Nilai PNBP yang ditagih wajib diisi')
    const periodisitas = tiket.jenis === 'penjualan' ? 'sekaligus' : isi.periodisitas || 'sekaligus'
    const jadwal = jadwalPembayaran(total, tiket.data?.durasiBulan, periodisitas, tanggal)
    return simpan({ kode: kodeBilling(tiket.nomor), total, periodisitas, jadwal, nilai: jadwal[0].nilai, tanggal })
  }
  if (langkah.tipe === 'setoran') {
    const ntpn = validasiNTPN(isi.ntpn)
    const bill = tl.billing
    const pRef = doc(col('satker', satkerId, 'pnbp'))
    const b = writeBatch(db)
    b.set(pRef, {
      sumber: `${JENIS_USULAN[tiket.jenis]?.nama || tiket.jenis} BMN`, nilai: bill.nilai, mitra: tiket.data?.mitra || '',
      nomorSK: tiket.keputusan?.nomorSK || '', kodeBilling: bill.kode, ntpn, tiketId: tiket.id, tanggal, createdAt: serverTimestamp(),
    })
    b.update(tRef, { 'tindakLanjut.setoran': { ntpn, nilai: bill.nilai, kodeBilling: bill.kode, pnbpId: pRef.id, tanggal, selesai: true, ...jejak }, updatedAt: serverTimestamp() })
    return b.commit()
  }
  if (langkah.tipe === 'bukukan') {
    const jenisTrx = aksiPersetujuan({ jenis: tiket.jenis }).jenis
    const sebelum = langkahTindakLanjut(tiket.jenis).find((l) => l.tipe === 'dokumen')
    const dokumen = sebelum
      ? { jenis: tiket.jenis === 'hibah' ? 'Naskah Hibah' : 'BAST', nomor: tl[sebelum.kode]?.nomor || '' }
      : tiket.jenis === 'penjualan'
        ? { jenis: 'Dokumen Lainnya', nomor: tl.lelang?.nomorRisalah || '' }
        : { jenis: 'SK Penghapusan', nomor: tiket.keputusan?.nomorSK || '' }
    const sudah = new Set(tl.bukukan?.asetSelesai || [])
    for (const asetId of tiket.asetIds || []) {
      if (sudah.has(asetId)) continue
      await catatTransaksi({
        satkerId, asetId, uid: aktor.uid, ref,
        input: { jenis: jenisTrx, tanggal, dokumen, keterangan: `Tindak lanjut ${tiket.nomor} (SK ${tiket.keputusan?.nomorSK || '-'})` },
        sumber: { tiketId: tiket.id },
      })
      await updateDoc(tRef, { 'tindakLanjut.bukukan.asetSelesai': arrayUnion(asetId), updatedAt: serverTimestamp() })
    }
    return updateDoc(tRef, { 'tindakLanjut.bukukan.selesai': true, 'tindakLanjut.bukukan.tanggal': tanggal, 'tindakLanjut.bukukan.oleh': aktor.uid, 'tindakLanjut.bukukan.nama': aktor.nama || '', updatedAt: serverTimestamp() })
  }
  throw new PengelolaanError('Langkah ini dikerjakan otomatis oleh sistem')
}

/**
 * Perekaman SK lama (terbit di luar aplikasi) oleh satker, agar jangka waktunya tetap dipantau.
 * Untuk jenis penggunaan/pemanfaatan, status penggunaan aset ikut diperbarui; jenis pemindahtanganan/penghapusan
 * tetap dibukukan manual lewat menu Transaksi.
 */
export async function rekamSKLama({ satkerId, data, aktor }) {
  validasiSK(data)
  if (!data.asetIds?.length) throw new PengelolaanError('Pilih minimal satu aset')
  const jw = JENIS_BERJANGKA.includes(data.jenis) ? jangkaWaktu(data.mulai || data.tanggal, data.durasiBulan) : null
  const isiSK = { nomor: data.nomor.trim(), tanggal: data.tanggal, jangkaWaktu: jw }
  const patchAset = patchPenetapan(data.jenis, data, isiSK)
  const b = writeBatch(db)
  const r = doc(col('satker', satkerId, 'sk'))
  b.set(r, {
    ...isiSK, jenis: data.jenis, namaJenis: JENIS_USULAN[data.jenis]?.nama || data.jenis, asetIds: data.asetIds, ringkasAset: data.ringkasAset || [],
    mitra: data.mitra || '', pemutus: data.pemutus || '', lama: true, ralat: [], dibuatOleh: aktor.uid, dibuatNama: aktor.nama || '', createdAt: serverTimestamp(),
  })
  if (patchAset) for (const a of data.asetIds) b.update(doc(db, 'satker', satkerId, 'aset', a), { ...patchAset, updatedAt: serverTimestamp() })
  await b.commit()
  return r.id
}
/** Baca beberapa aset (untuk lampiran SK). */
export async function ambilAset(satkerId, ids = []) {
  const snaps = await Promise.all(ids.map((a) => getDoc(doc(db, 'satker', satkerId, 'aset', a))))
  return snaps.filter((x) => x.exists()).map((x) => ({ id: x.id, ...x.data() }))
}

/** Dosen menunjuk KPB/Supervisor satker (kosong = semua anggota boleh bertindak sebagai KPB). */
export async function aturKpb(satkerId, kpbUids) {
  await updateDoc(doc(db, 'satker', satkerId), { kpbUids })
}

/**
 * Dosen menugaskan mahasiswa untuk satker lain: Analis KPKNL (satkerTugas), verifikator RKBMN Eselon I (eselon1)
 * dan Pengguna Barang (penggunaBarang). Semua kosong = penugasan dicabut.
 */
export async function simpanPenugasan(kelasId, uid, { nama, satkerTugas = [], eselon1 = [], penggunaBarang = [] }) {
  const r = doc(db, 'kelas', kelasId, 'penugasan', uid)
  if (!satkerTugas.length && !eselon1.length && !penggunaBarang.length) await deleteDoc(r)
  else await setDoc(r, { nama: nama || '', peran: satkerTugas.length ? ['analis_kpknl'] : [], satkerTugas, eselon1, penggunaBarang, updatedAt: serverTimestamp() })
}

// ---------------------------------------------------------------- Laporan Wasdal periodik (R4c)
/** Dosen membuka/mengubah periode laporan wasdal untuk satu kelas. */
export async function simpanPeriodeWasdal(kelasId, id, { nama, jenis, tahun, tglGenerate, batasKirim }) {
  const { generateMs, batasMs } = waktuPeriode(tglGenerate, batasKirim)
  if (!(batasMs > generateMs)) throw new WasdalError('Batas kirim harus setelah tanggal generate')
  const r = id ? doc(db, 'kelas', kelasId, 'periodeWasdal', id) : doc(col('kelas', kelasId, 'periodeWasdal'))
  await setDoc(r, {
    nama, jenis, tahun: Number(tahun), tglGenerate, batasKirim,
    generateAt: Timestamp.fromMillis(generateMs), batasAt: Timestamp.fromMillis(batasMs), updatedAt: serverTimestamp(),
  }, { merge: true })
  return r.id
}

const laporanRef = (satkerId, periodeId) => doc(db, 'satker', satkerId, 'laporanWasdal', periodeId)
const riwayatWasdal = (aktor, aksi, catatan = '') => ({ aksi, uid: aktor.uid, nama: aktor.nama || '', catatan, waktu: new Date().toISOString() })

export async function buatLaporanWasdal({ satkerId, periode, kelasId, aktor }) {
  await setDoc(laporanRef(satkerId, periode.id), {
    periodeId: periode.id, kelasId, status: 'draft', manual: {}, isian: {},
    riwayat: [riwayatWasdal(aktor, 'buat')], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
}

/** Menambah aset manual (hanya sebelum tanggal generate). */
export async function tambahManualWasdal({ satkerId, periode, asetId, jenis, keterangan }) {
  cekTambahManual(periode)
  if (!asetId || !jenis) throw new WasdalError('Pilih aset dan jenis ketidaksesuaian')
  await updateDoc(laporanRef(satkerId, periode.id), { [`manual.${asetId}`]: { jenis: [jenis], keterangan: keterangan || '' }, updatedAt: serverTimestamp() })
}
export async function hapusManualWasdal({ satkerId, periode, asetId }) {
  cekTambahManual(periode)
  await updateDoc(laporanRef(satkerId, periode.id), { [`manual.${asetId}`]: deleteField(), updatedAt: serverTimestamp() })
}

/** Generate baris otomatis dari temuan Pemantauan oleh Sistem (sekali, setelah tanggal generate). */
export async function generateLaporanWasdal({ satkerId, periode, laporan, temuan, aktor }) {
  if (tahapPeriode(periode) === 'sebelum_generate') throw new WasdalError('Belum memasuki tanggal generate')
  if (laporan.otomatis) throw new WasdalError('Laporan sudah digenerate')
  await updateDoc(laporanRef(satkerId, periode.id), {
    otomatis: barisOtomatis(temuan), digenerate: serverTimestamp(),
    riwayat: arrayUnion(riwayatWasdal(aktor, 'generate')), updatedAt: serverTimestamp(),
  })
}

export async function simpanIsianWasdal({ satkerId, periodeId, asetId, isian }) {
  await updateDoc(laporanRef(satkerId, periodeId), { [`isian.${asetId}`]: isian, updatedAt: serverTimestamp() })
}

/** Kirim laporan ke Pengguna Barang; waktu kirim = waktu server. Sekaligus membentuk penertiban. */
export async function kirimLaporanWasdal({ satker, periode, laporan, aktor }) {
  const kurang = syaratKirim(laporan)
  if (kurang.length) throw new WasdalError(kurang.join('; '))
  const ada = (await getDocs(col('satker', satker.id, 'penertiban'))).docs.map((d) => d.data())
  const baru = penertibanBaru(barisLaporan(laporan), ada)
  const b = writeBatch(db)
  const tepat = tepatWaktu(Date.now(), periode)
  b.update(laporanRef(satker.id, periode.id), {
    status: 'dikirim', dikirimPada: serverTimestamp(), tepatWaktu: tepat,
    riwayat: arrayUnion(riwayatWasdal(aktor, 'kirim', tepat ? 'Tepat waktu' : 'Terlambat')), updatedAt: serverTimestamp(),
  })
  baru.forEach((p, i) => b.set(doc(db, 'satker', satker.id, 'penertiban', `${periode.id}-${p.asetId}`), {
    nomor: nomorPenertiban(satker.kode, periode.id, i), asetId: p.asetId, jenisTemuan: p.jenisTemuan,
    sumber: { tipe: 'laporan', id: periode.id }, status: 'terbuka', bentuk: null, surat: null,
    riwayat: [riwayatWasdal(aktor, 'buat')], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
  await b.commit()
  return { penertiban: baru.length }
}

/** Pengguna Barang (dosen) menerima atau mengembalikan laporan untuk revisi. */
export async function putuskanLaporanWasdal({ satkerId, periodeId, terima, catatan, aktor }) {
  if (!terima && !catatan?.trim()) throw new WasdalError('Alasan pengembalian wajib diisi')
  await updateDoc(laporanRef(satkerId, periodeId), {
    status: terima ? 'diterima' : 'dikembalikan', catatanPB: catatan || '',
    riwayat: arrayUnion(riwayatWasdal(aktor, terima ? 'terima' : 'kembalikan', catatan)), updatedAt: serverTimestamp(),
  })
}

/** Memperbarui penertiban: bentuk, surat; selesai hanya bila temuan sistem sudah hilang. */
export async function simpanPenertiban({ satkerId, penertiban, patch, selesai = false, temuan = [], aktor }) {
  const baru = { ...penertiban, ...patch }
  if (selesai) {
    const kurang = cekSelesaiPenertiban(baru, temuan)
    if (kurang.length) throw new WasdalError(kurang.join('; '))
  }
  const { bentuk = null, surat = null, catatan = '' } = baru
  await updateDoc(doc(db, 'satker', satkerId, 'penertiban', penertiban.id), {
    bentuk, surat, catatan, status: selesai ? 'selesai' : 'proses',
    riwayat: arrayUnion(riwayatWasdal(aktor, selesai ? 'selesai' : 'ubah')), updatedAt: serverTimestamp(),
  })
}

/** Pemantauan insidentil oleh Pengguna Barang. Saat diselesaikan, temuan membentuk penertiban. */
export async function simpanPemantauan({ satker, id, data }) {
  const r = id ? doc(db, 'satker', satker.id, 'pemantauan', id) : doc(col('satker', satker.id, 'pemantauan'))
  await setDoc(r, { ...data, ...(id ? {} : { status: 'berjalan', createdAt: serverTimestamp() }), updatedAt: serverTimestamp() }, { merge: true })
  return r.id
}
export async function selesaikanPemantauan({ satker, pemantauan, baNomor, aktor }) {
  if (!baNomor?.trim()) throw new WasdalError('Nomor berita acara pemantauan wajib diisi')
  const ada = (await getDocs(col('satker', satker.id, 'penertiban'))).docs.map((d) => d.data())
  const baris = Object.entries(pemantauan.temuan || {}).map(([asetId, t]) => ({ asetId, jenis: [t.jenis] }))
  const baru = penertibanBaru(baris, ada)
  const b = writeBatch(db)
  b.update(doc(db, 'satker', satker.id, 'pemantauan', pemantauan.id), { status: 'selesai', baNomor, updatedAt: serverTimestamp() })
  baru.forEach((p, i) => b.set(doc(db, 'satker', satker.id, 'penertiban', `${pemantauan.id}-${p.asetId}`), {
    nomor: nomorPenertiban(satker.kode, pemantauan.nomor || pemantauan.id, i), asetId: p.asetId, jenisTemuan: p.jenisTemuan,
    sumber: { tipe: 'pemantauan', id: pemantauan.id }, status: 'terbuka', bentuk: null, surat: null,
    riwayat: [riwayatWasdal(aktor, 'buat')], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
  await b.commit()
  return { penertiban: baru.length }
}

// ---------------------------------------------------------------- Penilaian proses (R4c)
/** Data proses satu satker: ringkasan tiket (+ dokumen terunggah) dan laporan wasdal per periode kelas. */
export async function muatDataProses(satkerId, periode) {
  const ambil = async (...p) => (await getDocs(collection(db, ...p))).docs.map((d) => ({ id: d.id, ...d.data() }))
  const [tiket, lampiran, laporan] = await Promise.all([
    ambil('satker', satkerId, 'tiket'),
    getDocs(query(collection(db, 'satker', satkerId, 'lampiran'), where('induk.tipe', '==', 'tiket'))).then((q) => q.docs.map((d) => d.data())),
    ambil('satker', satkerId, 'laporanWasdal'),
  ])
  const ringkas = await Promise.all(tiket.map(async (t) => ({
    ...ringkasTiket(t, await ambil('satker', satkerId, 'tiket', t.id, 'log')),
    dokumen: lampiran.filter((l) => l.induk?.id === t.id).map((l) => l.jenisDokumen).filter(Boolean),
  })))
  const lap = Object.fromEntries(laporan.map((l) => [l.id, l]))
  const laporanWasdal = periode
    .filter((p) => lap[p.id]?.dikirimPada || tahapPeriode(p) === 'lewat_batas')
    .map((p) => ({ dikirimPada: lap[p.id]?.dikirimPada || null, tepatWaktu: !!lap[p.id]?.tepatWaktu }))
  return { tiket: ringkas, laporanWasdal, proses: skorProses({ tiket: ringkas, laporanWasdal }) }
}

// ---------------------------------------------------------------- R5a: BMN idle, asuransi, evaluasi kinerja
const riwayatR5 = (aktor, aksi, catatan = '') => ({ aksi, uid: aktor.uid, nama: aktor.nama || '', catatan, waktu: new Date().toISOString() })

/** Pengelola/KPKNL mengidentifikasi BMN idle atas satu aset. */
export async function buatIdle({ satker, aset, aktor, tahun = new Date().getFullYear() }) {
  const ada = (await getDocs(col('satker', satker.id, 'idle'))).docs.map((d) => d.data())
  if (ada.some((p) => p.asetId === aset.id && !['diserahkan', 'tidak_idle'].includes(p.status))) throw new IdleError('Aset ini sudah dalam proses BMN idle')
  const r = doc(col('satker', satker.id, 'idle'))
  await setDoc(r, {
    nomor: nomorIdle(satker.kode, tahun, ada.length + 1), asetId: aset.id,
    ringkasAset: `${aset.kodeBarang} · NUP ${aset.nup} · ${aset.namaBarang}`, nilai: aset.nilai || 0,
    status: 'identifikasi', riwayat: [riwayatR5(aktor, 'identifikasi')], dibuatOleh: aktor.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  return r.id
}

/** Menjalankan aksi BMN idle. Penyerahan membukukan transaksi "Penyerahan kepada Pengelola" dalam transaksi Firestore yang sama. */
export async function aksiIdle({ satkerId, dok, kode, pihak, isi = {}, aktor, ref = REFERENSI_DEFAULT }) {
  const patch = terapkanAksiIdle(dok, kode, pihak, isi)
  const r = doc(db, 'satker', satkerId, 'idle', dok.id)
  const data = { ...patch, riwayat: arrayUnion(riwayatR5(aktor, kode, isi.catatan || isi.alasan || isi.nomor || '')), updatedAt: serverTimestamp() }
  if (kode !== 'serahkan') return updateDoc(r, data)
  await catatTransaksi({
    satkerId, asetId: dok.asetId, uid: aktor.uid, ref, sumber: { idleId: dok.id },
    input: { jenis: 'penyerahan_ke_pengelola', tanggal: isi.tanggal, dokumen: { jenis: 'BAST Penyerahan BMN Idle', nomor: isi.nomor }, keterangan: `Penetapan ${dok.penetapan?.nomor || ''}` },
    tambahan: (tx, { trxId }) => tx.update(r, { ...data, trxId }),
  })
}

export async function simpanAsuransi(satkerId, tahun, data) {
  await setDoc(doc(db, 'satker', satkerId, 'asuransi', String(tahun)), { ...data, tahun: Number(tahun), updatedAt: serverTimestamp() }, { merge: true })
}
export async function putusAsuransi({ satkerId, tahun, setuju, catatan, aktor }) {
  if (!setuju && !catatan?.trim()) throw new Error('Catatan pengembalian wajib diisi')
  await updateDoc(doc(db, 'satker', satkerId, 'asuransi', String(tahun)), {
    status: setuju ? 'disetujui' : 'dikembalikan', telaah: { catatan: catatan || '', oleh: aktor.nama || '', tanggal: new Date().toISOString().slice(0, 10) }, updatedAt: serverTimestamp(),
  })
}

export async function buatEvaluasi({ satker, aset, sifat, aktor }) {
  const n = (await getDocs(col('satker', satker.id, 'evaluasi'))).size
  const r = doc(col('satker', satker.id, 'evaluasi'))
  await setDoc(r, {
    nomor: `EVK-${satker.kode}-${new Date().getFullYear()}-${String(n + 1).padStart(3, '0')}`, asetId: aset.id,
    ringkasAset: `${aset.kodeBarang} · NUP ${aset.nup} · ${aset.namaBarang}`, sifat, status: 'draft',
    tim: { nomorST: '', anggota: [] }, teknis: {}, utilisasi: {}, finansial: {}, simpulan: '', monitoring: [], tindakLanjut: '',
    dibuatOleh: aktor.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  return r.id
}
export async function simpanEvaluasi(satkerId, id, patch) {
  await updateDoc(doc(db, 'satker', satkerId, 'evaluasi', id), { ...patch, updatedAt: serverTimestamp() })
}
