// Uji aturan keamanan Firestore (firestore.rules) terhadap Firebase Emulator.
// Jalankan: npm run test:emulator
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { setLogLevel } from 'firebase/firestore'
import firebase from 'firebase/compat/app'
import 'firebase/compat/firestore'
const FieldValue = firebase.firestore.FieldValue
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { DAFTAR_CEK } from '../../src/lib/kesiapan.js'

setLogLevel('silent') // penolakan yang diharapkan tidak perlu dicetak
let env
const dosen = () => env.authenticatedContext('dosen').firestore()
const mhs1 = () => env.authenticatedContext('mhs1').firestore() // anggota s1
const apip1 = () => env.authenticatedContext('apip1').firestore() // anggota + APIP s1
const mhs2 = () => env.authenticatedContext('mhs2').firestore() // anggota s2
const tanpaProfil = () => env.authenticatedContext('baru').firestore()
const anonim = () => env.unauthenticatedContext().firestore()

/** Pembukuan sah: transaksi baru + perubahan aset dalam satu batch, aset.trxTerakhir = id transaksi. */
function bukukan(db, { uid, asetId = 'a1', patch = { nilai: 2000 }, satker = 's1', trxAsetId = asetId }) {
  const t = db.collection(`satker/${satker}/transaksi`).doc()
  const b = db.batch()
  b.set(t, { ...transaksi(uid), asetId: trxAsetId })
  b.set(db.doc(`satker/${satker}/aset/${asetId}`), { ...patch, trxTerakhir: t.id }, { merge: true })
  return b.commit()
}

const transaksi = (uid) => ({ jenis: 'pembelian', tanggal: '2026-01-10', asetId: 'a1', efek: [{ akun: 'Peralatan dan Mesin', nilai: 1 }], dokumen: { jenis: 'BAST', nomor: '1' }, dibuatOleh: uid })

before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':')
  env = await initializeTestEnvironment({
    projectId: 'demo-simantap',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host, port: Number(port) },
  })
})
after(() => env?.cleanup())

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await db.doc('users/dosen').set({ nama: 'Dosen', email: 'dosen@x.test', role: 'pengelola' })
    await db.doc('users/mhs1').set({ nama: 'Mhs 1', email: 'm1@x.test', role: 'kpb', satkerId: 's1', kelasId: 'k1' })
    await db.doc('users/apip1').set({ nama: 'APIP 1', email: 'a1@x.test', role: 'kpb', satkerId: 's1', kelasId: 'k1' })
    await db.doc('users/mhs2').set({ nama: 'Mhs 2', email: 'm2@x.test', role: 'kpb', satkerId: 's2', kelasId: 'k1' })
    await db.doc('kelas/k1').set({ nama: 'ASP 2A' })
    await db.doc('referensi/config').set({ batasPemeliharaan: 100 })
    await db.doc('satker/s1').set({ kode: '01', nama: 'Satker 1', kelasId: 'k1', anggota: ['mhs1', 'apip1'], apipUids: ['apip1'] })
    await db.doc('satker/s2').set({ kode: '02', nama: 'Satker 2', kelasId: 'k1', anggota: ['mhs2'], apipUids: [] })
    await db.doc('satker/s1/aset/a1').set({ kodeBarang: '3.10.01.02.002', nilai: 1000, status: 'aktif' })
    await db.doc('satker/s1/transaksi/t1').set(transaksi('mhs1'))
    await db.doc('satker/s1/rkbmn/2027-pengadaan').set({ status: 'draft', baris: [] })
    await db.doc('satker/s1/usulan/u1').set({ jenis: 'penghapusan', status: 'diajukan', asetIds: ['a1'] })
    await db.doc('satker/s1/pnbp/p1').set({ nilai: 10 })
    await db.doc('satker/s1/persediaan/b1').set({ kode: '1.01.03.01.002', nama: 'Kertas', satuan: 'rim', saldoQty: 10, lapisan: [{ tanggal: '2026-01-01', qty: 10, harga: 50000 }] })
    await db.doc('satker/s1/mutasiPersediaan/m0').set({ barangId: 'b1', jenis: 'saldo_awal', qty: 10, dibuatOleh: 'mhs1' })
    await db.doc('skenario/sk1').set({ kelasId: 'k1', status: 'terbit', judul: 'Kasus 1' })
    await db.doc('skenario/sk2').set({ kelasId: 'k1', status: 'draft', judul: 'Kasus 2' })
    await db.doc('skenario/sk3').set({ kelasId: 'k2', status: 'terbit', judul: 'Kelas lain' })
    await db.doc('skenario/sk1/kunci/jawaban').set({ langkah: { l1: { jenis: 'pembelian' } } })
    await db.doc('skenario/sk1/nilai/s1').set({ total: 90, terbit: true })
    await db.doc('skenario/sk1/nilai/s2').set({ total: 60, terbit: false })
  })
})

describe('users', () => {
  test('mahasiswa membaca profil sendiri, bukan profil orang lain', async () => {
    await assertSucceeds(mhs1().doc('users/mhs1').get())
    await assertFails(mhs1().doc('users/mhs2').get())
  })
  test('dosen membaca profil siapa pun', () => assertSucceeds(dosen().doc('users/mhs2').get()))
  test('anonim tidak dapat membaca profil', () => assertFails(anonim().doc('users/mhs1').get()))
  test('pendaftaran mandiri hanya sebagai kpb tanpa satker', async () => {
    await assertSucceeds(tanpaProfil().doc('users/baru').set({ nama: 'B', email: 'b@x.test', role: 'kpb' }))
    await env.clearFirestore()
    await assertFails(tanpaProfil().doc('users/baru').set({ nama: 'B', role: 'pengelola' }))
    await assertFails(tanpaProfil().doc('users/baru').set({ nama: 'B', role: 'kpb', satkerId: 's1' }))
    await assertFails(tanpaProfil().doc('users/mhs9').set({ nama: 'B', role: 'kpb' }))
  })
  test('mahasiswa hanya mengubah nama/NIM sendiri', async () => {
    await assertSucceeds(mhs1().doc('users/mhs1').update({ nama: 'Baru', nim: '123' }))
    await assertFails(mhs1().doc('users/mhs1').update({ role: 'pengelola' }))
    await assertFails(mhs1().doc('users/mhs1').update({ satkerId: 's2' }))
    await assertFails(mhs1().doc('users/mhs2').update({ nama: 'X' }))
  })
  test('dosen dapat mempromosikan pengguna', () => assertSucceeds(dosen().doc('users/mhs2').update({ role: 'pengelola' })))
})

describe('kelas & referensi', () => {
  test('mahasiswa membaca, tidak dapat menulis', async () => {
    await assertSucceeds(mhs1().doc('kelas/k1').get())
    await assertSucceeds(mhs1().doc('referensi/config').get())
    await assertFails(mhs1().doc('kelas/k1').update({ nama: 'X' }))
    await assertFails(mhs1().doc('referensi/config').set({ batasPemeliharaan: 1 }))
  })
  test('dosen menulis', async () => {
    await assertSucceeds(dosen().collection('kelas').add({ nama: 'ASP 2B' }))
    await assertSucceeds(dosen().doc('referensi/config').set({ batasPemeliharaan: 1 }, { merge: true }))
  })
})

describe('satker', () => {
  test('mahasiswa hanya membaca satkernya sendiri', async () => {
    await assertSucceeds(mhs1().doc('satker/s1').get())
    await assertFails(mhs1().doc('satker/s2').get())
  })
  test('mahasiswa tidak dapat membuat satker atau menambah anggota', async () => {
    await assertFails(mhs1().collection('satker').add({ kode: '9', anggota: ['mhs1'] }))
    await assertFails(mhs2().doc('satker/s1').update({ anggota: ['mhs1', 'apip1', 'mhs2'] }))
  })
  test('dosen membaca daftar satker dan membuat satker', async () => {
    await assertSucceeds(dosen().collection('satker').get())
    await assertSucceeds(dosen().collection('satker').add({ kode: '03', anggota: [], apipUids: [] }))
  })
})

