import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PayungError, nomorPayung, rekapPayung, sesiTurunan, syaratTurunkan, syaratTutup } from '../src/lib/inventarisasiPayung.js'
import { INDIKATOR_REKAP, rekapTingkat, ringkasPemanfaatan, ringkasPemeliharaan, ringkasPemindahtanganan, ringkasPengamanan, ringkasPenatausahaan, ringkasSatker } from '../src/lib/dasbor.js'
import { idKonsolidasi, konsolidasi, snapshotKonsolidasi, syaratKonsolidasi } from '../src/lib/wasdalPeriodik.js'
import { REFERENSI_DEFAULT } from '../src/lib/bmn.js'

test('inventarisasi payung: syarat turun, sesi satker, rekap per tingkat, syarat tutup', () => {
  const p = { judul: 'Sensus 2026', jenis: 'sensus', nomorST: 'ST-1', tim: [{ nama: 'A', peran: 'ketua' }, { nama: 'B', peran: 'anggota' }, { nama: '', peran: 'anggota' }], satkerIds: ['s1', 's2', 's3'], mulai: '2026-03-01', batas: '2026-03-31', nomor: nomorPayung(2026, 1) }
  assert.equal(p.nomor, 'INV-2026-001')
  assert.deepEqual(syaratTurunkan(p), [])
  assert.ok(syaratTurunkan({ ...p, tim: [{ nama: 'A', peran: 'anggota' }] }).includes('Tim belum memiliki ketua'))
  assert.ok(syaratTurunkan({ ...p, batas: '2026-02-01' }).some((x) => /sebelum/.test(x)))
  assert.throws(() => sesiTurunan({ ...p, nomorST: '' }, 'P1'), PayungError)
  const s = sesiTurunan(p, 'P1')
  assert.equal(s.tim.length, 2)
  assert.equal(s.payungId, 'P1')
  const sesi = [
    { id: 'x1', satkerId: 's1', status: 'selesai', selesaiPada: '2026-03-20T10:00:00Z', ringkasan: { diperiksa: 10, ditemukan: 9, kondisiBerubah: 2, tidakDitemukan: 1 } },
    { id: 'x2', satkerId: 's2', status: 'selesai', selesaiPada: '2026-04-02T10:00:00Z', ringkasan: { diperiksa: 10, ditemukan: 10, kondisiBerubah: 0, tidakDitemukan: 0 } },
  ]
  const r = rekapPayung(p, sesi)
  assert.deepEqual(r.rows.map((x) => x.status), ['selesai', 'selesai', 'belum_diturunkan'])
  assert.deepEqual(r.rows.map((x) => x.tepatWaktu), [true, false, null])
  assert.equal(r.persenSelesai, 67)
  assert.equal(r.persenDitemukan, 95)
  assert.equal(r.semuaSelesai, false)
  assert.equal(syaratTutup({ ...p, status: 'berjalan' }, r, { nomor: 'L-1', tanggal: '2026-04-05' }).length, 1)
  const r2 = rekapPayung({ ...p, satkerIds: ['s1', 's2'] }, sesi)
  assert.deepEqual(syaratTutup({ ...p, status: 'berjalan' }, r2, { nomor: 'L-1', tanggal: '2026-04-05' }), [])
})

