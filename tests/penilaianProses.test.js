import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cocokkanTiket, ringkasTiket, skorAnalis, skorProses } from '../src/lib/penilaianProses.js'
import { nilaiSkenario } from '../src/lib/penilaian.js'

const H = 3600 * 1000
const T0 = Date.UTC(2026, 2, 2, 1) // 2 Mar 2026 08.00 WIB
const log = (aksi, jam) => ({ aksi, waktu: T0 + jam * H })

const alur = [log('buat', 0), log('kirim', 1), log('ajukan', 2), log('disposisi', 3), log('selesai_analisis', 27), log('revisi_analisis', 30), log('selesai_analisis', 36), log('setujui', 40), log('lapor_tl', 100), log('selesai', 24 * 10)]
const tk1 = ringkasTiket({ id: 't1', jenis: 'pemusnahan', status: '9.1', asetIds: ['a1'], analisUid: 'an1' }, alur)
const tk2 = ringkasTiket({ id: 't2', jenis: 'sewa', status: '2.2', asetIds: ['a2'], analisUid: 'an1' },
  [log('buat', 0), log('kirim', 1), log('ajukan', 2), log('disposisi', 3), log('minta_kelengkapan', 15), log('kirim', 20), log('ajukan', 21), log('disposisi', 22)])

test('ringkasan tiket dari log: lama, pengembalian, durasi analisis', () => {
  assert.equal(tk1.final, true)
  assert.equal(tk1.lamaHari, 10)
  assert.equal(tk1.kembali, 0)
  assert.equal(tk1.durasiAnalisisJam, 30) // 24 jam + 6 jam setelah revisi
  assert.equal(tk1.revisiAnalisis, 1)
  assert.equal(tk2.final, false)
  assert.equal(tk2.kembali, 1)
  assert.equal(tk2.kurangDokumen, true)
  assert.equal(tk2.durasiAnalisisJam, 12)
})

test('skor proses: komponen tanpa data diabaikan', () => {
  assert.equal(skorProses({}).skor, null)
  const p = skorProses({ tiket: [tk1, tk2], laporanWasdal: [{ dikirimPada: 1, tepatWaktu: true }, { dikirimPada: 2, tepatWaktu: false }] })
  const k = Object.fromEntries(p.komponen.map((x) => [x.kode, x.skor]))
  assert.equal(k.lama, 86.96) // 10 hari: 1 - 3/23
  assert.equal(k.dokumen, 50)
  assert.equal(k.kembali, 87.5) // 1 pengembalian / 2 tiket × 25%
  assert.equal(k.wasdal, 50)
  assert.equal(p.skor, 68.61)
})

test('skor analis: kecepatan dan ketepatan', () => {
  const s = skorAnalis([tk1, tk2]).an1
  assert.equal(s.jumlah, 2)
  assert.equal(s.rataJam, 21)
  assert.equal(s.kecepatan, 100)
  assert.equal(s.ketepatan, 50)
  assert.equal(s.skor, 75)
})

test('langkah skenario bertipe tiket dinilai dari jenis, aset, dokumen, dan tanggal pengajuan', () => {
  const aset = [{ id: 'a1', kodeBarang: '3.05.01.05.010', nup: 3 }]
  const kunci = { tipe: 'tiket', jenisUsulan: 'pemusnahan', target: { kodeBarang: '3.05.01.05.010', nup: 3 }, batas: '2026-03-02' }
  const t = { ...tk1, dokumen: ['Surat Permohonan', 'Berita Acara Penelitian', 'Foto Barang'] }
  const asetMap = { a1: aset[0] }
  assert.equal(cocokkanTiket(kunci, [t], asetMap).skor, 1)
  assert.equal(cocokkanTiket({ ...kunci, batas: '2026-03-01' }, [t], asetMap).skor, 0.8)
  const kurang = cocokkanTiket(kunci, [{ ...t, dokumen: ['Surat Permohonan'] }], asetMap)
  assert.equal(kurang.skor, 0.8)
  assert.match(kurang.kriteria.find((k) => k.nama === 'Dokumen permohonan').dapat, /kurang: Berita Acara Penelitian/)
  assert.equal(cocokkanTiket({ ...kunci, jenisUsulan: 'hibah' }, [t], asetMap).tiketId, null)

  const skenario = {
    rubrik: [{ id: 'r1', bobot: 50, sumber: 'otomatis' }, { id: 'r2', bobot: 50, sumber: 'proses' }],
    langkah: [{ id: 'l1', rubrikId: 'r1', bobot: 1 }],
  }
  const n = nilaiSkenario(skenario, { l1: kunci }, [], { tiket: [t], aset, skorProses: 60 })
  assert.equal(n.langkah[0].tiketId, 't1')
  assert.equal(n.total, 80)
})