describe('aset', () => {
  test('anggota membaca dan menulis aset satkernya', async () => {
    await assertSucceeds(mhs1().doc('satker/s1/aset/a1').get())
    await assertSucceeds(bukukan(mhs1(), { uid: 'mhs1', asetId: 'baru', patch: { kodeBarang: 'x', nilai: 1, status: 'aktif' } }))
    await assertSucceeds(mhs1().doc('satker/s1/aset/a1').update({ lokasiRuang: 'R. 1', merk: 'X', kib: { nopol: 'KB 1' } }))
  })
  test('mahasiswa satker lain tidak dapat membaca/menulis', async () => {
    await assertFails(mhs2().doc('satker/s1/aset/a1').get())
    await assertFails(mhs2().collection('satker/s1/aset').get())
    await assertFails(mhs2().doc('satker/s1/aset/a1').update({ lokasiRuang: 'X' }))
    await assertFails(bukukan(mhs2(), { uid: 'mhs2' }))
  })
  test('aset tidak dapat dihapus fisik, bahkan oleh dosen', async () => {
    await assertFails(mhs1().doc('satker/s1/aset/a1').delete())
    await assertFails(dosen().doc('satker/s1/aset/a1').delete())
  })
})

describe('transaksi (jejak audit)', () => {
  test('anggota membukukan transaksi beserta perubahan aset', () => assertSucceeds(bukukan(mhs1(), { uid: 'mhs1', patch: { nilai: 2000, kondisi: 'RR' } })))
  test('dosen membukukan transaksi (persetujuan usulan)', () => assertSucceeds(bukukan(dosen(), { uid: 'dosen', patch: { status: 'dihapus' } })))
  test('tidak dapat mencatat atas nama orang lain', () => assertFails(bukukan(mhs1(), { uid: 'apip1' })))
  test('transaksi harus merujuk aset yang diubah', () => assertFails(bukukan(mhs1(), { uid: 'mhs1', trxAsetId: 'aset-lain' })))
  test('tidak dapat menunjuk transaksi lama sebagai dasar perubahan nilai', () =>
    assertFails(mhs1().doc('satker/s1/aset/a1').update({ nilai: 5, trxTerakhir: 't1' })))
  test('bukan anggota tidak dapat mencatat atau membaca', async () => {
    await assertFails(mhs2().collection('satker/s1/transaksi').add(transaksi('mhs2')))
    await assertFails(mhs2().doc('satker/s1/transaksi/t1').get())
  })
  test('transaksi tidak dapat diubah atau dihapus siapa pun', async () => {
    for (const db of [mhs1(), dosen()]) {
      await assertFails(db.doc('satker/s1/transaksi/t1').update({ efek: [] }))
      await assertFails(db.doc('satker/s1/transaksi/t1').delete())
    }
  })
})

describe('RKBMN', () => {
  const r = (db) => db.doc('satker/s1/rkbmn/2027-pengadaan')
  test('dokumen baru wajib berstatus draft', async () => {
    await assertSucceeds(mhs1().doc('satker/s1/rkbmn/2028-pengadaan').set({ status: 'draft', baris: [] }))
    await assertFails(mhs1().doc('satker/s1/rkbmn/2028-pemeliharaan').set({ status: 'diajukan', baris: [] }))
  })
  test('alur draft → reviu APIP → verifikasi Eselon I', async () => {
    await assertSucceeds(r(mhs1()).update({ status: 'reviu_apip' }))
    await assertFails(r(mhs1()).update({ status: 'diajukan' })) // KPB tidak melompati APIP
    await assertFails(r(apip1()).update({ status: 'diajukan', reviuApip: { catatan: 'ok' } })) // APIP tidak melompati Eselon I
    await assertSucceeds(r(apip1()).update({ status: 'verif_es1', reviuApip: { catatan: 'ok' } }))
    await assertFails(r(mhs1()).update({ status: 'draft' })) // sudah di tangan Pengelola
  })
  test('APIP dapat mengembalikan ke draft', async () => {
    await r(mhs1()).update({ status: 'reviu_apip' })
    await assertSucceeds(r(apip1()).update({ status: 'draft' }))
  })
  test('mahasiswa tidak dapat menyetujui sendiri', async () => {
    await assertFails(r(mhs1()).update({ status: 'disetujui' }))
    await r(mhs1()).update({ status: 'reviu_apip' })
    await assertFails(r(apip1()).update({ status: 'disetujui' }))
  })
  test('dosen menetapkan hasil penelaahan', async () => {
    await assertSucceeds(r(dosen()).update({ status: 'disetujui' }))
  })
  test('dokumen yang sudah diajukan tidak dapat dihapus mahasiswa', async () => {
    await r(dosen()).update({ status: 'diajukan' })
    await assertFails(r(mhs1()).delete())
  })
  test('draft dapat dihapus anggota; satker lain tidak', async () => {
    await assertFails(r(mhs2()).delete())
    await assertSucceeds(r(mhs1()).delete())
  })
})

describe('usulan', () => {
  test('anggota mengajukan usulan berstatus diajukan', async () => {
    await assertSucceeds(mhs1().collection('satker/s1/usulan').add({ jenis: 'sewa', status: 'diajukan' }))
    await assertFails(mhs1().collection('satker/s1/usulan').add({ jenis: 'sewa', status: 'disetujui' }))
  })
  test('mahasiswa tidak dapat memutus usulannya sendiri', async () => {
    await assertFails(mhs1().doc('satker/s1/usulan/u1').update({ status: 'disetujui', nomorSK: 'X' }))
    await assertFails(apip1().doc('satker/s1/usulan/u1').update({ status: 'disetujui' }))
  })
  test('dosen memutus usulan', () => assertSucceeds(dosen().doc('satker/s1/usulan/u1').update({ status: 'disetujui', nomorSK: 'S-1' })))
})

describe('antrean lintas satker (collection group)', () => {
  test('dosen melihat antrean usulan dan RKBMN semua satker', async () => {
    await assertSucceeds(dosen().collectionGroup('usulan').where('status', '==', 'diajukan').get())
    await assertSucceeds(dosen().collectionGroup('rkbmn').where('status', '==', 'diajukan').get())
  })
  test('mahasiswa tidak dapat melihat antrean lintas satker', async () => {
    await assertFails(mhs1().collectionGroup('usulan').where('status', '==', 'diajukan').get())
    await assertFails(mhs1().collectionGroup('rkbmn').get())
  })
})

describe('inventarisasi & PNBP', () => {
  test('anggota mengelola inventarisasi; satker lain tidak', async () => {
    await assertSucceeds(mhs1().collection('satker/s1/inventarisasi').add({ jenis: 'sensus', status: 'berjalan' }))
    await assertFails(mhs2().collection('satker/s1/inventarisasi').add({ jenis: 'sensus' }))
  })
  test('PNBP: anggota mencatat, hanya dosen mengubah', async () => {
    await assertSucceeds(mhs1().collection('satker/s1/pnbp').add({ nilai: 5 }))
    await assertFails(mhs1().doc('satker/s1/pnbp/p1').update({ nilai: 999 }))
    await assertSucceeds(dosen().doc('satker/s1/pnbp/p1').update({ nilai: 11 }))
  })
})

describe('pengguna tanpa profil / anonim', () => {
  test('tidak dapat mengakses data satker', async () => {
    await assertFails(tanpaProfil().doc('satker/s1').get())
    await assertFails(tanpaProfil().doc('satker/s1/aset/a1').get())
    await assertFails(anonim().doc('kelas/k1').get())
  })
})

