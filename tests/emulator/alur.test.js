// Uji alur end-to-end: fungsi asli src/lib/db.js + firestore.rules, terhadap Auth & Firestore Emulator
// pada named database yang sama dengan produksi. Jalankan: npm run test:emulator
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

const PROJECT = 'demo-simantap'
const DB = 'siman'
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'
Object.assign(process.env, {
  VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_PROJECT_ID: PROJECT,
  VITE_FIRESTORE_DB: DB,
  VITE_USE_EMULATOR: 'true',
  VITE_FIRESTORE_EMULATOR_HOST: FS,
  VITE_AUTH_EMULATOR_HOST: AUTH,
})

const { app, auth, db } = await import('../../src/lib/firebase.js')
const { deleteApp } = await import('firebase/app')
const lib = await import('../../src/lib/db.js')
const { JENIS_TRANSAKSI, REFERENSI_DEFAULT, hitungLBKP, saldoDariAset } = await import('../../src/lib/bmn.js')
const { templatSkenario, nilaiSkenario } = await import('../../src/lib/penilaian.js')
const { lbkpPersediaan, nilaiPersediaan, selisihOpname } = await import('../../src/lib/persediaan.js')
const { createUserWithEmailAndPassword, signInWithEmailAndPassword } = await import('firebase/auth')
const { collection, collectionGroup, doc, getDoc, getDocs, query, setLogLevel, where } = await import('firebase/firestore')
setLogLevel('silent')

const SANDI = 'rahasia123'
const uid = {}

/** Daftar seperti halaman masuk: akun Auth + profil users/{uid} (role kpb). */
async function daftar(kunci, nama) {
  const email = `${kunci}@contoh.test`
  const u = (await createUserWithEmailAndPassword(auth, email, SANDI)).user
  await lib.buatProfil(u.uid, { nama, nim: kunci, email })
  uid[kunci] = u.uid
}
const masuk = (kunci) => signInWithEmailAndPassword(auth, `${kunci}@contoh.test`, SANDI)

/** Setara "ubah role di Firebase Console" (melewati rules dengan token owner emulator). */
async function jadikanDosen(u) {
  const r = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/${DB}/documents/users/${u}?updateMask.fieldPaths=role`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { role: { stringValue: 'pengelola' } } }),
  })
  assert.equal(r.status, 200, await r.text())
}

const ambil = async (...p) => (await getDocs(collection(db, ...p))).docs.map((d) => ({ id: d.id, ...d.data() }))
const ditolak = (p) => assert.rejects(p, (e) => e.code === 'permission-denied')

function cekLBKP(aset, transaksi) {
  const lbkp = hitungLBKP(transaksi, '2000-01-01', '2099-12-31')
  const dariAset = saldoDariAset(aset)
  for (const r of lbkp) assert.equal(r.saldoAkhir, dariAset[r.akun] || 0, `LBKP ${r.akun} ≠ saldo aset`)
}

let s1, s2, aset

before(async () => {
  await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/${DB}/documents`, { method: 'DELETE' })
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' })
})

after(() => deleteApp(app)) // tutup koneksi agar proses uji selesai