test('dashboard per fungsi dan rekapitulasi per tingkat', () => {
  const hari = new Date('2026-06-30')
  const aset = [
    { id: 't', kodeBarang: '2.01.01.01.001', nilai: 1000, status: 'aktif', kondisi: 'B', kib: { sertifikat: 'SHP 1' }, statusPenggunaan: 'digunakan_sendiri', lokasiRuang: 'A', tglPerolehan: '2020-01-01' },
    { id: 'g', kodeBarang: '4.01.01.01.001', nilai: 5000, status: 'aktif', kondisi: 'RR', kib: {}, statusPenggunaan: 'dimanfaatkan', pemanfaatan: { jenis: 'sewa' }, tglPerolehan: '2020-01-01' },
    { id: 'm', kodeBarang: '3.02.01.01.003', nilai: 300, status: 'aktif', kondisi: 'B', kib: { bpkb: 'B1', stnkBerlaku: '2026-01-01' }, statusPenggunaan: 'idle', tglPerolehan: '2020-01-01' },
    { id: 'r', kodeBarang: '3.10.01.02.002', nilai: 10, status: 'rusak_berat', kondisi: 'RB', tglPerolehan: '2020-01-01' },
    { id: 'h', kodeBarang: '3.10.01.02.002', nilai: 10, status: 'dihapus', kondisi: 'RB', tglPerolehan: '2020-01-01' },
  ]
  const trx = [{ jenis: 'pemusnahan', tanggal: '2026-06-10', efek: [{ akun: 'x', nilai: -10 }] }, { jenis: 'penjualan', tanggal: '2026-05-01', efek: [{ akun: 'x', nilai: -50 }, { akun: 'y', nilai: 20 }] }]
  const pt = ringkasPenatausahaan(aset, trx, hari)
  assert.equal(pt.nup, 4)
  assert.deepEqual(pt.kondisi, { B: 2, RR: 1, RB: 1 })
  assert.equal(pt.trxBulanIni, 1)
  const pg = ringkasPengamanan(aset, hari)
  const b = Object.fromEntries(pg.butir.map((x) => [x.id, x]))
  assert.equal(b.sertifikat.persen, 100)
  assert.equal(b.imb.persen, 0)
  assert.equal(b.bpkb.persen, 100)
  assert.equal(b.stnk.persen, 0)
  assert.equal(b.lokasi.ada, 1)
  const pm = ringkasPemeliharaan(aset, [{ jenis: 'pemeliharaan', tahun: 2027, baris: [{ asetId: 't', biaya: 100, keputusan: { status: 'ubah', jumlah: 80 } }] }], REFERENSI_DEFAULT, 2027)
  assert.equal(pm.tercakupRKBMN, 1)
  assert.equal(pm.biayaDisetujui, 80)
  assert.equal(pm.rusakBerat, 2)
  const mf = ringkasPemanfaatan(aset, [{ nilai: 100, ntpn: 'N1' }, { nilai: 50 }])
  assert.deepEqual([mf.dimanfaatkan, mf.idle, mf.pnbpTagihan, mf.pnbpLunas, mf.rasioPemanfaatan], [1, 1, 150, 100, 50])
  const pd = ringkasPemindahtanganan(aset, trx)
  assert.deepEqual([pd.jumlahPindah, pd.nilaiPindah, pd.jumlahHapus, pd.nilaiHapus, pd.calonHapus], [1, 30, 1, 10, 1])
  const satu = ringkasSatker({ aset, transaksi: trx, pnbp: [], rkbmn: [], ref: REFERENSI_DEFAULT, hariIni: hari })
  const rk = rekapTingkat([{ satker: { id: 'a' }, ringkas: satu }, { satker: { id: 'b' }, ringkas: satu }])
  assert.equal(rk.total.nup, 8)
  assert.equal(rk.total.pengamanan, satu.pengamanan.skor)
  assert.equal(INDIKATOR_REKAP.length, Object.keys(rk.total).length)
})

test('konsolidasi wasdal berjenjang: snapshot dan syarat tiap jenjang', () => {
  const periode = { tglGenerate: '2026-06-01', batasKirim: '2026-06-30' }
  const satker = [{ id: 's1' }, { id: 's2' }]
  const lap = { s1: { status: 'diterima', tepatWaktu: true, dikirimPada: 1, otomatis: { a: { jenis: ['NILAI_NOL'] } }, isian: { a: { administrasi: 'sudah' } } }, s2: { status: 'dikirim', tepatWaktu: false, dikirimPada: 1 } }
  const k = konsolidasi(satker, lap, periode, Date.parse('2026-06-15'))
  const snap = snapshotKonsolidasi(k)
  assert.deepEqual([snap.jumlahSatker, snap.sudahKirim, snap.diterima, snap.tepat, snap.terlambat, snap.asetTidakSesuai, snap.sudahDikoreksi], [2, 2, 1, 1, 1, 1, 1])
  assert.deepEqual(syaratKonsolidasi('eselon1', k), [])
  assert.equal(syaratKonsolidasi('pengguna_barang', k).length, 1)
  assert.deepEqual(syaratKonsolidasi('kanwil', k, {}), ['Pengguna Barang belum mengirim konsolidasi'])
  assert.deepEqual(syaratKonsolidasi('direktorat', k, { kanwil: {} }), [])
  assert.ok(syaratKonsolidasi('kanwil', k, { pengguna_barang: {}, kanwil: {} }).some((x) => /sudah dikirim/.test(x)))
  assert.equal(idKonsolidasi('p1', 'eselon1', 'u9'), 'p1-eselon1-u9')
  assert.equal(idKonsolidasi('p1', 'kanwil'), 'p1-kanwil')
})