describe('celah yang ditutup: pembukuan & RKBMN tidak dapat dipalsukan', () => {
  test('A: mengubah nilai aset langsung tanpa transaksi', () => assertFails(mhs1().doc('satker/s1/aset/a1').update({ nilai: 999_999_999 })))
  test('B: mengubah status aset langsung', () => assertFails(mhs1().doc('satker/s1/aset/a1').update({ status: 'dihapus' })))
  test('C: membuat aset tanpa transaksi', () => assertFails(mhs1().collection('satker/s1/aset').add({ kodeBarang: 'x', nilai: 5 })))
  test('D: transaksi palsu tanpa aset', () => assertFails(mhs1().collection('satker/s1/transaksi').add(transaksi('mhs1'))))
  test('E: memalsukan tanda tangan/telaah saat draft', () => assertFails(mhs1().doc('satker/s1/rkbmn/2027-pengadaan').update({ tandaTangan: [{ peran: 'Pengelola Barang' }], telaah: { catatan: 'ok' } })))
  test('F: memalsukan CHR APIP saat mengirim reviu', () => assertFails(mhs1().doc('satker/s1/rkbmn/2027-pengadaan').update({ status: 'reviu_apip', reviuApip: { catatan: 'lulus' } })))
  test('G: dokumen RKBMN baru tidak boleh membawa telaah/tanda tangan', () =>
    assertFails(mhs1().doc('satker/s1/rkbmn/2029-pengadaan').set({ status: 'draft', baris: [], tandaTangan: [{ peran: 'Pengelola Barang' }] })))
  test('H: APIP hanya mengisi CHR dan status, bukan mengubah isi', async () => {
    await mhs1().doc('satker/s1/rkbmn/2027-pengadaan').update({ status: 'reviu_apip' })
    await assertFails(apip1().doc('satker/s1/rkbmn/2027-pengadaan').update({ status: 'verif_es1', baris: [{ uraian: 'tambahan' }] }))
    await assertFails(apip1().doc('satker/s1/rkbmn/2027-pengadaan').update({ status: 'verif_es1', telaah: { catatan: 'ok' } }))
  })
  test('penyusun tetap dapat menyimpan draf dengan riwayat', () =>
    assertSucceeds(mhs1().doc('satker/s1/rkbmn/2027-pengadaan').set({ tahun: 2027, jenis: 'pengadaan', baris: [{ uraian: 'Laptop' }], status: 'reviu_apip', riwayat: [{ status: 'reviu_apip' }] }, { merge: true })))
})

describe('skenario kasus & nilai', () => {
  test('mahasiswa membaca skenario terbit di kelasnya saja', async () => {
    await assertSucceeds(mhs1().doc('skenario/sk1').get())
    await assertFails(mhs1().doc('skenario/sk2').get()) // masih draf
    await assertFails(mhs1().doc('skenario/sk3').get()) // kelas lain
    await assertSucceeds(mhs1().collection('skenario').where('kelasId', '==', 'k1').where('status', 'in', ['terbit', 'ditutup']).get())
    await assertFails(mhs1().collection('skenario').get())
  })
  test('kunci jawaban tidak dapat dibaca mahasiswa', async () => {
    await assertFails(mhs1().doc('skenario/sk1/kunci/jawaban').get())
    await assertFails(apip1().collection('skenario/sk1/kunci').get())
    await assertSucceeds(dosen().doc('skenario/sk1/kunci/jawaban').get())
  })
  test('nilai dibaca anggota satker setelah diterbitkan', async () => {
    await assertSucceeds(mhs1().doc('skenario/sk1/nilai/s1').get())
    await assertFails(mhs2().doc('skenario/sk1/nilai/s2').get()) // belum terbit
    await assertFails(mhs2().doc('skenario/sk1/nilai/s1').get()) // satker lain
  })
  test('hanya dosen menulis skenario, kunci, dan nilai', async () => {
    await assertFails(mhs1().doc('skenario/sk1').update({ status: 'ditutup' }))
    await assertFails(mhs1().doc('skenario/sk1/nilai/s1').update({ total: 100 }))
    await assertFails(mhs1().collection('skenario').add({ kelasId: 'k1', status: 'terbit' }))
    await assertSucceeds(dosen().doc('skenario/sk1/nilai/s2').set({ terbit: true }, { merge: true }))
    await assertSucceeds(dosen().doc('skenario/sk1/kunci/jawaban').set({ langkah: {} }))
  })
})

describe('persediaan', () => {
  function mutasi(db, { uid = 'mhs1', barangId = 'b1', patch = { saldoQty: 8, lapisan: [{ tanggal: '2026-01-01', qty: 8, harga: 50000 }] } } = {}) {
    const m = db.collection('satker/s1/mutasiPersediaan').doc()
    const b = db.batch()
    b.set(m, { barangId, jenis: 'pemakaian', qty: 2, dibuatOleh: uid })
    b.update(db.doc(`satker/s1/persediaan/${barangId}`), { ...patch, mutasiTerakhir: m.id })
    return b.commit()
  }
  test('barang baru harus bersaldo nol', async () => {
    await assertSucceeds(mhs1().collection('satker/s1/persediaan').add({ kode: 'x', nama: 'Map', satuan: 'buah', saldoQty: 0, lapisan: [] }))
    await assertFails(mhs1().collection('satker/s1/persediaan').add({ kode: 'x', nama: 'Map', satuan: 'buah', saldoQty: 5, lapisan: [{ qty: 5, harga: 1 }] }))
  })
  test('saldo tidak dapat diubah langsung; nama boleh', async () => {
    await assertFails(mhs1().doc('satker/s1/persediaan/b1').update({ saldoQty: 100 }))
    await assertSucceeds(mhs1().doc('satker/s1/persediaan/b1').update({ nama: 'Kertas HVS A4' }))
  })
  test('mutasi berpasangan dengan perubahan saldo', () => assertSucceeds(mutasi(mhs1())))
  test('mutasi lepas, atas nama orang lain, atau satker lain ditolak', async () => {
    await assertFails(mhs1().collection('satker/s1/mutasiPersediaan').add({ barangId: 'b1', jenis: 'pemakaian', qty: 1, dibuatOleh: 'mhs1' }))
    await assertFails(mutasi(mhs1(), { uid: 'apip1' }))
    await assertFails(mutasi(mhs2(), { uid: 'mhs2' }))
    await assertFails(mhs2().doc('satker/s1/persediaan/b1').get())
  })
  test('mutasi tidak dapat diubah/dihapus', async () => {
    await assertFails(mhs1().doc('satker/s1/mutasiPersediaan/m0').update({ qty: 1 }))
    await assertFails(dosen().doc('satker/s1/mutasiPersediaan/m0').delete())
    await assertFails(dosen().doc('satker/s1/persediaan/b1').delete())
  })
  test('catatan opname: anggota mencatat atas namanya; tidak dapat diubah/dihapus; satker lain ditolak', async () => {
    const isi = { tanggal: '2026-06-30', nomorBA: 'BA-OP-1', hasil: { b1: { buku: 10, fisik: 10 } }, dibuatOleh: 'mhs1' }
    await assertSucceeds(mhs1().doc('satker/s1/opnamePersediaan/o1').set(isi))
    await assertFails(mhs1().doc('satker/s1/opnamePersediaan/o2').set({ ...isi, dibuatOleh: 'apip1' }))
    await assertFails(mhs1().doc('satker/s1/opnamePersediaan/o3').set({ ...isi, nomorBA: '' }))
    await assertFails(mhs2().doc('satker/s1/opnamePersediaan/o4').set({ ...isi, dibuatOleh: 'mhs2' }))
    await assertFails(mhs2().doc('satker/s1/opnamePersediaan/o1').get())
    await assertFails(mhs1().doc('satker/s1/opnamePersediaan/o1').update({ nomorBA: 'X' }))
    await assertFails(dosen().doc('satker/s1/opnamePersediaan/o1').delete())
    await assertSucceeds(dosen().doc('satker/s1/opnamePersediaan/o1').get())
  })
})