describe('alur SIMANTAP end-to-end', () => {
  test('pendaftaran: dosen, dua mahasiswa satker 1 (satu APIP), satu mahasiswa satker 2', async () => {
    await daftar('dosen', 'Dr. Dosen')
    await jadikanDosen(uid.dosen)
    await daftar('mhs1', 'Mahasiswa Satu')
    await daftar('apip1', 'Mahasiswa APIP')
    await daftar('mhs2', 'Mahasiswa Dua')
    await masuk('mhs1')
    const p = (await getDoc(doc(db, 'users', uid.mhs1))).data()
    assert.equal(p.role, 'kpb')
  })

  test('dosen membuat kelas, satker, dan menempatkan mahasiswa', async () => {
    await masuk('dosen')
    const k = await lib.buatKelas({ nama: 'ASP 2A', mk: 'Manajemen BMN', tahunAkademik: '2025/2026', semester: 'Genap' }, uid.dosen)
    s1 = { id: (await lib.buatSatker({ kelasId: k.id, kode: '023.SIM.01', nama: 'Satker 1' })).id, kelasId: k.id }
    s2 = { id: (await lib.buatSatker({ kelasId: k.id, kode: '023.SIM.02', nama: 'Satker 2' })).id, kelasId: k.id }
    const m1 = await lib.cariUserByEmail('MHS1@contoh.test ')
    assert.equal(m1?.id, uid.mhs1)
    await lib.tambahAnggota(s1, m1)
    await lib.tambahAnggota(s1, await lib.cariUserByEmail('apip1@contoh.test'), { apip: true })
    await lib.tambahAnggota(s2, await lib.cariUserByEmail('mhs2@contoh.test'))
    const sat = (await getDoc(doc(db, 'satker', s1.id))).data()
    assert.deepEqual(sat.anggota, [uid.mhs1, uid.apip1])
    assert.deepEqual(sat.apipUids, [uid.apip1])
  })

  test('mahasiswa mengisi data contoh; LBKP cocok dengan Daftar Barang', async () => {
    await masuk('mhs1')
    assert.equal((await getDoc(doc(db, 'users', uid.mhs1))).data().satkerId, s1.id)
    await lib.isiDataContoh(s1.id, uid.mhs1, REFERENSI_DEFAULT)
    aset = await ambil('satker', s1.id, 'aset')
    const trx = await ambil('satker', s1.id, 'transaksi')
    assert.equal(aset.length, 12)
    assert.equal(trx.length, 12)
    assert.ok(trx.every((t) => t.dibuatOleh === uid.mhs1 && t.asetId))
    cekLBKP(aset, trx)
  })

  test('mahasiswa membukukan pembelian dan reklasifikasi rusak berat', async () => {
    await lib.catatTransaksi({
      satkerId: s1.id, asetId: null, uid: uid.mhs1,
      input: { jenis: 'pembelian', tanggal: '2026-03-01', kodeBarang: '3.10.01.02.002', nup: 3, nilai: 15_000_000, merk: 'Laptop baru', lokasiRuang: 'R. Prodi', dokumen: { jenis: 'BAST', nomor: 'BAST-01' } },
    })
    const ac = aset.find((a) => a.kodeBarang === '3.05.02.06.002')
    await lib.catatTransaksi({ satkerId: s1.id, asetId: ac.id, uid: uid.mhs1, input: { jenis: 'reklasifikasi_rusak_berat', tanggal: '2026-03-02', dokumen: { jenis: 'Berita Acara Inventarisasi', nomor: 'BA-01' } } })
    aset = await ambil('satker', s1.id, 'aset')
    assert.equal(aset.length, 13)
    assert.equal(aset.find((a) => a.id === ac.id).status, 'rusak_berat')
    cekLBKP(aset, await ambil('satker', s1.id, 'transaksi'))
  })

  test('atribut non-nilai dapat diubah; nilai hanya lewat transaksi', async () => {
    const a = aset[0]
    await lib.ubahAtributAset(s1.id, a.id, { lokasiRuang: 'Gedung C' })
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'aset', a.id))).data().lokasiRuang, 'Gedung C')
    await assert.rejects(lib.ubahAtributAset(s1.id, a.id, { nilai: 1 }), /hanya dapat diubah melalui transaksi/)
    // Melewati pengecekan klien (mis. lewat konsol browser) tetap ditolak server
    const { updateDoc } = await import('firebase/firestore')
    await ditolak(updateDoc(doc(db, 'satker', s1.id, 'aset', a.id), { nilai: 1 }))
    await ditolak(updateDoc(doc(db, 'satker', s1.id, 'aset', a.id), { status: 'dihapus' }))
  })

  test('mahasiswa satker lain tidak dapat melihat atau menulis data satker 1', async () => {
    await masuk('mhs2')
    await ditolak(getDocs(collection(db, 'satker', s1.id, 'aset')))
    await ditolak(getDoc(doc(db, 'satker', s1.id)))
    await ditolak(lib.ubahAtributAset(s1.id, aset[0].id, { lokasiRuang: 'X' }))
    await ditolak(lib.catatTransaksi({ satkerId: s1.id, asetId: aset[0].id, uid: uid.mhs2, input: { jenis: 'koreksi_kondisi', tanggal: '2026-03-03', kondisiBaru: 'RR', dokumen: { jenis: 'BAST', nomor: 'X' } } }))
  })

  test('RKBMN: KPB → reviu APIP → Pengelola Barang menetapkan hasil penelaahan', async () => {
    const id = lib.rkbmnId(2027, 'pengadaan')
    await masuk('mhs1')
    await lib.simpanRKBMN(s1.id, id, { tahun: 2027, jenis: 'pengadaan', baris: [{ uraian: 'Laptop', usulan: 2 }], status: 'draft' })
    await lib.simpanRKBMN(s1.id, id, { status: 'reviu_apip' })
    await ditolak(lib.simpanRKBMN(s1.id, id, { status: 'diajukan' }))

    await masuk('apip1')
    await ditolak(lib.simpanRKBMN(s1.id, id, { status: 'diajukan', reviuApip: { oleh: uid.apip1, catatan: 'Sesuai' } }))
    let dok = { id, ...(await getDoc(doc(db, 'satker', s1.id, 'rkbmn', id))).data() }
    await lib.aksiRKBMN({ satkerId: s1.id, dok, kode: 'apip_lolos', catatan: 'Sesuai', nama: 'APIP' })

    // Eselon I & Pengguna Barang diperankan dosen (tanpa penugasan mahasiswa)
    await masuk('dosen')
    dok = { id, ...(await getDoc(doc(db, 'satker', s1.id, 'rkbmn', id))).data() }
    await lib.aksiRKBMN({ satkerId: s1.id, dok, kode: 'es1_lolos', nama: 'Dosen' })
    dok = { id, ...(await getDoc(doc(db, 'satker', s1.id, 'rkbmn', id))).data() }
    await lib.aksiRKBMN({ satkerId: s1.id, dok, kode: 'pb_lolos', nama: 'Dosen' })

    await masuk('dosen')
    const antre = await getDocs(query(collectionGroup(db, 'rkbmn'), where('status', '==', 'diajukan')))
    assert.deepEqual(antre.docs.map((d) => [d.ref.parent.parent.id, d.id]), [[s1.id, id]])
    await lib.simpanRKBMN(s1.id, id, { status: 'disetujui', telaah: { oleh: uid.dosen } })

    await masuk('mhs1')
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'rkbmn', id))).data().status, 'disetujui')
    await ditolak(lib.simpanRKBMN(s1.id, id, { status: 'draft' }))
  })

  test('usulan penghapusan disetujui → transaksi penghapusan dibukukan otomatis', async () => {
    await masuk('mhs1')
    const ac = aset.find((a) => a.kodeBarang === '3.05.02.06.002')
    const data = { jenis: 'penghapusan', namaJenis: 'Penghapusan', asetIds: [ac.id], alasan: 'Rusak berat' }
    const ref = await lib.ajukanUsulan(s1.id, data, uid.mhs1)
    await ditolak(lib.tolakUsulan({ satkerId: s1.id, usulanId: ref.id, uid: uid.mhs1 }))

    await masuk('dosen')
    const antre = await getDocs(query(collectionGroup(db, 'usulan'), where('status', '==', 'diajukan')))
    assert.equal(antre.size, 1)
    const u = { id: antre.docs[0].id, ...antre.docs[0].data() }
    await lib.setujuiUsulan({ satkerId: s1.id, usulan: u, nomorSK: 'S-01/PB/2026', uid: uid.dosen, ref: REFERENSI_DEFAULT })

    await masuk('mhs1')
    const asetBaru = (await getDoc(doc(db, 'satker', s1.id, 'aset', ac.id))).data()
    assert.equal(asetBaru.status, 'dihapus')
    const trx = await ambil('satker', s1.id, 'transaksi')
    const hapus = trx.find((t) => t.jenis === 'penghapusan')
    assert.equal(hapus?.dibuatOleh, uid.dosen)
    assert.equal(hapus?.dokumen.nomor, 'S-01/PB/2026')
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'usulan', u.id))).data().status, 'disetujui')
    cekLBKP(await ambil('satker', s1.id, 'aset'), trx)
  })

  test('usulan sewa disetujui → aset dimanfaatkan dan PNBP tercatat', async () => {
    const gedung = aset.find((a) => a.kodeBarang === '4.01.01.01.001')
    const data = { jenis: 'sewa', namaJenis: 'Sewa', asetIds: [gedung.id], mitra: 'Koperasi', durasiBulan: 12, nilaiSewa: 35_000_000 }
    const ref = await lib.ajukanUsulan(s1.id, data, uid.mhs1)
    await masuk('dosen')
    await lib.setujuiUsulan({ satkerId: s1.id, usulan: { id: ref.id, ...data }, nomorSK: 'S-02/PB/2026', uid: uid.dosen, ref: REFERENSI_DEFAULT })
    await masuk('mhs1')
    const g = (await getDoc(doc(db, 'satker', s1.id, 'aset', gedung.id))).data()
    assert.equal(g.statusPenggunaan, 'dimanfaatkan')
    assert.equal(g.pemanfaatan.mitra, 'Koperasi')
    const pnbp = await ambil('satker', s1.id, 'pnbp')
    assert.equal(pnbp.length, 1)
    assert.equal(pnbp[0].nilai, 35_000_000)
  })

  test('inventarisasi: anggota membuat dan menyimpan sesi', async () => {
    const r = await lib.buatInventarisasi(s1.id, { jenis: 'sensus', tanggal: '2026-06-30', hasil: {} })
    await lib.simpanInventarisasi(s1.id, r.id, { hasil: { [aset[0].id]: { ditemukan: true, kondisi: 'B' } }, status: 'selesai' })
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'inventarisasi', r.id))).data().status, 'selesai')
  })

  test('inventarisasi payung: dosen menurunkan ke satker, satker menyelesaikan, dosen menutup dengan laporan', async () => {
    await masuk('dosen')
    const draf = { judul: 'Sensus BMN 2026', jenis: 'sensus', tahun: 2026, nomorST: 'ST-9/2026', tim: [{ nama: 'Ketua', peran: 'ketua' }, { nama: 'Anggota', peran: 'anggota' }], satkerIds: [s1.id], mulai: '2026-06-01', batas: '2026-06-30' }
    const pid = await lib.simpanPayung(s1.kelasId, null, draf)
    let payung = { id: pid, ...(await getDoc(doc(db, 'kelas', s1.kelasId, 'inventarisasiPayung', pid))).data() }
    assert.equal(payung.nomor, 'INV-2026-001')
    await lib.turunkanPayung(s1.kelasId, payung)
    await masuk('mhs1')
    const sesi = (await ambil('satker', s1.id, 'inventarisasi')).find((x) => x.payungId === pid)
    assert.equal(sesi.status, 'berjalan')
    await ditolak(lib.simpanInventarisasi(s1.id, sesi.id, { batas: '2026-12-31' }))
    await lib.simpanInventarisasi(s1.id, sesi.id, { status: 'selesai', selesaiPada: '2026-06-20T01:00:00Z', ringkasan: { diperiksa: 3, ditemukan: 3, kondisiBerubah: 0, tidakDitemukan: 0 } })
    await masuk('dosen')
    payung = { id: pid, ...(await getDoc(doc(db, 'kelas', s1.kelasId, 'inventarisasiPayung', pid))).data() }
    const list = (await getDocs(query(collectionGroup(db, 'inventarisasi'), where('payungId', '==', pid)))).docs.map((d) => ({ id: d.id, satkerId: d.ref.parent.parent.id, ...d.data() }))
    const { rekapPayung } = await import('../../src/lib/inventarisasiPayung.js')
    const rk = rekapPayung(payung, list)
    assert.equal(rk.semuaSelesai, true)
    await lib.tutupPayung(s1.kelasId, payung, { nomor: 'LHI-1', tanggal: '2026-07-01' }, rk)
    assert.equal((await getDoc(doc(db, 'kelas', s1.kelasId, 'inventarisasiPayung', pid))).data().status, 'selesai')
    await masuk('mhs1')
  })

  test('jejak audit: transaksi tidak dapat diubah, bahkan oleh dosen', async () => {
    await masuk('dosen')
    const { updateDoc, deleteDoc } = await import('firebase/firestore')
    const t = (await ambil('satker', s1.id, 'transaksi'))[0]
    await ditolak(updateDoc(doc(db, 'satker', s1.id, 'transaksi', t.id), { efek: [] }))
    await ditolak(deleteDoc(doc(db, 'satker', s1.id, 'transaksi', t.id)))
  })
})

