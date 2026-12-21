import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  barisLaporan, barisOtomatis, cekSelesaiPenertiban, cekTambahManual, isianLengkap, konsolidasi, nomorPenertiban, penertibanBaru,
  rekapKetidaksesuaian, syaratKirim, tahapPeriode, tepatWaktu, waktuPeriode,
} from '../src/lib/wasdalPeriodik.js'

const periode = { tglGenerate: '2027-06-01', batasKirim: '2027-06-15' }
const ms = (s) => Date.parse(s)

test('waktu periode memakai WIB; batas kirim sampai akhir hari', () => {
  const w = waktuPeriode('2027-06-01', '2027-06-15')
  assert.equal(new Date(w.generateMs).toISOString(), '2027-05-31T17:00:00.000Z')
  assert.equal(new Date(w.batasMs).toISOString(), '2027-06-15T16:59:59.000Z')
  assert.throws(() => waktuPeriode('2027-06-15', '2027-06-01'), /Batas kirim/)
  assert.equal(tahapPeriode(periode, ms('2027-05-31T16:59:00Z')), 'sebelum_generate')
  assert.equal(tahapPeriode(periode, ms('2027-06-15T16:00:00Z')), 'pengisian')
  assert.equal(tahapPeriode(periode, ms('2027-06-15T17:00:00Z')), 'lewat_batas')
  assert.throws(() => cekTambahManual(periode, ms('2027-06-02T00:00:00Z')), /sebelum tanggal generate/)
  cekTambahManual(periode, ms('2027-05-20T00:00:00Z'))
  assert.equal(tepatWaktu(ms('2027-06-15T16:59:59Z'), periode), true)
  assert.equal(tepatWaktu(ms('2027-06-15T17:00:01Z'), periode), false)
})

const temuan = [
  { kode: 'RB_AKTIF', asetIds: ['a1', 'a2'] },
  { kode: 'TANPA_LOKASI', asetIds: ['a2'] },
  { kode: 'SELISIH_BUKU', asetIds: [] },
  { kode: 'SENSUS', asetIds: ['a9'] }, // bukan jenis tingkat aset yang dikenal
]

test('baris otomatis dari temuan sistem, digabung dengan baris manual', () => {
  const o = barisOtomatis(temuan)
  assert.deepEqual(o, { a1: { jenis: ['RB_AKTIF'] }, a2: { jenis: ['RB_AKTIF', 'TANPA_LOKASI'] } })
  const lap = { otomatis: o, manual: { a2: { jenis: ['FISIK_TIDAK_DITEMUKAN'] }, a3: { jenis: ['LAINNYA'], keterangan: 'x' } }, isian: { a1: { administrasi: 'sudah', lapangan: 'ada_rusak', rencana: 'usul_penghapusan' } } }
  const b = barisLaporan(lap)
  assert.equal(b.length, 3)
  const a2 = b.find((x) => x.asetId === 'a2')
  assert.deepEqual([a2.otomatis, a2.manual, a2.jenis], [true, true, ['RB_AKTIF', 'TANPA_LOKASI', 'FISIK_TIDAK_DITEMUKAN']])
  const r = rekapKetidaksesuaian(b)
  assert.deepEqual(r[0], { jenis: 'RB_AKTIF', label: 'Rusak berat masih di neraca', jumlah: 2, sudah: 1, otomatis: 2 })
  assert.equal(isianLengkap(lap.isian.a1), true)
  assert.equal(isianLengkap({ administrasi: 'sudah' }), false)
})

test('syarat kirim: digenerate dulu dan semua baris lengkap', () => {
  assert.deepEqual(syaratKirim({ status: 'draft' }), ['Laporan belum digenerate'])
  const lap = { status: 'draft', otomatis: { a1: { jenis: ['RB_AKTIF'] } }, isian: {} }
  assert.match(syaratKirim(lap)[0], /1 aset belum diisi/)
  lap.isian.a1 = { administrasi: 'proses', lapangan: 'ada_rusak', rencana: 'reklasifikasi' }
  assert.deepEqual(syaratKirim(lap), [])
  assert.deepEqual(syaratKirim({ ...lap, status: 'dikirim' }), ['Laporan sudah dikirim'])
  assert.deepEqual(syaratKirim({ status: 'draft', otomatis: {}, isian: {} }), []) // bebas ketidaksesuaian
})

test('konsolidasi: status kirim dan ketepatan waktu per satker', () => {
  const satker = [{ id: 's1' }, { id: 's2' }, { id: 's3' }]
  const laporan = {
    s1: { status: 'dikirim', tepatWaktu: true, dikirimPada: 1, otomatis: { a1: { jenis: ['RB_AKTIF'] } }, isian: { a1: { administrasi: 'sudah' } } },
    s2: { status: 'dikembalikan', tepatWaktu: false, dikirimPada: 1, otomatis: { b1: { jenis: ['RB_AKTIF'] } } },
  }
  const k = konsolidasi(satker, laporan, periode, ms('2027-07-01T00:00:00Z'))
  assert.deepEqual(k.baris.map((b) => b.ketepatan), ['tepat', 'terlambat', 'belum_terlambat'])
  assert.deepEqual([k.sudahKirim, k.tepat, k.terlambat], [1, 1, 2])
  assert.equal(k.gabung[0].jumlah, 2)
  assert.equal(konsolidasi(satker, {}, periode, ms('2027-06-02T00:00:00Z')).baris[0].ketepatan, 'belum')
})

test('penertiban: dibentuk sekali per aset; selesai bila surat ada dan temuan hilang', () => {
  const baris = [{ asetId: 'a1', jenis: ['RB_AKTIF'] }, { asetId: 'a2', jenis: ['LAINNYA'] }, { asetId: 'a3', jenis: [] }]
  assert.deepEqual(penertibanBaru(baris, [{ asetId: 'a2', status: 'proses' }]), [{ asetId: 'a1', jenisTemuan: ['RB_AKTIF'] }])
  assert.deepEqual(penertibanBaru(baris, [{ asetId: 'a2', status: 'selesai' }]).map((p) => p.asetId), ['a1', 'a2'])
  assert.equal(nomorPenertiban('023.SIM.01', '2027-S1', 0), 'PNT-023.SIM.01-2027-S1-001')
  const p = { asetId: 'a1', jenisTemuan: ['RB_AKTIF'], bentuk: 'reklasifikasi', surat: { nomor: 'S-1' } }
  assert.match(cekSelesaiPenertiban(p, temuan).join(), /masih muncul/)
  assert.deepEqual(cekSelesaiPenertiban(p, []), [])
  assert.equal(cekSelesaiPenertiban({ asetId: 'a1', jenisTemuan: ['LAINNYA'] }, temuan).length, 2)
  assert.deepEqual(cekSelesaiPenertiban({ ...p, jenisTemuan: ['LAINNYA'] }, temuan), [])
})