describe('usulan perubahan hasil penelaahan RKBMN', () => {
  const r = (db) => db.doc('satker/s1/rkbmn/2027-pengadaan')
  beforeEach(() => env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc('satker/s1/rkbmn/2027-pengadaan').set({ status: 'disetujui', tahun: 2027, baris: [{ id: 'a', usulan: 2 }] })))
  test('KPB mengajukan perubahan pada RKBMN yang ditetapkan', async () => {
    await assertSucceeds(r(mhs1()).update({ perubahan: { status: 'diajukan', alasan: 'Kebutuhan bertambah', baris: [{ id: 'a', usulan: 3 }] } }))
    await assertFails(r(mhs1()).update({ perubahan: { status: 'draft', baris: [] } })) // sedang ditelaah
  })
  test('KPB tidak dapat mengubah baris yang ditetapkan, menyetujui sendiri, atau mengisi telaah', async () => {
    await assertFails(r(mhs1()).update({ baris: [{ id: 'a', usulan: 9 }] }))
    await assertFails(r(mhs1()).update({ perubahan: { status: 'disetujui', baris: [] } }))
    await assertFails(r(mhs1()).update({ perubahan: { status: 'diajukan', baris: [], telaah: { catatan: 'ok' } } }))
    await assertFails(r(mhs2()).update({ perubahan: { status: 'diajukan', baris: [] } }))
  })
  test('dosen memutus dan antrean perubahan dapat di-query lintas satker', async () => {
    await r(mhs1()).update({ perubahan: { status: 'diajukan', baris: [] } })
    await assertSucceeds(dosen().collectionGroup('rkbmn').where('perubahan.status', '==', 'diajukan').get())
    await assertSucceeds(r(dosen()).update({ baris: [], revisi: 1, perubahan: { status: 'disetujui', baris: [], telaah: { catatan: 'ok' } } }))
  })
})

describe('rekonsiliasi SIMAK vs SAKTI', () => {
  test('data SAKTI hanya ditulis dosen; dibaca anggota', async () => {
    await assertFails(mhs1().collection('satker/s1/sakti').add({ nilai: 1 }))
    await assertSucceeds(dosen().doc('satker/s1/sakti/k1').set({ nilai: 1, nomorSP2D: 'X' }))
    await assertSucceeds(mhs1().doc('satker/s1/sakti/k1').get())
    await assertFails(mhs2().doc('satker/s1/sakti/k1').get())
  })
  test('KPB menulis penjelasan sampai BAR final', async () => {
    await assertSucceeds(mhs1().doc('satker/s1/rekonsiliasi/2026-S1').set({ penjelasan: { Tanah: 'ok' }, status: 'draft' }))
    await assertSucceeds(mhs1().doc('satker/s1/rekonsiliasi/2026-S1').update({ status: 'final' }))
    await assertFails(mhs1().doc('satker/s1/rekonsiliasi/2026-S1').update({ penjelasan: {} }))
    await assertSucceeds(dosen().doc('satker/s1/rekonsiliasi/2026-S1').update({ status: 'draft' }))
  })
})

describe('lampiran', () => {
  const meta = (o = {}) => ({ induk: { tipe: 'aset', id: 'a1' }, nama: 'foto.jpg', tipe: 'image/jpeg', ukuran: 1000, jumlahPotong: 1, dibuatOleh: 'mhs1', ...o })
  function unggah(db, m = meta(), data = 'QUJD') {
    const ref = db.collection('satker/s1/lampiran').doc()
    const b = db.batch()
    b.set(ref, m)
    b.set(ref.collection('potong').doc('0'), { data })
    return b.commit().then(() => ref.id)
  }
  test('anggota mengunggah gambar/PDF ≤ 2 MB', async () => {
    await assertSucceeds(unggah(mhs1()))
    await assertSucceeds(unggah(mhs1(), meta({ tipe: 'application/pdf', induk: { tipe: 'transaksi', id: 't1' } })))
  })
  test('ditolak: format lain, > 2 MB, potongan terlalu besar, atas nama orang lain, satker lain', async () => {
    await assertFails(unggah(mhs1(), meta({ tipe: 'application/zip' })))
    await assertFails(unggah(mhs1(), meta({ ukuran: 3_000_000 })))
    await assertFails(unggah(mhs1(), meta(), 'x'.repeat(950_001)))
    await assertFails(unggah(mhs1(), meta({ dibuatOleh: 'apip1' })))
    await assertFails(unggah(mhs2(), meta({ dibuatOleh: 'mhs2' })))
  })
  test('dokumen tiket hanya PDF', async () => {
    await assertFails(unggah(mhs1(), meta({ induk: { tipe: 'tiket', id: 't1' } })))
    await assertSucceeds(unggah(mhs1(), meta({ tipe: 'application/pdf', induk: { tipe: 'tiket', id: 't1' }, jenisDokumen: 'Surat Permohonan' })))
  })
  test('lampiran transaksi tidak dapat dihapus; foto aset dapat dihapus pengunggahnya', async () => {
    const t = await unggah(mhs1(), meta({ induk: { tipe: 'transaksi', id: 't1' } }))
    await assertFails(mhs1().doc(`satker/s1/lampiran/${t}`).delete())
    const a = await unggah(mhs1())
    await assertFails(apip1().doc(`satker/s1/lampiran/${a}`).delete())
    await assertSucceeds(mhs1().doc(`satker/s1/lampiran/${a}/potong/0`).delete())
    await assertSucceeds(mhs1().doc(`satker/s1/lampiran/${a}`).delete())
  })
  test('satker lain tidak dapat membaca lampiran', async () => {
    const a = await unggah(mhs1())
    await assertFails(mhs2().doc(`satker/s1/lampiran/${a}/potong/0`).get())
    await assertSucceeds(apip1().doc(`satker/s1/lampiran/${a}/potong/0`).get())
  })
})

describe('dosen awal & panel Pengguna', () => {
  const DOSEN = 'mujiburrohman319@gmail.com'
  const ctx = (uid, email, verified) => env.authenticatedContext(uid, { email, email_verified: verified }).firestore()
  test('dosen awal terverifikasi boleh langsung membuat profil pengelola; yang belum/lain tidak', async () => {
    await assertFails(ctx('d1', DOSEN, false).doc('users/d1').set({ nama: 'D', email: DOSEN, role: 'pengelola' }))
    await assertFails(ctx('x1', 'orang@lain.id', true).doc('users/x1').set({ nama: 'X', email: 'orang@lain.id', role: 'pengelola' }))
    await assertFails(ctx('x2', 'MujiburRohman319@gmail.com.palsu.id', true).doc('users/x2').set({ nama: 'X', role: 'pengelola' }))
    await assertSucceeds(ctx('d1', 'MujiburRohman319@Gmail.com', true).doc('users/d1').set({ nama: 'D', email: DOSEN, role: 'pengelola' }))
  })
  test('dosen awal berprofil mahasiswa: akses dosen aktif setelah verifikasi, lalu menaikkan perannya sendiri', async () => {
    await env.withSecurityRulesDisabled((c) => c.firestore().doc('users/d2').set({ nama: 'D', email: DOSEN, role: 'kpb' }))
    await assertFails(ctx('d2', DOSEN, false).doc('satker/s2').get())
    await assertFails(ctx('d2', DOSEN, false).doc('users/d2').update({ role: 'pengelola' }))
    await assertSucceeds(ctx('d2', DOSEN, true).doc('satker/s2').get())
    await assertSucceeds(ctx('d2', DOSEN, true).doc('users/d2').update({ role: 'pengelola', emailTerverifikasi: true }))
  })
  test('dosen tidak dapat menurunkan perannya sendiri, tetapi dapat mengubah peran orang lain', async () => {
    await assertFails(dosen().doc('users/dosen').update({ role: 'kpb' }))
    await assertSucceeds(dosen().doc('users/dosen').update({ nama: 'Dosen Baru' }))
    await assertSucceeds(dosen().doc('users/mhs2').update({ role: 'pengelola' }))
    await assertSucceeds(dosen().doc('users/mhs2').update({ role: 'kpb' }))
  })
  test('mahasiswa menandai email terverifikasi hanya sesuai token', async () => {
    await assertFails(ctx('mhs1', 'm1@x.test', false).doc('users/mhs1').update({ emailTerverifikasi: true }))
    await assertSucceeds(ctx('mhs1', 'm1@x.test', true).doc('users/mhs1').update({ emailTerverifikasi: true }))
    await assertFails(ctx('mhs1', 'm1@x.test', true).doc('users/mhs1').update({ role: 'pengelola' }))
  })
  test('dosen memindahkan mahasiswa antar-satker; mahasiswa tidak dapat memindahkan dirinya', async () => {
    const pindah = (db) => { const b = db.batch(); b.update(db.doc('satker/s1'), { anggota: ['apip1'] }); b.update(db.doc('satker/s2'), { anggota: ['mhs2', 'mhs1'] }); b.update(db.doc('users/mhs1'), { satkerId: 's2' }); return b.commit() }
    await assertFails(pindah(mhs1()))
    await assertSucceeds(pindah(dosen()))
  })
})