describe('skenario kasus: soal → jawaban mahasiswa → nilai otomatis → terbit', () => {
  const T = templatSkenario(2026)
  let skId

  test('dosen menerbitkan skenario dari templat', async () => {
    await masuk('dosen')
    const { kunci, ...data } = T
    skId = await lib.simpanSkenario(null, { ...data, kelasId: s1.kelasId, status: 'terbit' }, kunci, uid.dosen)
    assert.ok(skId)
  })

  test('mahasiswa melihat soal, tidak dapat membaca kunci, lalu membukukan jawaban', async () => {
    await masuk('mhs1')
    const q = await getDocs(query(collection(db, 'skenario'), where('kelasId', '==', s1.kelasId), where('status', 'in', ['terbit', 'ditutup'])))
    assert.deepEqual(q.docs.map((d) => d.id), [skId])
    assert.equal(q.docs[0].data().kunci, undefined)
    await ditolak(getDoc(doc(db, 'skenario', skId, 'kunci', 'jawaban')))

    for (const l of T.langkah) {
      const k = T.kunci[l.id]
      const asetNow = await ambil('satker', s1.id, 'aset')
      const input = { ...k, dokumen: { jenis: 'BAST', nomor: k.nomorDokumen } }
      if (JENIS_TRANSAKSI[k.jenis].kelompok === 'tambah') {
        input.nup = asetNow.filter((a) => a.kodeBarang === k.kodeBarang).length + 1
        await lib.catatTransaksi({ satkerId: s1.id, asetId: null, uid: uid.mhs1, input })
      } else {
        const a = asetNow.find((x) => x.kodeBarang === k.target.kodeBarang && x.nup === k.target.nup)
        await lib.catatTransaksi({ satkerId: s1.id, asetId: a.id, uid: uid.mhs1, input })
      }
    }
  })

  test('dosen menghitung nilai (semua langkah benar), menyimpan, dan menerbitkan', async () => {
    await masuk('dosen')
    const kunci = (await getDoc(doc(db, 'skenario', skId, 'kunci', 'jawaban'))).data().langkah
    const trx = await ambil('satker', s1.id, 'transaksi')
    const n = nilaiSkenario(T, kunci, trx, { manual: { r4: 75 }, skorWasdal: 80 })
    assert.ok(n.langkah.every((l) => l.skor === 1), JSON.stringify(n.langkah.map((l) => l.kriteria.filter((k) => !k.ok))))
    await lib.simpanNilai(skId, { [s1.id]: { ...n, manual: { r4: 75 }, terbit: false } }, uid.dosen)
    await masuk('mhs1')
    await ditolak(getDoc(doc(db, 'skenario', skId, 'nilai', s1.id))) // belum terbit
    await masuk('dosen')
    await lib.simpanNilai(skId, { [s1.id]: { terbit: true } }, uid.dosen)
  })

  test('mahasiswa membaca nilainya; satker lain tidak', async () => {
    await masuk('mhs1')
    const n = (await getDoc(doc(db, 'skenario', skId, 'nilai', s1.id))).data()
    assert.equal(n.total, 35 + 35 + 12 + 11.25)
    assert.equal(n.huruf, 'A')
    await masuk('mhs2')
    await ditolak(getDoc(doc(db, 'skenario', skId, 'nilai', s1.id)))
  })

  test('dosen menyalin skenario ke kelas lain (draf, kunci ikut, nilai tidak); mahasiswa tidak melihat draf', async () => {
    const { salinSkenario } = await import('../../src/lib/penilaian.js')
    await masuk('dosen')
    const k2 = (await lib.buatKelas({ nama: 'ASP 2B', mk: 'Manajemen BMN', tahunAkademik: '2026/2027', semester: 'Genap' }, uid.dosen)).id
    const asal = { id: skId, ...(await getDoc(doc(db, 'skenario', skId))).data() }
    const kunciAsal = (await getDoc(doc(db, 'skenario', skId, 'kunci', 'jawaban'))).data().langkah
    const h = salinSkenario(asal, kunciAsal, { kelasId: k2, geser: { dari: 2026, ke: 2027 } })
    const baru = await lib.simpanSkenario(null, h.data, h.kunci, uid.dosen)
    const sb = (await getDoc(doc(db, 'skenario', baru))).data()
    assert.equal(sb.status, 'draft'); assert.equal(sb.kelasId, k2); assert.equal(sb.disalinDari, skId)
    assert.equal((await getDoc(doc(db, 'skenario', baru, 'kunci', 'jawaban'))).data().langkah.l1.tanggal, '2027-03-15')
    assert.equal((await getDocs(collection(db, 'skenario', baru, 'nilai'))).size, 0)
    assert.equal((await getDocs(collection(db, 'skenario', skId, 'nilai'))).size, 1) // asal tidak berubah
    await masuk('mhs1')
    await ditolak(getDoc(doc(db, 'skenario', baru)))
  })
})

