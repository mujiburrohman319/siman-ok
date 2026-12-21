import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jendelaOpname, persediaanUsang, periodeRekonsiliasi, semesterDari, semesterSelesaiTerakhir, statusOpnameSemester, temuanPersediaan } from '../src/lib/wasdalPersediaan.js'
import { temuanWasdal } from '../src/lib/wasdal.js'

const TGL = new Date('2026-08-20T00:00:00Z')
const kertas = { id: 'b1', kode: '1.01.03.01.002', nama: 'Kertas HVS', satuan: 'rim', saldoQty: 30, lapisan: [{ tanggal: '2025-12-31', qty: 30, harga: 50_000 }] }
const tinta = { id: 'b2', kode: '1.01.03.01.005', nama: 'Tinta', satuan: 'botol', saldoQty: 5, lapisan: [{ tanggal: '2024-03-01', qty: 5, harga: 90_000 }] }
const mutasi = [
  { id: 'm1', barangId: 'b1', jenis: 'saldo_awal', arah: 'masuk', tanggal: '2025-12-31', qty: 40, nilai: 2_000_000 },
  { id: 'm2', barangId: 'b1', jenis: 'pemakaian', arah: 'keluar', tanggal: '2026-07-10', qty: 10, nilai: 500_000 },
  { id: 'm3', barangId: 'b2', jenis: 'saldo_awal', arah: 'masuk', tanggal: '2024-03-01', qty: 5, nilai: 450_000 },
]
const kode = (t) => t.map((x) => x.kode).sort()

test('semester dan jendela opname', () => {
  assert.equal(semesterDari('2026-03-01').kode, '2026-S1')
  assert.equal(semesterDari('2026-07-01').kode, '2026-S2')
  assert.equal(semesterSelesaiTerakhir('2026-08-20').kode, '2026-S1')
  assert.equal(semesterSelesaiTerakhir('2026-02-01').kode, '2025-S2')
  assert.deepEqual(jendelaOpname(semesterDari('2026-01-10')), { mulai: '2026-06-01', akhir: '2026-07-31' })
  assert.deepEqual(jendelaOpname(semesterDari('2025-09-10')), { mulai: '2025-12-01', akhir: '2026-01-31' })
})

test('opname semesteran: wajib bila ada persediaan; opname dalam jendela (koleksi atau mutasi selisih) memenuhi', () => {
  const s = statusOpnameSemester({ barang: [kertas], mutasi, opname: [], tanggal: TGL })
  assert.equal(s.wajib, true); assert.equal(s.opname, null); assert.equal(s.jatuhTempo, true)
  assert.equal(statusOpnameSemester({ barang: [kertas], mutasi, opname: [{ tanggal: '2026-06-30', nomorBA: 'BA-1' }], tanggal: TGL }).opname.nomorBA, 'BA-1')
  assert.equal(statusOpnameSemester({ barang: [kertas], mutasi, opname: [{ tanggal: '2026-05-31', nomorBA: 'BA-0' }], tanggal: TGL }).opname, null, 'terlalu awal')
  const viaMutasi = [...mutasi, { barangId: 'b1', jenis: 'selisih_kurang', tanggal: '2026-07-05', sumber: { opname: 'BA-2' } }]
  assert.equal(statusOpnameSemester({ barang: [kertas], mutasi: viaMutasi, tanggal: TGL }).opname.nomorBA, 'BA-2')
  // Belum jatuh tempo (masih dalam toleransi) → belum menjadi temuan
  assert.equal(statusOpnameSemester({ barang: [kertas], mutasi, tanggal: new Date('2026-07-15') }).jatuhTempo, false)
  assert.ok(!kode(temuanPersediaan({ persediaan: [kertas], mutasiPersediaan: mutasi, tanggal: new Date('2026-07-15') })).includes('OPNAME_PERSEDIAAN'))
  // Persediaan baru setelah semester berakhir → tidak wajib
  assert.equal(statusOpnameSemester({ barang: [kertas], mutasi: [{ barangId: 'b1', tanggal: '2026-07-02' }], tanggal: TGL }).wajib, false)
})