describe('masuk dengan Google', () => {
  const g = (uid, email, verified = true) => env.authenticatedContext(uid, { email, email_verified: verified, firebase: { sign_in_provider: 'google.com' } }).firestore()
  test('akun Google biasa membuat profil mahasiswa dengan tanda email terverifikasi', async () => {
    await assertSucceeds(g('g1', 'mhs@gmail.com').doc('users/g1').set({ nama: 'G', email: 'mhs@gmail.com', role: 'kpb', emailTerverifikasi: true }))
    await assertFails(g('g2', 'mhs2@gmail.com').doc('users/g2').set({ nama: 'G', email: 'mhs2@gmail.com', role: 'pengelola' }))
  })
  test('profil baru tidak dapat mengklaim email terverifikasi tanpa token terverifikasi', () =>
    assertFails(g('g3', 'x@contoh.id', false).doc('users/g3').set({ nama: 'X', email: 'x@contoh.id', role: 'kpb', emailTerverifikasi: true })))
  test('dosen awal lewat Google langsung pengelola', () =>
    assertSucceeds(g('g4', 'mujiburrohman319@gmail.com').doc('users/g4').set({ nama: 'Dosen', email: 'mujiburrohman319@gmail.com', role: 'pengelola', emailTerverifikasi: true })))
})

describe('tiket ala SIMAN (R4a)', () => {
  const T = 'satker/s1/tiket/t1'
  beforeEach(() => env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    await db.doc('satker/s1').update({ kpbUids: ['mhs1'] })
    await db.doc('kelas/k1/penugasan/mhs2').set({ peran: ['analis_kpknl'], satkerTugas: ['s1'] })
    await db.doc(T).set({ modul: 'pengelolaan', nomor: 'PGL-01-2027-0001', status: '1.1', posisi: 'operator', asetIds: ['a1'], dibuatOleh: 'apip1', logTerakhir: 'l0', data: {} })
  }))
  // Satu perpindahan status = update tiket + log baru dalam satu batch
  function pindah(db, uid, dari, ke, { catatan = 'catatan', extra = {}, logExtra = {} } = {}) {
    const l = db.collection(`${T}/log`).doc()
    const b = db.batch()
    b.update(db.doc(T), { status: ke, posisi: 'x', logTerakhir: l.id, statusSejak: FieldValue.serverTimestamp(), ...extra })
    b.set(l, { aksi: 'a', dari, ke, peran: 'p', uid, nama: uid, catatan, waktu: FieldValue.serverTimestamp(), ...logExtra })
    return b.commit()
  }
  const ke = async (status, extra = {}) => env.withSecurityRulesDisabled((c) => c.firestore().doc(T).update({ status, ...extra }))

  test('anggota membuat tiket draf beserta log; tanpa log, status lain, atau bukan anggota ditolak', async () => {
    const buat = (db, uid, { status = '1.1', log = true } = {}) => {
      const t = db.collection('satker/s1/tiket').doc()
      const l = t.collection('log').doc()
      const b = db.batch()
      b.set(t, { modul: 'pengelolaan', status, posisi: 'operator', asetIds: [], dibuatOleh: uid, logTerakhir: l.id, data: {} })
      if (log) b.set(l, { aksi: 'buat', dari: null, ke: status, peran: 'operator', uid, nama: uid, catatan: '', waktu: FieldValue.serverTimestamp() })
      return b.commit()
    }
    await assertSucceeds(buat(mhs1(), 'mhs1'))
    await assertFails(buat(mhs1(), 'mhs1', { log: false }))
    await assertFails(buat(mhs1(), 'mhs1', { status: '2.1' }))
    await assertFails(buat(mhs2(), 'mhs2'))
  })
  test('operator mengirim ke KPB dengan catatan; tanpa catatan atau melompat status ditolak', async () => {
    await assertFails(pindah(apip1(), 'apip1', '1.1', '1.2', { catatan: '' }))
    await assertFails(pindah(apip1(), 'apip1', '1.1', '2.1'))
    await assertFails(pindah(apip1(), 'apip1', '1.1', '1.2', { logExtra: { dari: '2.2' } }))
    await assertSucceeds(pindah(apip1(), 'apip1', '1.1', '1.2'))
  })
  test('hanya KPB yang ditunjuk dapat mengajukan ke KPKNL', async () => {
    await ke('1.2')
    await assertFails(pindah(apip1(), 'apip1', '1.2', '2.1'))
    await assertSucceeds(pindah(mhs1(), 'mhs1', '1.2', '2.1'))
  })
  test('disposisi oleh koordinator; mahasiswa tidak dapat menetapkan analis', async () => {
    await ke('2.1')
    await assertFails(pindah(mhs1(), 'mhs1', '2.1', '2.2', { extra: { analisUid: 'mhs2' } }))
    await assertSucceeds(pindah(dosen(), 'dosen', '2.1', '2.2', { extra: { analisUid: 'mhs2', analisNama: 'Mhs 2' } }))
  })
  test('analis membaca tiket & aset satker yang ditugaskan, menyelesaikan analisis, tetapi tidak dapat memutus', async () => {
    await ke('2.2', { analisUid: 'mhs2' })
    await assertSucceeds(mhs2().doc(T).get())
    await assertSucceeds(mhs2().doc('satker/s1/aset/a1').get())
    await assertFails(pindah(apip1(), 'apip1', '2.2', '2.3')) // bukan analis yang ditugaskan
    await assertFails(pindah(mhs2(), 'mhs2', '2.2', '9.1'))
    await assertSucceeds(pindah(mhs2(), 'mhs2', '2.2', '2.3'))
    await assertFails(pindah(mhs2(), 'mhs2', '2.3', '9.1'))
  })
  test('koordinator memutus; tiket selesai tidak dapat berpindah lagi; log tidak dapat diubah', async () => {
    await ke('2.3', { analisUid: 'mhs2' })
    await assertFails(pindah(dosen(), 'dosen', '2.3', '9.1', { extra: { keputusan: { nomorSK: 'S-1' } } })) // wajib lewat tindak lanjut
    await assertSucceeds(pindah(dosen(), 'dosen', '2.3', '3.1', { extra: { keputusan: { nomorSK: 'S-1' }, tindakLanjut: {} } }))
    await ke('9.1')
    await assertFails(pindah(dosen(), 'dosen', '9.1', '2.3'))
    const log = (await env.withSecurityRulesDisabled(async (c) => (await c.firestore().collection(`${T}/log`).get()).docs[0].id))
    await assertFails(dosen().doc(`${T}/log/${log}`).update({ catatan: 'ubah' }))
    await assertFails(dosen().doc(`${T}/log/${log}`).delete())
    await assertFails(dosen().doc(T).delete())
  })
  test('antrean: analis hanya tiket yang didisposisikan kepadanya; mahasiswa tanpa filter ditolak', async () => {
    await ke('2.2', { analisUid: 'mhs2' })
    await assertSucceeds(mhs2().collectionGroup('tiket').where('analisUid', '==', 'mhs2').get())
    await assertFails(mhs1().collectionGroup('tiket').get())
    await assertSucceeds(dosen().collectionGroup('tiket').where('posisi', '==', 'koordinator').get())
  })
  test('kunci aset dan penomoran', async () => {
    const kunci = (db) => { const b = db.batch(); b.set(db.doc('satker/s1/asetKunci/a1'), { tiketId: 't1', nomor: 'x' }); return b.commit() }
    await assertSucceeds(kunci(mhs1()))
    await assertFails(kunci(mhs1())) // sudah terkunci
    await assertFails(mhs1().doc('satker/s1/asetKunci/a1').delete()) // tiket belum berakhir
    await assertSucceeds(mhs1().doc('satker/s1/penomoran/pengelolaan-2027').set({ n: 1 }))
    await assertFails(mhs1().doc('satker/s1/penomoran/pengelolaan-2027').update({ n: 3 }))
    await assertSucceeds(mhs1().doc('satker/s1/penomoran/pengelolaan-2027').update({ n: 2 }))
    await assertFails(mhs1().doc('kelas/k1/penugasan/mhs1').set({ peran: ['analis_kpknl'], satkerTugas: ['s2'] }))
  })
})