describe('persediaan: saldo awal → pemakaian FIFO → opname → LBKP persediaan', () => {
  test('alur persediaan', async () => {
    await masuk('mhs1')
    await lib.isiPersediaanContoh(s1.id, uid.mhs1)
    let barang = await ambil('satker', s1.id, 'persediaan')
    assert.equal(barang.length, 4)
    const kertas = barang.find((b) => b.nama.startsWith('Kertas'))
    const tahun = new Date().getFullYear()
    await lib.catatMutasiPersediaan({ satkerId: s1.id, barangId: kertas.id, uid: uid.mhs1, input: { jenis: 'pembelian', tanggal: `${tahun}-02-01`, qty: 10, hargaSatuan: 55_000, dokumen: { jenis: 'Kuitansi', nomor: 'KW-1' } } })
    await lib.catatMutasiPersediaan({ satkerId: s1.id, barangId: kertas.id, uid: uid.mhs1, input: { jenis: 'pemakaian', tanggal: `${tahun}-03-01`, qty: 45, dokumen: { jenis: 'Dokumen Lainnya', nomor: 'BPP-1' } } })
    await assert.rejects(lib.catatMutasiPersediaan({ satkerId: s1.id, barangId: kertas.id, uid: uid.mhs1, input: { jenis: 'pemakaian', tanggal: `${tahun}-03-02`, qty: 999, dokumen: { jenis: 'X', nomor: '1' } } }), /Saldo tidak cukup/)
    barang = await ambil('satker', s1.id, 'persediaan')
    const k2 = barang.find((b) => b.id === kertas.id)
    assert.equal(k2.saldoQty, 5)
    assert.deepEqual(k2.lapisan.map((l) => [l.qty, l.harga]), [[5, 55_000]]) // FIFO: 40 lama habis dulu

    const sel = selisihOpname(barang, { [kertas.id]: 4 }, { tanggal: `${tahun}-06-30`, dokumen: { jenis: 'Berita Acara Inventarisasi', nomor: 'BA-OP-1' } })
    for (const x of sel) await lib.catatMutasiPersediaan({ satkerId: s1.id, barangId: x.barangId, uid: uid.mhs1, input: x.input })
    barang = await ambil('satker', s1.id, 'persediaan')
    const mutasi = await ambil('satker', s1.id, 'mutasiPersediaan')
    const lbkp = lbkpPersediaan(barang, mutasi, `${tahun}-01-01`, `${tahun}-12-31`)
    assert.equal(lbkp.reduce((x, r) => x + r.akhir, 0), nilaiPersediaan(barang))
    assert.equal(lbkp.find((r) => r.id === kertas.id).akhirQty, 4)

    const { updateDoc } = await import('firebase/firestore')
    await ditolak(updateDoc(doc(db, 'satker', s1.id, 'persediaan', kertas.id), { saldoQty: 1000 }))

    // Wasdal persediaan: tanpa catatan opname semester lalu → temuan; setelah opname (tanpa selisih) dicatat → hilang
    const { temuanPersediaan } = await import('../../src/lib/wasdalPersediaan.js')
    const tgl = new Date(`${tahun}-08-15T00:00:00Z`)
    const opnameLama = (await ambil('satker', s1.id, 'opnamePersediaan'))
    const kodeT = (o) => temuanPersediaan({ persediaan: barang, mutasiPersediaan: mutasi.map((m) => ({ ...m, sumber: null })), opnamePersediaan: o, tanggal: tgl }).map((t) => t.kode)
    assert.ok(kodeT(opnameLama).includes('OPNAME_PERSEDIAAN'))
    await lib.catatOpnamePersediaan({ satkerId: s1.id, uid: uid.mhs1, tanggal: `${tahun}-06-30`, nomorBA: 'BA-OP-2', hasil: { [kertas.id]: { buku: 4, fisik: 4 } } })
    const op = await ambil('satker', s1.id, 'opnamePersediaan')
    assert.equal(op.length, 1); assert.equal(op[0].jumlahSelisih, 0)
    assert.ok(!kodeT(op).includes('OPNAME_PERSEDIAAN'))
  })
})

describe('usulan perubahan hasil penelaahan RKBMN', () => {
  test('KPB mengajukan perubahan, dosen menyetujui → revisi ke-1', async () => {
    const id = lib.rkbmnId(2027, 'pengadaan')
    await masuk('mhs1')
    const dok = { id, ...(await getDoc(doc(db, 'satker', s1.id, 'rkbmn', id))).data() }
    await lib.simpanPerubahanRKBMN(s1.id, id, { status: 'diajukan', alasan: 'Tambahan pegawai', baris: [{ uraian: 'Laptop', usulan: 4 }] })
    await ditolak(lib.simpanPerubahanRKBMN(s1.id, id, { status: 'draft', baris: [] }))
    await masuk('dosen')
    const terbaru = { id, ...(await getDoc(doc(db, 'satker', s1.id, 'rkbmn', id))).data() }
    await lib.putusPerubahanRKBMN({ satkerId: s1.id, dok: terbaru, setuju: true, baris: terbaru.perubahan.baris, catatan: 'Sesuai', oleh: 'Dr. Dosen' })
    await masuk('mhs1')
    const akhir = (await getDoc(doc(db, 'satker', s1.id, 'rkbmn', id))).data()
    assert.equal(akhir.revisi, 1)
    assert.equal(akhir.baris[0].usulan, 4)
    assert.deepEqual(akhir.riwayatRevisi[0].barisSebelum, dok.baris)
    assert.equal(akhir.perubahan.status, 'disetujui')
  })
})

describe('lampiran dokumen sumber', () => {
  test('unggah PDF 2 MB (3 potongan), unduh utuh, hapus foto aset', async () => {
    await masuk('mhs1')
    const asli = Buffer.alloc(2 * 1024 * 1024, 3).toString('base64')
    const trx = (await ambil('satker', s1.id, 'transaksi'))[0]
    const id = await lib.unggahLampiran({ satkerId: s1.id, induk: { tipe: 'transaksi', id: trx.id }, nama: 'bast.pdf', tipe: 'application/pdf', ukuran: 2 * 1024 * 1024, base64: asli, uid: uid.mhs1 })
    const list = await getDocs(query(collection(db, 'satker', s1.id, 'lampiran'), where('induk.id', '==', trx.id)))
    assert.equal(list.size, 1)
    const l = { id, ...list.docs[0].data() }
    assert.equal(l.jumlahPotong, 3)
    assert.equal(await lib.ambilLampiran(s1.id, l), asli)
    await ditolak(lib.hapusLampiran(s1.id, l)) // lampiran transaksi = jejak audit

    const foto = await lib.unggahLampiran({ satkerId: s1.id, induk: { tipe: 'aset', id: aset[0].id }, nama: 'foto.jpg', tipe: 'image/jpeg', ukuran: 10, base64: 'QUJD', uid: uid.mhs1 })
    await lib.hapusLampiran(s1.id, { id: foto, jumlahPotong: 1 })
    await masuk('mhs2')
    await ditolak(lib.ambilLampiran(s1.id, l))
  })
})

describe('impor kodefikasi resmi', () => {
  test('dosen mengimpor 6.000 kode; mahasiswa memuat dan memakainya; mahasiswa tidak dapat mengubah', async () => {
    const { setKodefikasi, cariKode } = await import('../../src/data/kodeBarang.js')
    const list = Array.from({ length: 6000 }, (_, i) => ({ kode: `3.${String(10 + (i % 80)).padStart(2, '0')}.01.${String(1 + Math.floor(i / 80)).padStart(2, '0')}.${String(1 + (i % 999)).padStart(3, '0')}`, uraian: `Barang resmi ${i}`, kib: null, masaManfaat: 5, aab: false }))
    const unik = [...new Map(list.map((k) => [k.kode, k])).values()]
    await masuk('dosen')
    await lib.simpanKodefikasi(unik, { sumber: 'resmi.csv', oleh: 'Dr. Dosen' })
    await masuk('mhs1')
    const meta = (await getDoc(doc(db, 'referensi', 'kodefikasi'))).data()
    assert.equal(meta.jumlahBagian, Math.ceil(unik.length / 2500))
    const dimuat = await lib.muatKodefikasi(meta)
    assert.equal(dimuat.length, unik.length)
    setKodefikasi(dimuat)
    const k = unik[4321]
    assert.equal(cariKode(k.kode).uraian, k.uraian)
    await lib.catatTransaksi({ satkerId: s1.id, asetId: null, uid: uid.mhs1, input: { jenis: 'pembelian', tanggal: '2026-07-01', kodeBarang: k.kode, nup: 1, nilai: 2_000_000, dokumen: { jenis: 'BAST', nomor: 'RESMI-1' } } })
    setKodefikasi(null)
    const { setDoc } = await import('firebase/firestore')
    await ditolak(setDoc(doc(db, 'referensi', 'kodefikasi_0'), { daftar: [] }))
    await masuk('dosen')
    await lib.hapusKodefikasi(meta.jumlahBagian)
    assert.equal((await getDoc(doc(db, 'referensi', 'kodefikasi'))).exists(), false)
  })
})