test('persediaan berpotensi usang: bersaldo dan tidak dipakai melewati batas hari', () => {
  const u = persediaanUsang({ barang: [kertas, tinta], mutasi, tanggal: TGL })
  assert.deepEqual(u.map((x) => x.barang.id), ['b2'])
  assert.equal(u[0].nilai, 450_000)
  assert.equal(u[0].sejak, '2024-03-01')
  assert.deepEqual(persediaanUsang({ barang: [kertas, tinta], mutasi, tanggal: TGL, batasHari: 30 }).map((x) => x.barang.id), ['b2', 'b1'], 'kertas dipakai 2026-07-10 (41 hari) → b1 juga usang pada batas 30')
})

test('temuan persediaan: opname, usang, usang tanpa BA', () => {
  const t = temuanPersediaan({ persediaan: [kertas, tinta], mutasiPersediaan: [...mutasi, { barangId: 'b2', jenis: 'usang', tanggal: '2026-08-01', dokumen: { jenis: 'Nota', nomor: 'X' } }], tanggal: TGL })
  assert.deepEqual(kode(t), ['OPNAME_PERSEDIAAN', 'USANG_TANPA_BA'], 'tinta dipakai (usang) 2026-08-01 sehingga tidak lagi usang')
  assert.ok(t.every((x) => Array.isArray(x.asetIds) && x.asetIds.length === 0 && x.kelompok))
  const t2 = temuanPersediaan({ persediaan: [kertas, tinta], mutasiPersediaan: mutasi, opnamePersediaan: [{ tanggal: '2026-06-30', nomorBA: 'BA' }], tanggal: TGL })
  assert.deepEqual(kode(t2), ['PERSEDIAAN_USANG'])
  assert.deepEqual(t2[0].barangIds, ['b2'])
  assert.deepEqual(kode(temuanPersediaan({ persediaan: [kertas, tinta], mutasiPersediaan: mutasi, opnamePersediaan: [{ tanggal: '2026-06-30', nomorBA: 'BA' }], ref: { batasUsangHari: 1000 }, tanggal: TGL })), [])
})

test('temuan rekonsiliasi: selisih tanpa penjelasan (tinggi) dan BAR belum final (rendah)', () => {
  const trx = [{ id: 't1', jenis: 'pembelian', tanggal: '2026-02-10', nilai: 15_000_000, efek: [{ akun: 'Peralatan dan Mesin', nilai: 15_000_000 }], dokumen: { nomor: 'SP2D-1' }, kodeBarang: '3.10', nup: 1 }]
  const sakti = [
    { id: 's1', tanggal: '2026-02-10', akun: 'Peralatan dan Mesin', nilai: 15_000_000, nomorSP2D: 'SP2D-1' },
    { id: 's2', tanggal: '2026-03-01', akun: 'Peralatan dan Mesin', nilai: 4_000_000, nomorSP2D: 'SP2D-2' },
  ]
  const p = periodeRekonsiliasi({ transaksi: trx, sakti, tanggal: TGL })
  assert.equal(p.length, 1); assert.equal(p[0].semester.kode, '2026-S1'); assert.equal(p[0].tanpaPenjelasan[0].selisih, -4_000_000)
  let t = temuanPersediaan({ transaksi: trx, sakti, tanggal: TGL })
  assert.deepEqual(kode(t), ['REKON_SELISIH']); assert.equal(t[0].tingkat, 'tinggi'); assert.deepEqual(t[0].periode, ['2026-S1'])
  const draft = [{ id: '2026-S1', status: 'draft', penjelasan: { 'Peralatan dan Mesin': 'SP2D-2 belanja jasa salah akun' } }]
  t = temuanPersediaan({ transaksi: trx, sakti, rekonsiliasi: draft, tanggal: TGL })
  assert.deepEqual(kode(t), ['REKON_BELUM_FINAL'])
  assert.deepEqual(kode(temuanPersediaan({ transaksi: trx, sakti, rekonsiliasi: [{ ...draft[0], status: 'final' }], tanggal: TGL })), [])
  // Periode berjalan tanpa selisih: belum perlu final
  assert.deepEqual(kode(temuanPersediaan({ transaksi: trx, sakti: [sakti[0]], tanggal: new Date('2026-04-01') })), [])
})

test('temuanWasdal menggabungkan temuan persediaan hanya bila datanya diberikan', () => {
  assert.ok(!kode(temuanWasdal({ aset: [], transaksi: [], tanggal: TGL })).includes('OPNAME_PERSEDIAAN'))
  const t = temuanWasdal({ aset: [], transaksi: [], persediaan: [kertas], mutasiPersediaan: mutasi, tanggal: TGL })
  assert.ok(kode(t).includes('OPNAME_PERSEDIAAN'))
})