describe('pengelolaan tiga tahap (R4b)', () => {
  const T = 'satker/s1/tiket/t1'
  beforeEach(() => env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    await db.doc('satker/s1').update({ kpbUids: ['mhs1'] })
    await db.doc(T).set({ modul: 'pengelolaan', jenis: 'sewa', status: '3.1', posisi: 'operator', asetIds: ['a1'], dibuatOleh: 'apip1', logTerakhir: 'l0', data: {}, keputusan: { nomorSK: 'S-1', tanggal: '2027-01-02' }, tindakLanjut: {} })
  }))
  function pindah(db, uid, dari, ke, { catatan = 'catatan', extra = {} } = {}) {
    const l = db.collection(`${T}/log`).doc()
    const b = db.batch()
    b.update(db.doc(T), { status: ke, logTerakhir: l.id, statusSejak: FieldValue.serverTimestamp(), ...extra })
    b.set(l, { aksi: 'a', dari, ke, peran: 'p', uid, nama: uid, catatan, waktu: FieldValue.serverTimestamp() })
    return b.commit()
  }
  test('satker mengisi tindak lanjut pada 3.1, tetapi tidak dapat mengubah keputusan atau mengisi di status lain', async () => {
    await assertSucceeds(apip1().doc(T).update({ 'tindakLanjut.perjanjian': { selesai: true, nomor: 'P-1' } }))
    await assertFails(apip1().doc(T).update({ 'keputusan.nomorSK': 'palsu' }))
    await assertFails(mhs2().doc(T).update({ 'tindakLanjut.perjanjian': { selesai: true } }))
    await env.withSecurityRulesDisabled((c) => c.firestore().doc(T).update({ status: '3.2' }))
    await assertFails(apip1().doc(T).update({ 'tindakLanjut.perjanjian': { selesai: false } }))
  })
  test('ralat SK (3.1 → 3.1) hanya koordinator, dengan log dan catatan', async () => {
    await assertFails(pindah(mhs1(), 'mhs1', '3.1', '3.1', { extra: { keputusan: { nomorSK: 'S-2' } } }))
    await assertFails(pindah(dosen(), 'dosen', '3.1', '3.1', { catatan: '', extra: { keputusan: { nomorSK: 'S-2' } } }))
    await assertSucceeds(pindah(dosen(), 'dosen', '3.1', '3.1', { extra: { keputusan: { nomorSK: 'S-2' } } }))
  })
  test('operator melapor tindak lanjut; hanya KPB yang menutup tiket', async () => {
    await assertSucceeds(pindah(apip1(), 'apip1', '3.1', '3.2'))
    await assertFails(pindah(apip1(), 'apip1', '3.2', '9.1')) // apip1 bukan KPB yang ditunjuk
    await assertSucceeds(pindah(mhs1(), 'mhs1', '3.2', '9.1'))
  })
  test('SK: diterbitkan dosen; satker hanya merekam SK lama; tidak dapat diubah/dihapus satker', async () => {
    const sk = { nomor: 'S-9', tanggal: '2026-05-01', jenis: 'sewa', asetIds: ['a1'] }
    await assertFails(mhs1().doc('satker/s1/sk/x').set({ ...sk, lama: false, dibuatOleh: 'mhs1' }))
    await assertFails(mhs1().doc('satker/s1/sk/x').set({ ...sk, lama: true, tiketId: 't1', dibuatOleh: 'mhs1' }))
    await assertSucceeds(mhs1().doc('satker/s1/sk/lama1').set({ ...sk, lama: true, dibuatOleh: 'mhs1' }))
    await assertSucceeds(dosen().doc('satker/s1/sk/baru1').set({ ...sk, lama: false, tiketId: 't1' }))
    await assertFails(mhs1().doc('satker/s1/sk/lama1').update({ nomor: 'ubah' }))
    await assertFails(mhs1().doc('satker/s1/sk/lama1').delete())
    await assertSucceeds(dosen().doc('satker/s1/sk/baru1').update({ nomor: 'S-9A' }))
    await assertFails(mhs2().doc('satker/s1/sk/baru1').get())
    await assertSucceeds(mhs1().doc('satker/s1/sk/baru1').get())
  })
})

describe('laporan wasdal periodik (R4c)', () => {
  const TS = firebase.firestore.Timestamp
  const jam = 3600 * 1000
  const periode = (generateMs, batasMs) => ({ nama: 'Smt I', generateAt: TS.fromMillis(generateMs), batasAt: TS.fromMillis(batasMs) })
  const ts = FieldValue.serverTimestamp
  const lap = (extra = {}) => ({ periodeId: 'p1', kelasId: 'k1', status: 'draft', manual: {}, isian: {}, ...extra })

  test('periode hanya ditulis dosen; manual hanya sebelum tanggal generate', async () => {
    await assertFails(mhs1().doc('kelas/k1/periodeWasdal/p1').set(periode(Date.now() + jam, Date.now() + 2 * jam)))
    await assertSucceeds(dosen().doc('kelas/k1/periodeWasdal/p1').set(periode(Date.now() + jam, Date.now() + 2 * jam)))
    await assertSucceeds(mhs1().doc('satker/s1/laporanWasdal/p1').set(lap({ manual: { a1: { jenis: ['LAINNYA'] } } })))
    await assertFails(mhs1().doc('satker/s1/laporanWasdal/p1').update({ otomatis: {}, digenerate: ts() })) // belum waktunya generate
    // pindahkan tanggal generate ke masa lalu
    await dosen().doc('kelas/k1/periodeWasdal/p1').set(periode(Date.now() - jam, Date.now() + jam))
    await assertFails(mhs1().doc('satker/s1/laporanWasdal/p1').update({ 'manual.a2': { jenis: ['LAINNYA'] } }))
    await assertSucceeds(mhs1().doc('satker/s1/laporanWasdal/p1').update({ 'manual.a1': FieldValue.delete() }))
    await assertFails(mhs1().doc('satker/s1/laporanWasdal/p1').update({ otomatis: {}, digenerate: TS.fromMillis(0) }))
    await assertSucceeds(mhs1().doc('satker/s1/laporanWasdal/p1').update({ otomatis: { a1: { jenis: ['RB_AKTIF'] } }, digenerate: ts() }))
    await assertFails(mhs1().doc('satker/s1/laporanWasdal/p1').update({ otomatis: {}, digenerate: ts() })) // generate sekali
    await assertFails(mhs2().doc('satker/s1/laporanWasdal/p1').get())
    await assertFails(mhs1().doc('satker/s1/laporanWasdal/p1').delete())
  })

  test('ketepatan waktu kirim memakai waktu server; dosen mengembalikan/menerima', async () => {
    await env.withSecurityRulesDisabled((c) => Promise.all([
      c.firestore().doc('kelas/k1/periodeWasdal/p1').set(periode(Date.now() - 2 * jam, Date.now() - jam)), // batas lewat
      c.firestore().doc('satker/s1/laporanWasdal/p1').set(lap({ otomatis: {} })),
    ]))
    const r = mhs1().doc('satker/s1/laporanWasdal/p1')
    await assertFails(r.update({ status: 'dikirim', dikirimPada: ts(), tepatWaktu: true })) // palsu
    await assertFails(r.update({ status: 'dikirim', dikirimPada: TS.fromMillis(0), tepatWaktu: false }))
    await assertFails(r.update({ status: 'diterima' }))
    await assertSucceeds(r.update({ status: 'dikirim', dikirimPada: ts(), tepatWaktu: false }))
    await assertFails(r.update({ isian: { a1: {} } })) // terkunci setelah kirim
    await assertFails(mhs1().doc('satker/s1/laporanWasdal/p1').update({ status: 'diterima' }))
    await assertFails(dosen().doc('satker/s1/laporanWasdal/p1').update({ status: 'dikembalikan', isian: { a9: 1 } }))
    await assertSucceeds(dosen().doc('satker/s1/laporanWasdal/p1').update({ status: 'dikembalikan', catatanPB: 'lengkapi' }))
    await assertSucceeds(r.update({ isian: { a1: { administrasi: 'sudah' } } }))
    await assertFails(r.update({ tepatWaktu: true })) // tidak dapat diubah tanpa kirim ulang
  })

  test('penertiban dan pemantauan', async () => {
    const p = mhs1().doc('satker/s1/penertiban/x1')
    await assertFails(p.set({ asetId: 'a1', status: 'selesai' }))
    await assertSucceeds(p.set({ asetId: 'a1', jenisTemuan: ['RB_AKTIF'], status: 'terbuka' }))
    await assertFails(p.update({ asetId: 'a2' }))
    await assertSucceeds(p.update({ status: 'selesai', bentuk: 'penghapusan' }))
    await assertFails(p.update({ status: 'proses' })) // selesai final
    await assertFails(p.delete())
    await assertFails(mhs2().doc('satker/s1/penertiban/x1').get())
    await assertFails(mhs1().doc('satker/s1/pemantauan/m1').set({ judul: 'x' }))
    await assertSucceeds(dosen().doc('satker/s1/pemantauan/m1').set({ judul: 'x', status: 'berjalan' }))
    await assertSucceeds(mhs1().doc('satker/s1/pemantauan/m1').get())
  })
})