describe('dosen awal tanpa Firebase Console', () => {
  test('daftar → verifikasi email → otomatis pengelola → kelola pengguna', async () => {
    const { sinkronProfil } = await import('../../src/lib/akses.js')
    const email = 'mujiburrohman319@gmail.com'
    const u = (await createUserWithEmailAndPassword(auth, email, SANDI)).user
    await lib.buatProfil(u.uid, { nama: 'Dosen Awal', nim: '', email })
    assert.equal(sinkronProfil(u, { role: 'kpb' }), null) // belum terverifikasi
    await ditolak(getDocs(collection(db, 'satker')))

    // Setara mengeklik tautan verifikasi di email
    const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
      method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: u.uid, emailVerified: true }),
    })
    assert.equal(r.status, 200, await r.text())
    await auth.currentUser.reload()
    await auth.currentUser.getIdToken(true)
    const profil = (await getDoc(doc(db, 'users', u.uid))).data()
    const patch = sinkronProfil(auth.currentUser, profil)
    assert.deepEqual(patch, { emailTerverifikasi: true, role: 'pengelola' })
    await lib.simpanSinkronProfil(u.uid, patch)
    assert.equal((await getDoc(doc(db, 'users', u.uid))).data().role, 'pengelola')

    // Panel Pengguna: pindahkan mhs2 ke satker 1 sebagai APIP, lalu keluarkan; promosikan & turunkan
    const mhs2 = { id: uid.mhs2, ...(await getDoc(doc(db, 'users', uid.mhs2))).data() }
    await lib.pindahkanAnggota(mhs2, { id: s1.id, kelasId: s1.kelasId }, { apip: true })
    let sat1 = (await getDoc(doc(db, 'satker', s1.id))).data()
    assert.ok(sat1.anggota.includes(uid.mhs2) && sat1.apipUids.includes(uid.mhs2))
    assert.ok(!(await getDoc(doc(db, 'satker', s2.id))).data().anggota.includes(uid.mhs2))
    await lib.pindahkanAnggota({ ...mhs2, satkerId: s1.id }, { id: s1.id, kelasId: s1.kelasId }, { apip: false })
    assert.ok(!(await getDoc(doc(db, 'satker', s1.id))).data().apipUids.includes(uid.mhs2))
    await lib.pindahkanAnggota({ ...mhs2, satkerId: s1.id }, null)
    const m2 = (await getDoc(doc(db, 'users', uid.mhs2))).data()
    assert.equal(m2.satkerId, undefined)
    sat1 = (await getDoc(doc(db, 'satker', s1.id))).data()
    assert.ok(!sat1.anggota.includes(uid.mhs2))
    await lib.ubahPeran(uid.mhs2, 'pengelola')
    await lib.ubahPeran(uid.mhs2, 'kpb')
    await ditolak(lib.ubahPeran(u.uid, 'kpb')) // tidak dapat menurunkan diri sendiri
  })
})

describe('masuk dengan Google (Auth Emulator)', () => {
  test('akun Google mahasiswa → profil kpb; akses satker lain ditolak', async () => {
    const { GoogleAuthProvider, signInWithCredential, signOut } = await import('firebase/auth')
    await signOut(auth)
    const kred = GoogleAuthProvider.credential(JSON.stringify({ sub: 'google-mhs-1', email: 'mahasiswa.google@gmail.com', email_verified: true, name: 'Mahasiswa Google' }))
    const u = (await signInWithCredential(auth, kred)).user
    assert.equal(u.emailVerified, true)
    assert.equal(u.providerData[0].providerId, 'google.com')
    await lib.buatProfil(u.uid, { nama: u.displayName, nim: '320', email: u.email, role: 'kpb', emailTerverifikasi: true })
    const p = (await getDoc(doc(db, 'users', u.uid))).data()
    assert.equal(p.role, 'kpb')
    assert.equal(p.nama, 'Mahasiswa Google')
    await ditolak(getDoc(doc(db, 'satker', s1.id)))
    await ditolak(lib.buatProfil(u.uid, { nama: 'x', email: u.email, role: 'pengelola' }))
  })
})

describe('tiket usulan pengelolaan: permohonan → penetapan (SK) → tindak lanjut', () => {
  const pdf = (satkerId, tiketId, jenisDokumen, u) => lib.unggahLampiran({ satkerId, induk: { tipe: 'tiket', id: tiketId }, nama: `${jenisDokumen}.pdf`, tipe: 'application/pdf', ukuran: 10, base64: 'JVBERi0=', uid: u, jenisDokumen })
  const koor = () => ({ uid: uid.dosen, nama: 'Dr. Dosen', peran: ['koordinator'] })
  let satDoc
  const baca = async (id) => ({ id, ...(await getDoc(doc(db, 'satker', s1.id, 'tiket', id))).data() })

  test('pemusnahan: dokumen wajib, kunci aset, analis kelompok lain, SK, BA pemusnahan, pembukuan, penutupan KPB', async () => {
    const { STATUS_TIKET } = await import('../../src/lib/tiket.js')
    await masuk('dosen')
    satDoc = { id: s1.id, ...(await getDoc(doc(db, 'satker', s1.id))).data() }
    await lib.simpanPenugasan(s1.kelasId, uid.mhs2, { nama: 'Mahasiswa Dua', satkerTugas: [s1.id] })

    await masuk('mhs1')
    const meja = (await ambil('satker', s1.id, 'aset')).find((a) => a.kodeBarang === '3.05.01.05.010' && a.status === 'aktif')
    const op = { uid: uid.mhs1, nama: 'Mahasiswa Satu' }
    const { id, nomor } = await lib.buatTiket({ satker: satDoc, modul: 'pengelolaan', jenis: 'pemusnahan', judul: 'Pemusnahan meja rusak', asetIds: [meja.id], data: { alasan: 'Lapuk', nilaiPerolehan: meja.nilai }, aktor: op, tahun: 2027 })
    assert.equal(nomor, `PGL-${satDoc.kode}-2027-0001`)
    await assert.rejects(lib.buatTiket({ satker: satDoc, modul: 'pengelolaan', jenis: 'hibah', judul: 'x', asetIds: [meja.id], aktor: op, tahun: 2027 }), /sedang dipakai tiket lain/)

    const aktorMhs = { ...op, peran: ['operator', 'kpb'] } // kpbUids kosong → semua anggota boleh bertindak sebagai KPB
    await assert.rejects(lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'kirim', aktor: aktorMhs, opsi: { catatan: 'Mohon diperiksa' } }), /"Surat Permohonan" belum diunggah/)
    await ditolak(lib.unggahLampiran({ satkerId: s1.id, induk: { tipe: 'tiket', id }, nama: 'foto.jpg', tipe: 'image/jpeg', ukuran: 10, base64: 'QUJD', uid: uid.mhs1, jenisDokumen: 'Foto Barang' }))
    for (const j of ['Surat Permohonan', 'Berita Acara Penelitian', 'Foto Barang']) await pdf(s1.id, id, j, uid.mhs1)
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'kirim', aktor: aktorMhs, opsi: { catatan: 'Mohon diperiksa' } })
    await assert.rejects(lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'ajukan', aktor: aktorMhs, opsi: { catatan: '' } }), /Catatan wajib/)
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'ajukan', aktor: aktorMhs, opsi: { catatan: 'Lengkap, ajukan' } })

    await masuk('dosen')
    const antre = await getDocs(query(collectionGroup(db, 'tiket'), where('posisi', '==', 'koordinator')))
    assert.ok(antre.docs.some((d) => d.id === id))
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'disposisi', aktor: koor(), opsi: { catatan: 'Tolong teliti', analisUid: uid.mhs2, analisNama: 'Mahasiswa Dua' } })

    await masuk('mhs2') // anggota satker 2, analis untuk satker 1
    const tugas = await getDocs(query(collectionGroup(db, 'tiket'), where('analisUid', '==', uid.mhs2)))
    assert.deepEqual(tugas.docs.map((d) => d.id), [id])
    const analis = { uid: uid.mhs2, nama: 'Mahasiswa Dua', peran: ['analis'] }
    await assert.rejects(lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'selesai_analisis', aktor: analis, opsi: { catatan: 'ok' } }), /Nota Analisis/)
    await pdf(s1.id, id, 'Nota Analisis', uid.mhs2)
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'selesai_analisis', aktor: analis, opsi: { catatan: 'Kondisi sesuai BA, layak dimusnahkan' } })

    await masuk('dosen')
    const hari = new Date().toISOString().slice(0, 10)
    await lib.setujuiTiketPengelolaan({ satkerId: s1.id, tiket: await baca(id), aktor: koor(), sk: { nomor: 'S-77/KPKNL/2027', tanggal: hari }, catatan: 'Disetujui', ref: REFERENSI_DEFAULT })
    let t = await baca(id)
    assert.equal(t.status, '3.1')
    assert.equal(t.keputusan.pemutus, 'Pengguna Barang') // meja < Rp100 juta (matriks latihan)
    const sk = (await getDoc(doc(db, 'satker', s1.id, 'sk', t.keputusan.skId))).data()
    assert.equal(sk.nomor, 'S-77/KPKNL/2027')
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'aset', meja.id))).data().status, 'aktif') // belum dibukukan
    await lib.ralatSK({ satkerId: s1.id, tiket: t, aktor: koor(), baru: { nomor: 'S-77A/KPKNL/2027', tanggal: hari }, catatan: 'Salah ketik nomor' })
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'sk', t.keputusan.skId))).data().ralat[0].nomorLama, 'S-77/KPKNL/2027')

    await masuk('mhs1')
    await assert.rejects(lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: await baca(id), kode: 'bukukan', aktor: op }), /Selesaikan dulu/)
    await assert.rejects(lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: await baca(id), kode: 'ba', isi: { nomor: 'BA-01' }, aktor: op }), /Unggah dulu/)
    await assert.rejects(lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'lapor_tl', aktor: aktorMhs, opsi: { catatan: 'x' } }), /belum selesai/)
    await pdf(s1.id, id, 'Berita Acara Pemusnahan', uid.mhs1)
    await lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: await baca(id), kode: 'ba', isi: { nomor: 'BA-01/2027', tanggal: hari }, aktor: op })
    await lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: await baca(id), kode: 'bukukan', isi: { tanggal: hari }, aktor: op, ref: REFERENSI_DEFAULT })
    const asetAkhir = (await getDoc(doc(db, 'satker', s1.id, 'aset', meja.id))).data()
    assert.equal(asetAkhir.status, 'dihapus')
    const trx = (await ambil('satker', s1.id, 'transaksi')).find((x) => x.id === asetAkhir.trxTerakhir)
    assert.equal(trx.jenis, 'pemusnahan')
    assert.equal(trx.dokumen.nomor, 'BA-01/2027')
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'lapor_tl', aktor: aktorMhs, opsi: { catatan: 'Pemusnahan selesai' } })
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'selesai', aktor: aktorMhs, opsi: { catatan: 'Tindak lanjut lengkap' } })
    t = await baca(id)
    assert.equal(t.status, '9.1')
    assert.equal(STATUS_TIKET[t.status].akhir, true)
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'asetKunci', meja.id))).exists(), false)
    const log = (await getDocs(collection(db, 'satker', s1.id, 'tiket', id, 'log'))).docs.map((d) => d.data()).sort((a, b) => a.waktu.toMillis() - b.waktu.toMillis())
    assert.deepEqual(log.map((l) => `${l.dari}>${l.ke}`), ['null>1.1', '1.1>1.2', '1.2>2.1', '2.1>2.2', '2.2>2.3', '2.3>3.1', '3.1>3.1', '3.1>3.2', '3.2>9.1'])
    assert.ok(log.slice(1).every((l) => l.catatan))
  })

  test('sewa: aset dimanfaatkan saat SK terbit; billing, NTPN, dan Buku PNBP saat tindak lanjut; rekam SK lama', async () => {
    await masuk('mhs1')
    const genset = (await ambil('satker', s1.id, 'aset')).find((a) => a.kodeBarang === '3.11.01.01.001')
    const op = { uid: uid.mhs1, nama: 'Mahasiswa Satu' }
    const aktorMhs = { ...op, peran: ['operator', 'kpb'] }
    const { id } = await lib.buatTiket({ satker: satDoc, modul: 'pengelolaan', jenis: 'sewa', judul: 'Sewa genset', asetIds: [genset.id], data: { mitra: 'Koperasi', durasiBulan: 12, nilaiSewa: 12_000_000, nilaiPerolehan: genset.nilai }, aktor: op, tahun: 2027 })
    for (const j of ['Surat Permohonan', 'Surat Pernyataan Calon Penyewa', 'Perhitungan Nilai Sewa']) await pdf(s1.id, id, j, uid.mhs1)
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'kirim', aktor: aktorMhs, opsi: { catatan: 'a' } })
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'ajukan', aktor: aktorMhs, opsi: { catatan: 'b' } })
    await masuk('dosen')
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'disposisi', aktor: koor(), opsi: { catatan: 'c', analisUid: uid.mhs2, analisNama: 'Mahasiswa Dua' } })
    await masuk('mhs2')
    await pdf(s1.id, id, 'Nota Analisis', uid.mhs2)
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'selesai_analisis', aktor: { uid: uid.mhs2, nama: 'M2', peran: ['analis'] }, opsi: { catatan: 'd' } })
    await masuk('dosen')
    const hari = new Date().toISOString().slice(0, 10)
    await lib.setujuiTiketPengelolaan({ satkerId: s1.id, tiket: await baca(id), aktor: koor(), sk: { nomor: 'S-88/KPKNL/2027', tanggal: hari }, catatan: 'Setuju', ref: REFERENSI_DEFAULT })
    const a = (await getDoc(doc(db, 'satker', s1.id, 'aset', genset.id))).data()
    assert.equal(a.statusPenggunaan, 'dimanfaatkan')
    assert.equal(a.pemanfaatan.nomorSK, 'S-88/KPKNL/2027')
    assert.ok(a.pemanfaatan.selesai > hari)
    let t = await baca(id)
    assert.equal(t.tindakLanjut.catat.selesai, true)

    await masuk('mhs1')
    await pdf(s1.id, id, 'Perjanjian Sewa', uid.mhs1)
    await lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: await baca(id), kode: 'perjanjian', isi: { nomor: 'PKS-1' }, aktor: op })
    await lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: await baca(id), kode: 'billing', isi: { periodisitas: 'semesteran' }, aktor: op })
    t = await baca(id)
    assert.match(t.tindakLanjut.billing.kode, /^8\d{14}$/)
    assert.equal(t.tindakLanjut.billing.nilai, 6_000_000)
    await assert.rejects(lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: t, kode: 'setoran', isi: { ntpn: '123' }, aktor: op }), /NTPN/)
    await lib.kerjakanTindakLanjut({ satkerId: s1.id, tiket: t, kode: 'setoran', isi: { ntpn: 'ABCD1234EFGH5678' }, aktor: op })
    const pnbp = (await ambil('satker', s1.id, 'pnbp')).find((p) => p.tiketId === id)
    assert.equal(pnbp.nilai, 6_000_000)
    assert.equal(pnbp.ntpn, 'ABCD1234EFGH5678')
    await masuk('dosen')
    await assert.rejects(lib.ralatSK({ satkerId: s1.id, tiket: await baca(id), aktor: koor(), baru: { nomor: 'S-X', tanggal: hari }, catatan: 'x' }), /tidak dapat diralat/)

    await masuk('mhs1')
    const laptop = (await ambil('satker', s1.id, 'aset')).find((x) => x.kodeBarang === '3.10.01.02.002' && x.status === 'aktif')
    const skId = await lib.rekamSKLama({ satkerId: s1.id, aktor: op, data: { nomor: 'S-12/2025', tanggal: '2025-03-01', jenis: 'pinjam_pakai', asetIds: [laptop.id], mitra: 'Pemda', durasiBulan: 24 } })
    const lama = (await getDoc(doc(db, 'satker', s1.id, 'sk', skId))).data()
    assert.equal(lama.lama, true)
    assert.equal(lama.jangkaWaktu.selesai, '2027-03-01')
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'aset', laptop.id))).data().statusPenggunaan, 'dimanfaatkan')
  })

  test('koordinator menarik tiket dari analis yang lewat tenggat (analis kehilangan akses), lalu mengambil alih', async () => {
    await masuk('mhs1')
    const aset = (await ambil('satker', s1.id, 'aset')).find((a) => a.status === 'aktif' && a.kodeBarang.startsWith('3.'))
    const op = { uid: uid.mhs1, nama: 'Mahasiswa Satu' }
    const aktorMhs = { ...op, peran: ['operator', 'kpb'] }
    const { id } = await lib.buatTiket({ satker: satDoc, modul: 'pengelolaan', jenis: 'sewa', judul: 'Sewa (uji tarik)', asetIds: [aset.id], data: { mitra: 'CV Uji', durasiBulan: 6, nilaiSewa: 1_000_000, nilaiPerolehan: aset.nilai }, aktor: op, tahun: 2027 })
    for (const j of ['Surat Permohonan', 'Surat Pernyataan Calon Penyewa', 'Perhitungan Nilai Sewa']) await pdf(s1.id, id, j, uid.mhs1)
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'kirim', aktor: aktorMhs, opsi: { catatan: 'a' } })
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'ajukan', aktor: aktorMhs, opsi: { catatan: 'b' } })
    await masuk('dosen')
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'disposisi', aktor: koor(), opsi: { catatan: 'c', analisUid: uid.mhs2, analisNama: 'Mahasiswa Dua' } })
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'tarik_disposisi', aktor: koor(), opsi: { catatan: 'Analis melewati tenggat' } })
    let t = await baca(id)
    assert.equal(t.status, '2.1'); assert.equal(t.analisUid, ''); assert.equal(t.posisi, 'koordinator')
    await masuk('mhs2')
    const antrean = await getDocs(query(collectionGroup(db, 'tiket'), where('analisUid', '==', uid.mhs2)))
    assert.ok(!antrean.docs.some((d) => d.id === id), 'tiket hilang dari antrean analis lama')
    await pdf(s1.id, id, 'Nota Analisis', uid.mhs2)
    await assert.rejects(lib.jalankanAksiTiket({ satkerId: s1.id, tiket: { ...t, status: '2.2', analisUid: uid.mhs2 }, kodeAksi: 'selesai_analisis', aktor: { uid: uid.mhs2, nama: 'M2', peran: ['analis'] }, opsi: { catatan: 'terlambat' } }))
    await masuk('dosen')
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'disposisi', aktor: koor(), opsi: { catatan: 'Disposisi ulang', analisUid: uid.mhs2, analisNama: 'Mahasiswa Dua' } })
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: await baca(id), kodeAksi: 'ambil_alih', aktor: koor(), opsi: { catatan: 'Dianalisis koordinator' } })
    t = await baca(id)
    assert.equal(t.status, '2.3'); assert.equal(t.posisi, 'koordinator')
    await lib.jalankanAksiTiket({ satkerId: s1.id, tiket: t, kodeAksi: 'tolak', aktor: koor(), opsi: { catatan: 'Tidak layak' } })
    assert.equal((await baca(id)).status, '9.2')
  })
})