describe('foto utama aset (R4c)', () => {
  test('hanya thumbnail JPEG kecil + id lampiran', async () => {
    const r = mhs1().doc('satker/s1/aset/a1')
    await assertSucceeds(r.update({ foto: { lampiranId: 'l1', thumb: 'data:image/jpeg;base64,AAAA' } }))
    await assertSucceeds(r.update({ foto: null }))
    await assertFails(r.update({ foto: { lampiranId: 'l1', thumb: 'data:image/jpeg;base64,' + 'A'.repeat(40_000) } }))
    await assertFails(r.update({ foto: { lampiranId: 'l1', thumb: 'https://contoh.test/a.jpg' } }))
    await assertFails(r.update({ foto: { lampiranId: 'l1', thumb: 'data:image/jpeg;base64,AA', lain: 1 } }))
    await assertFails(mhs2().doc('satker/s1/aset/a1').update({ foto: null }))
  })
})

describe('R5a: BMN idle, asuransi, evaluasi kinerja', () => {
  test('BMN idle: transisi per pihak; penyerahan wajib berpasangan transaksi', async () => {
    await assertFails(mhs1().doc('satker/s1/idle/i1').set({ asetId: 'a1', status: 'identifikasi' }))
    await assertFails(dosen().doc('satker/s1/idle/i1').set({ asetId: 'a1', status: 'ditetapkan' }))
    await assertSucceeds(dosen().doc('satker/s1/idle/i1').set({ asetId: 'a1', status: 'identifikasi' }))
    await assertFails(mhs1().doc('satker/s1/idle/i1').update({ status: 'klarifikasi' }))
    await assertSucceeds(dosen().doc('satker/s1/idle/i1').update({ status: 'klarifikasi', klarifikasi: { nomor: 'S-1' } }))
    await assertFails(dosen().doc('satker/s1/idle/i1').update({ status: 'dijawab' }))
    await assertFails(mhs1().doc('satker/s1/idle/i1').update({ status: 'dijawab', asetId: 'a9' }))
    await assertSucceeds(mhs1().doc('satker/s1/idle/i1').update({ status: 'dijawab', jawaban: { pilihan: 'tidak_digunakan' } }))
    await assertSucceeds(dosen().doc('satker/s1/idle/i1').update({ status: 'ditetapkan', penetapan: { nomor: 'K-1' } }))
    await assertFails(mhs1().doc('satker/s1/idle/i1').update({ status: 'diserahkan', trxId: 't1' })) // t1 bukan penyerahan
    await assertFails(mhs2().doc('satker/s1/idle/i1').get())
    await assertFails(mhs1().doc('satker/s1/idle/i1').delete())
  })

  test('asuransi: satker menyusun & mengajukan; dosen memutus', async () => {
    const r = mhs1().doc('satker/s1/asuransi/2027')
    await assertFails(r.set({ status: 'diajukan', baris: [] }))
    await assertSucceeds(r.set({ status: 'draft', baris: [] }))
    await assertFails(r.update({ telaah: { catatan: 'ok' } }))
    await assertSucceeds(r.update({ status: 'diajukan' }))
    await assertFails(r.update({ baris: [{ asetId: 'a1' }] }))
    await assertFails(dosen().doc('satker/s1/asuransi/2027').update({ status: 'disetujui', baris: [{ asetId: 'x' }] }))
    await assertSucceeds(dosen().doc('satker/s1/asuransi/2027').update({ status: 'dikembalikan', telaah: { catatan: 'Lengkapi profil risiko' } }))
    await assertSucceeds(r.update({ status: 'draft', baris: [{ asetId: 'a1' }] }))
  })

  test('evaluasi kinerja: tim menyusun; satker hanya tindak lanjut saat laporan', async () => {
    await assertFails(mhs1().doc('satker/s1/evaluasi/e1').set({ status: 'draft' }))
    await assertSucceeds(dosen().doc('satker/s1/evaluasi/e1').set({ status: 'draft', simpulan: '' }))
    await assertFails(mhs1().doc('satker/s1/evaluasi/e1').update({ monitoring: [{ triwulan: 'I' }] }))
    await assertSucceeds(dosen().doc('satker/s1/evaluasi/e1').update({ status: 'laporan', simpulan: 'Cukup optimal' }))
    await assertFails(mhs1().doc('satker/s1/evaluasi/e1').update({ simpulan: 'Optimal' }))
    await assertSucceeds(mhs1().doc('satker/s1/evaluasi/e1').update({ monitoring: [{ triwulan: 'I', realisasi: 'Dipakai 6 jam/hari' }] }))
    await assertSucceeds(dosen().doc('satker/s1/evaluasi/e1').update({ status: 'selesai' }))
    await assertFails(dosen().doc('satker/s1/evaluasi/e1').update({ simpulan: 'x' }))
  })
})