describe('laporan wasdal periodik → konsolidasi → penertiban (R4c)', () => {
  test('dosen buka periode; satker generate, isi, kirim (waktu server); dosen kembalikan & terima; penertiban selesai', async () => {
    const { temuanWasdal } = await import('../../src/lib/wasdal.js')
    const { konsolidasi } = await import('../../src/lib/wasdalPeriodik.js')
    const hari = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
    const dsn = { uid: uid.dosen, nama: 'Dr. Dosen' }
    const op = { uid: uid.mhs1, nama: 'Mahasiswa Satu' }

    await masuk('dosen')
    const pid = await lib.simpanPeriodeWasdal(s1.kelasId, null, { nama: 'Semester I', jenis: 'semester1', tahun: 2027, tglGenerate: hari(2), batasKirim: hari(9) })
    const bacaP = async () => ({ id: pid, ...(await getDoc(doc(db, 'kelas', s1.kelasId, 'periodeWasdal', pid))).data() })

    await masuk('mhs1')
    let periode = await bacaP()
    const satDoc = { id: s1.id, ...(await getDoc(doc(db, 'satker', s1.id))).data() }
    await lib.buatLaporanWasdal({ satkerId: s1.id, periode, kelasId: s1.kelasId, aktor: op })
    const bacaL = async () => (await getDoc(doc(db, 'satker', s1.id, 'laporanWasdal', pid))).data()
    const { barisOtomatis } = await import('../../src/lib/wasdalPeriodik.js')
    const asetS1 = await ambil('satker', s1.id, 'aset')
    const temuan = temuanWasdal({ aset: asetS1, transaksi: await ambil('satker', s1.id, 'transaksi'), ref: REFERENSI_DEFAULT })
    const target = asetS1.find((a) => a.status === 'aktif' && !barisOtomatis(temuan)[a.id])
    assert.ok(target, 'butuh aset tanpa temuan sistem')
    await lib.tambahManualWasdal({ satkerId: s1.id, periode, asetId: target.id, jenis: 'FISIK_TIDAK_DITEMUKAN', keterangan: 'Tidak ada di ruang' })
    await assert.rejects(lib.generateLaporanWasdal({ satkerId: s1.id, periode, laporan: await bacaL(), temuan: [], aktor: op }), /Belum memasuki/)

    await masuk('dosen') // majukan periode: tanggal generate hari ini
    await lib.simpanPeriodeWasdal(s1.kelasId, pid, { nama: 'Semester I', jenis: 'semester1', tahun: 2027, tglGenerate: hari(-1), batasKirim: hari(7) })
    await masuk('mhs1')
    periode = await bacaP()
    await assert.rejects(lib.tambahManualWasdal({ satkerId: s1.id, periode, asetId: 'x', jenis: 'LAINNYA' }), /sebelum tanggal generate/)
    await lib.generateLaporanWasdal({ satkerId: s1.id, periode, laporan: await bacaL(), temuan, aktor: op })
    let lap = await bacaL()
    assert.ok(lap.digenerate)
    const ids = [...new Set([...Object.keys(lap.otomatis), ...Object.keys(lap.manual)])]
    assert.ok(ids.includes(target.id))
    await assert.rejects(lib.kirimLaporanWasdal({ satker: satDoc, periode, laporan: lap, aktor: op }), /belum diisi/)
    for (const a of ids) await lib.simpanIsianWasdal({ satkerId: s1.id, periodeId: pid, asetId: a, isian: { administrasi: 'proses', lapangan: 'ada_baik', rencana: 'koreksi_pembukuan' } })
    const { penertiban } = await lib.kirimLaporanWasdal({ satker: satDoc, periode, laporan: await bacaL(), aktor: op })
    assert.equal(penertiban, ids.length)
    lap = await bacaL()
    assert.equal(lap.status, 'dikirim')
    assert.equal(lap.tepatWaktu, true)

    await masuk('dosen')
    const kons = konsolidasi([satDoc, { id: s2.id, kode: '02', nama: 'Satker 2' }], { [s1.id]: lap }, periode)
    assert.equal(kons.sudahKirim, 1)
    assert.equal(kons.tepat, 1)
    await assert.rejects(lib.putuskanLaporanWasdal({ satkerId: s1.id, periodeId: pid, terima: false, catatan: '', aktor: dsn }), /Alasan/)
    await lib.putuskanLaporanWasdal({ satkerId: s1.id, periodeId: pid, terima: false, catatan: 'Lengkapi rencana TL', aktor: dsn })
    await masuk('mhs1')
    await lib.simpanIsianWasdal({ satkerId: s1.id, periodeId: pid, asetId: target.id, isian: { administrasi: 'proses', lapangan: 'tidak_ditemukan', rencana: 'usul_penghapusan' } })
    await lib.kirimLaporanWasdal({ satker: satDoc, periode, laporan: await bacaL(), aktor: op })
    await masuk('dosen')
    await lib.putuskanLaporanWasdal({ satkerId: s1.id, periodeId: pid, terima: true, catatan: '', aktor: dsn })
    assert.equal((await bacaL()).status, 'diterima')

    await masuk('mhs1')
    const pnt = (await ambil('satker', s1.id, 'penertiban')).find((p) => p.asetId === target.id)
    assert.deepEqual(pnt.jenisTemuan, ['FISIK_TIDAK_DITEMUKAN'])
    assert.equal((await ambil('satker', s1.id, 'penertiban')).length, ids.length) // kirim ulang tidak menggandakan
    await assert.rejects(lib.simpanPenertiban({ satkerId: s1.id, penertiban: pnt, patch: {}, selesai: true, aktor: op }), /Bentuk penertiban/)
    await lib.simpanPenertiban({ satkerId: s1.id, penertiban: pnt, patch: { bentuk: 'penghapusan', surat: { nomor: 'ST-1/2027', tanggal: hari(0) } }, selesai: true, temuan, aktor: op })
    assert.equal((await getDoc(doc(db, 'satker', s1.id, 'penertiban', pnt.id))).data().status, 'selesai')
    const sistem = (await ambil('satker', s1.id, 'penertiban')).find((p) => p.jenisTemuan.some((j) => !j.startsWith('FISIK') && j !== 'LAINNYA'))
    if (sistem) await assert.rejects(lib.simpanPenertiban({ satkerId: s1.id, penertiban: sistem, patch: { bentuk: 'koreksi_pembukuan', surat: { nomor: 'ST-2' } }, selesai: true, temuan, aktor: op }), /masih muncul/)

    await masuk('dosen')
    const mid = await lib.simpanPemantauan({ satker: satDoc, id: null, data: { nomor: 'PMT-1', judul: 'Pemantauan insidentil', tim: ['Dr. Dosen'], tanggal: hari(0), temuan: { [target.id]: { jenis: 'DIKUASAI_PIHAK_LAIN', uraian: 'Dipakai unit lain' } } } })
    const pm = { id: mid, ...(await getDoc(doc(db, 'satker', s1.id, 'pemantauan', mid))).data() }
    const hasil = await lib.selesaikanPemantauan({ satker: satDoc, pemantauan: pm, baNomor: 'BA-PMT-1', aktor: dsn })
    assert.equal(hasil.penertiban, 1) // penertiban lama aset itu sudah selesai
  })
})

describe('penilaian proses & langkah skenario bertipe tiket (R4c)', () => {
  test('dosen menghitung skor proses dari log tiket + laporan wasdal; langkah tiket dinilai', async () => {
    const { nilaiSkenario } = await import('../../src/lib/penilaian.js')
    const { skorAnalis } = await import('../../src/lib/penilaianProses.js')
    await masuk('dosen')
    const periode = await ambil('kelas', s1.kelasId, 'periodeWasdal')
    const d = await lib.muatDataProses(s1.id, periode)
    const musnah = d.tiket.find((t) => t.jenis === 'pemusnahan')
    assert.equal(musnah.final, true)
    assert.ok(musnah.lamaHari >= 0)
    assert.deepEqual([...musnah.dokumen].sort().slice(0, 3), ['Berita Acara Pemusnahan', 'Berita Acara Penelitian', 'Foto Barang'])
    assert.ok(musnah.durasiAnalisisJam >= 0)
    assert.equal(d.laporanWasdal.length, 1)
    assert.equal(d.laporanWasdal[0].tepatWaktu, true)
    assert.equal(d.proses.komponen.find((k) => k.kode === 'wasdal').skor, 100)
    assert.ok(d.proses.skor > 0)
    assert.ok(skorAnalis(d.tiket)[uid.mhs2].jumlah >= 1)

    const meja = (await ambil('satker', s1.id, 'aset')).find((a) => a.id === musnah.asetIds[0])
    const skenario = { rubrik: [{ id: 'r1', bobot: 70, sumber: 'otomatis' }, { id: 'r2', bobot: 30, sumber: 'proses' }], langkah: [{ id: 'l1', rubrikId: 'r1', bobot: 1 }] }
    const kunci = { l1: { tipe: 'tiket', jenisUsulan: 'pemusnahan', target: { kodeBarang: meja.kodeBarang, nup: meja.nup } } }
    const n = nilaiSkenario(skenario, kunci, [], { tiket: d.tiket, aset: await ambil('satker', s1.id, 'aset'), skorProses: d.proses.skor })
    assert.equal(n.langkah[0].tiketId, musnah.id)
    assert.equal(n.langkah[0].skor, 1)
  })
})

describe('R5a: BMN idle sampai penyerahan kepada Pengelola', () => {
  test('identifikasi → klarifikasi → jawab → tetapkan → serahkan (transaksi + LBKP konsisten)', async () => {
    await masuk('mhs1')
    const satDoc = { id: s1.id, ...(await getDoc(doc(db, 'satker', s1.id))).data() }
    const target = (await ambil('satker', s1.id, 'aset')).find((a) => a.status === 'aktif' && a.kodeBarang.startsWith('3.') && a.intrakomptabel)
    await lib.ubahAtributAset(s1.id, target.id, { statusPenggunaan: 'idle' })
    const op = { uid: uid.mhs1, nama: 'Mahasiswa Satu' }
    const dsn = { uid: uid.dosen, nama: 'Dr. Dosen' }
    await masuk('dosen')
    const id = await lib.buatIdle({ satker: satDoc, aset: target, aktor: dsn, tahun: 2027 })
    await assert.rejects(lib.buatIdle({ satker: satDoc, aset: target, aktor: dsn }), /sudah dalam proses/)
    const baca = async () => ({ id, ...(await getDoc(doc(db, 'satker', s1.id, 'idle', id))).data() })
    await lib.aksiIdle({ satkerId: s1.id, dok: await baca(), kode: 'klarifikasi', pihak: 'pengelola', isi: { nomor: 'S-10/KPKNL/2027', tanggal: '2027-02-01', batasJawab: '2027-02-15' }, aktor: dsn })
    await masuk('mhs1')
    await lib.aksiIdle({ satkerId: s1.id, dok: await baca(), kode: 'jawab', pihak: 'satker', isi: { pilihan: 'tidak_digunakan', alasan: 'Sudah diganti unit baru' }, aktor: op })
    await masuk('dosen')
    await lib.aksiIdle({ satkerId: s1.id, dok: await baca(), kode: 'tetapkan', pihak: 'pengelola', isi: { nomor: 'KEP-3/2027', tanggal: '2027-02-20' }, aktor: dsn })
    await masuk('mhs1')
    await lib.aksiIdle({ satkerId: s1.id, dok: await baca(), kode: 'serahkan', pihak: 'satker', isi: { nomor: 'BAST-IDL-1', tanggal: '2027-03-01' }, aktor: op, ref: REFERENSI_DEFAULT })
    const d = await baca()
    assert.equal(d.status, 'diserahkan')
    const trx = (await ambil('satker', s1.id, 'transaksi')).find((t) => t.id === d.trxId)
    assert.equal(trx.jenis, 'penyerahan_ke_pengelola')
    assert.equal(trx.asetId, target.id)
    assert.equal(d.riwayat.length, 5)
    cekLBKP(await ambil('satker', s1.id, 'aset'), await ambil('satker', s1.id, 'transaksi'))
  })
})