describe('R5b: RKBMN berjenjang, penelitian KPKNL, SBSK eksisting', () => {
  const R = 'satker/s1/rkbmn/2027-pengadaan'
  beforeEach(() => env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    await db.doc('users/es1').set({ nama: 'Es1', role: 'kpb', satkerId: 's2', kelasId: 'k1' })
    await db.doc('users/pb1').set({ nama: 'PB', role: 'kpb', satkerId: 's2', kelasId: 'k1' })
    await db.doc('kelas/k1/penugasan/es1').set({ eselon1: ['s1'] })
    await db.doc('kelas/k1/penugasan/pb1').set({ penggunaBarang: ['s1'] })
    await db.doc('kelas/k1/penugasan/mhs2').set({ peran: ['analis_kpknl'], satkerTugas: ['s1'] })
    await db.doc(R).set({ status: 'verif_es1', baris: [{ id: 'b1', usulan: 2 }], reviuApip: { catatan: 'ok' } })
  }))
  const es1 = () => env.authenticatedContext('es1').firestore()
  const pb1 = () => env.authenticatedContext('pb1').firestore()

  test('Eselon I dan Pengguna Barang hanya pada tahapnya, hanya field verifikasi miliknya', async () => {
    await assertSucceeds(es1().doc(R).get())
    await assertSucceeds(es1().doc('satker/s1').get())
    await assertFails(es1().doc('satker/s1/aset/a1').get())
    await assertFails(pb1().doc(R).update({ status: 'verif_pb', verifikasi: { es1: { hasil: 'lolos' } } }))
    await assertFails(es1().doc(R).update({ status: 'diajukan', verifikasi: { es1: { hasil: 'lolos' } } }))
    await assertFails(es1().doc(R).update({ status: 'verif_pb', verifikasi: { pb: { hasil: 'lolos' } } }))
    await assertFails(es1().doc(R).update({ status: 'verif_pb', verifikasi: { es1: { hasil: 'lolos' } }, baris: [] }))
    await assertSucceeds(es1().doc(R).update({ status: 'verif_pb', verifikasi: { es1: { hasil: 'lolos' } } }))
    await assertFails(es1().doc(R).update({ status: 'dikembalikan', verifikasi: { es1: { hasil: 'dikembalikan' } } }))
    await assertFails(pb1().doc(R).update({ status: 'diajukan', verifikasi: { es1: { hasil: 'x' }, pb: { hasil: 'lolos' } } }))
    await assertSucceeds(pb1().doc(R).update({ status: 'diajukan', verifikasi: { es1: { hasil: 'lolos' }, pb: { hasil: 'lolos' } } }))
    await assertFails(pb1().doc(R).update({ status: 'disetujui' }))
  })

  test('analis KPKNL meneliti dokumen yang diajukan, tidak dapat memutus', async () => {
    await assertFails(mhs2().doc(R).update({ penelitian: { simpulan: 'x' } })) // belum diajukan
    await env.withSecurityRulesDisabled((c) => c.firestore().doc(R).update({ status: 'diajukan' }))
    await assertSucceeds(mhs2().doc(R).update({ penelitian: { simpulan: 'Layak', rekomendasi: { b1: { status: 'setuju' } } } }))
    await assertFails(mhs2().doc(R).update({ status: 'disetujui' }))
    await assertFails(mhs2().doc(R).update({ baris: [] }))
    await assertFails(mhs1().doc(R).update({ penelitian: { simpulan: 'diri sendiri' } }))
  })

  test('SBSK eksisting: satker menulis, verifikator membaca', async () => {
    await assertSucceeds(mhs1().doc('satker/s1/sbskEksisting/2027').set({ dasar: { 'laptop-pegawai': 6 } }))
    await assertSucceeds(es1().doc('satker/s1/sbskEksisting/2027').get())
    await assertFails(es1().doc('satker/s1/sbskEksisting/2027').set({ dasar: {} }))
    await assertSucceeds(mhs2().doc('satker/s1/sbskEksisting/2027').get())
    await assertFails(mhs2().doc('satker/s1/sbskEksisting/2027').set({ dasar: {} }))
    await assertFails(mhs1().doc('satker/s2/sbskEksisting/2027').get())
  })
})

describe('R5c: inventarisasi payung, konsolidasi wasdal berjenjang', () => {
  beforeEach(() => env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    await db.doc('users/es1').set({ nama: 'Es1', role: 'kpb', satkerId: 's2', kelasId: 'k1' })
    await db.doc('kelas/k1/penugasan/es1').set({ eselon1: ['s1'] })
    await db.doc('satker/s1/laporanWasdal/pw1').set({ status: 'dikirim', periodeId: 'pw1' })
    await db.doc('satker/s1/inventarisasi/v1').set({ payungId: 'P1', batas: '2026-03-31', status: 'berjalan', hasil: {} })
  }))
  const es1 = () => env.authenticatedContext('es1').firestore()
  const K = 'kelas/k1/konsolidasiWasdal'

  test('payung: hanya dosen menulis; sesi turunan tidak dapat dilepas atau dihapus satker', async () => {
    await assertFails(mhs1().doc('kelas/k1/inventarisasiPayung/P1').set({ status: 'draft' }))
    await assertSucceeds(dosen().doc('kelas/k1/inventarisasiPayung/P1').set({ status: 'draft' }))
    await assertSucceeds(mhs1().doc('kelas/k1/inventarisasiPayung/P1').get())
    await assertFails(mhs1().doc('satker/s1/inventarisasi/v2').set({ payungId: 'P1', status: 'berjalan' }))
    await assertSucceeds(mhs1().doc('satker/s1/inventarisasi/v2').set({ jenis: 'sensus', status: 'berjalan' }))
    await assertSucceeds(mhs1().doc('satker/s1/inventarisasi/v1').update({ hasil: { a1: { ditemukan: true } }, status: 'selesai' }))
    await assertFails(mhs1().doc('satker/s1/inventarisasi/v1').update({ batas: '2026-12-31' }))
    await assertFails(mhs1().doc('satker/s1/inventarisasi/v1').delete())
    await assertSucceeds(mhs1().doc('satker/s1/inventarisasi/v2').delete())
    await assertSucceeds(dosen().collectionGroup('inventarisasi').where('payungId', '==', 'P1').get())
    await assertFails(mhs1().collectionGroup('inventarisasi').where('payungId', '==', 'P1').get())
  })

  test('konsolidasi: Eselon I hanya satker binaan; jenjang Pengelola berurutan; tidak dapat diubah', async () => {
    await assertSucceeds(es1().doc('satker/s1/laporanWasdal/pw1').get())
    await assertFails(es1().doc('satker/s2/laporanWasdal/pw1').get())
    await assertFails(es1().doc(`${K}/pw1-eselon1-es1`).set({ periodeId: 'pw1', tingkat: 'eselon1', uid: 'es1', satkerIds: ['s1', 's2'] }))
    await assertFails(es1().doc(`${K}/pw1-pengguna_barang`).set({ periodeId: 'pw1', tingkat: 'pengguna_barang', uid: 'es1', satkerIds: ['s1'] }))
    await assertSucceeds(es1().doc(`${K}/pw1-eselon1-es1`).set({ periodeId: 'pw1', tingkat: 'eselon1', uid: 'es1', satkerIds: ['s1'] }))
    await assertFails(es1().doc(`${K}/pw1-eselon1-es1`).update({ catatan: 'ubah' }))
    await assertFails(mhs1().doc(`${K}/pw1-eselon1-es1`).get())
    await assertFails(dosen().doc(`${K}/pw1-kanwil`).set({ periodeId: 'pw1', tingkat: 'kanwil', uid: 'dosen' }))
    await assertSucceeds(dosen().doc(`${K}/pw1-pengguna_barang`).set({ periodeId: 'pw1', tingkat: 'pengguna_barang', uid: 'dosen' }))
    await assertFails(dosen().doc(`${K}/pw1-direktorat`).set({ periodeId: 'pw1', tingkat: 'direktorat', uid: 'dosen' }))
    await assertSucceeds(dosen().doc(`${K}/pw1-kanwil`).set({ periodeId: 'pw1', tingkat: 'kanwil', uid: 'dosen' }))
    await assertSucceeds(dosen().doc(`${K}/pw1-direktorat`).set({ periodeId: 'pw1', tingkat: 'direktorat', uid: 'dosen' }))
    await assertFails(dosen().doc(`${K}/pw1-direktorat`).update({ catatan: 'x' }))
  })
})

describe('Cek kesiapan: kueri daftar cek lolos rules terbaru', () => {
  test('dosen menjalankan semua kueri DAFTAR_CEK tanpa ditolak', async () => {
    const db = dosen()
    for (const c of DAFTAR_CEK) {
      let q
      if (c.tipe === 'doc') q = db.doc(c.path({ kelasId: 'k1' }).join('/'))
      else {
        q = c.tipe === 'group' ? db.collectionGroup(c.koleksi) : db.collection(c.path({ kelasId: 'k1' }).join('/'))
        if (c.filter) q = q.where(...c.filter)
        q = q.limit(1)
      }
      await assertSucceeds(q.get()).catch((e) => { throw new Error(`${c.id}: ${e.message}`) })
    }
  })
  test('mahasiswa: kueri analis atas uid sendiri lolos, uid orang lain ditolak', async () => {
    await assertSucceeds(mhs1().collectionGroup('tiket').where('analisUid', '==', 'mhs1').get())
    await assertFails(mhs1().collectionGroup('tiket').where('analisUid', '==', 'mhs2').get())
  })
})
