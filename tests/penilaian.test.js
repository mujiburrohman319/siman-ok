import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JENIS_TRANSAKSI, terapkanTransaksi } from '../src/lib/bmn.js'
import { huruf, nilaiLangkah, nilaiSkenario, templatSkenario } from '../src/lib/penilaian.js'

const T = templatSkenario(2026)

/** Satker berisi Laptop NUP 1-2 dan Gedung Kantor NUP 1 (seperti data contoh), lalu bukukan jawaban. */
function satkerDenganJawaban(ubah = () => {}) {
  const aset = []
  const trx = []
  const catat = (input, idx = null) => {
    const h = terapkanTransaksi(idx === null ? null : aset[idx], input)
    const id = idx === null ? `a${aset.length}` : aset[idx].id
    if (idx === null) aset.push({ id, ...h.aset }); else aset[idx] = { id, ...h.aset }
    trx.push({ id: `t${trx.length}`, ...h.transaksi, asetId: id })
  }
  const d = { jenis: 'Dokumen Lainnya', nomor: 'LBKP' }
  catat({ jenis: 'saldo_awal', tanggal: '2025-12-31', kodeBarang: '3.10.01.02.002', nup: 1, nilai: 14_500_000, dokumen: d })
  catat({ jenis: 'saldo_awal', tanggal: '2025-12-31', kodeBarang: '3.10.01.02.002', nup: 2, nilai: 14_500_000, dokumen: d })
  catat({ jenis: 'saldo_awal', tanggal: '2025-12-31', kodeBarang: '4.01.01.01.001', nup: 1, nilai: 6_200_000_000, dokumen: d })
  const cari = (target) => aset.findIndex((a) => a.kodeBarang === target.kodeBarang && a.nup === target.nup)
  const nup = {}
  for (const l of T.langkah) {
    const k = { ...T.kunci[l.id] }
    const input = { ...k, dokumen: { jenis: 'BAST', nomor: k.nomorDokumen } }
    if (ubah(l.id, input) === false) continue
    if (JENIS_TRANSAKSI[k.jenis].kelompok === 'tambah') {
      nup[k.kodeBarang] = (nup[k.kodeBarang] || aset.filter((a) => a.kodeBarang === k.kodeBarang).length) + 1
      catat({ ...input, nup: nup[k.kodeBarang] })
    } else catat(input, cari(k.target))
  }
  return { aset, trx }
}

test('templat: kunci lengkap, jenis valid, setiap langkah memetakan rubrik yang ada', () => {
  const ids = new Set(T.rubrik.map((r) => r.id))
  assert.equal(T.rubrik.reduce((s, r) => s + r.bobot, 0), 100)
  for (const l of T.langkah) {
    assert.ok(ids.has(l.rubrikId))
    assert.ok(JENIS_TRANSAKSI[T.kunci[l.id].jenis], l.id)
  }
})

test('jawaban benar semua → langkah 100%, nilai sesuai bobot rubrik', () => {
  const { trx } = satkerDenganJawaban()
  const n = nilaiSkenario(T, T.kunci, trx, { manual: { r4: 80 }, skorWasdal: 90 })
  assert.ok(n.langkah.every((l) => l.skor === 1), JSON.stringify(n.langkah.map((l) => l.kriteria.filter((k) => !k.ok))))
  assert.deepEqual(n.rubrik.map((r) => r.skor), [100, 100, 90, 80])
  assert.equal(n.total, 35 + 35 + 13.5 + 12)
  assert.equal(n.huruf, 'A')
  assert.ok(n.lengkap)
})

test('tanggal salah dan nilai salah → nilai parsial per kriteria', () => {
  const { trx } = satkerDenganJawaban((id, input) => {
    if (id === 'l1') input.tanggal = '2026-03-16'
    if (id === 'l2') input.nilai = 3_000_000
  })
  const [l1, l2] = nilaiLangkah(T.langkah, T.kunci, trx)
  assert.equal(l1.kriteria.find((k) => k.nama === 'Tanggal').ok, false)
  assert.equal(Math.round(l1.skor * 100), 85)
  assert.equal(l2.kriteria.find((k) => k.nama === 'Nilai').ok, false)
  assert.equal(Math.round(l2.skor * 100), 80)
})

test('salah jenis transaksi tetap dikenali lewat nomor dokumen; langkah terlewat bernilai 0', () => {
  const { trx } = satkerDenganJawaban((id, input) => {
    if (id === 'l1') input.jenis = 'pembelian'
    if (id === 'l6') return false
  })
  const h = nilaiLangkah(T.langkah, T.kunci, trx)
  assert.ok(h[0].transaksiId)
  assert.equal(h[0].kriteria.find((k) => k.nama === 'Jenis transaksi').ok, false)
  assert.equal(h[5].skor, 0)
  assert.equal(h[5].transaksiId, null)
})

test('nomor dokumen sama untuk dua langkah: tiap transaksi dipakai sekali, sesuai jenisnya', () => {
  const { trx } = satkerDenganJawaban()
  const h = nilaiLangkah(T.langkah, T.kunci, trx)
  assert.notEqual(h[3].transaksiId, h[4].transaksiId)
  assert.equal(h[3].skor, 1)
  assert.equal(h[4].skor, 1)
})

test('rubrik manual belum diisi → total dihitung dari rubrik yang sudah dinilai, ditandai belum lengkap', () => {
  const { trx } = satkerDenganJawaban()
  const n = nilaiSkenario(T, T.kunci, trx, { skorWasdal: 100 })
  assert.equal(n.rubrik[3].skor, null)
  assert.equal(n.lengkap, false)
  assert.equal(n.total, 100)
})

test('konversi huruf', () => {
  assert.deepEqual([100, 80, 79.9, 70, 64, 50, 49].map(huruf), ['A', 'A', 'AB', 'B', 'C', 'D', 'E'])
})

test('langkah persediaan: dicocokkan dengan mutasi persediaan; nilai keluar diuji FIFO', async () => {
  const { templatSkenarioPersediaan } = await import('../src/lib/penilaian.js')
  const { terapkanMutasi, selisihOpname } = await import('../src/lib/persediaan.js')
  const P = templatSkenarioPersediaan(2026)
  // Satker mengerjakan dengan benar dari data contoh
  let kertas = { id: 'k', kode: '1.01.03.01.002', nama: 'Kertas HVS', satuan: 'rim', saldoQty: 0, lapisan: [] }
  let tinta = { id: 't', kode: '1.01.03.01.005', nama: 'Tinta', satuan: 'botol', saldoQty: 0, lapisan: [] }
  const mutasi = []
  const catat = (b, input) => { const h = terapkanMutasi(b, input); mutasi.push({ id: `m${mutasi.length}`, barangId: b.id, ...h.mutasi }); return { ...h.barang, id: b.id } }
  kertas = catat(kertas, { jenis: 'saldo_awal', tanggal: '2025-12-31', qty: 40, hargaSatuan: 52_000, dokumen: { jenis: 'X', nomor: 'SA' } })
  tinta = catat(tinta, { jenis: 'saldo_awal', tanggal: '2025-12-31', qty: 12, hargaSatuan: 95_000, dokumen: { jenis: 'X', nomor: 'SA' } })
  kertas = catat(kertas, { jenis: 'pembelian', tanggal: '2026-01-05', qty: 20, hargaSatuan: 55_000, dokumen: { jenis: 'SP2D', nomor: '240105/2026' } })
  kertas = catat(kertas, { jenis: 'pemakaian', tanggal: '2026-01-20', qty: 50, dokumen: { jenis: 'BPP', nomor: 'BPP-01/2026' } })
  tinta = catat(tinta, { jenis: 'usang', tanggal: '2026-06-15', qty: 2, dokumen: { jenis: 'Berita Acara', nomor: 'BA-RSK-01/2026' } })
  for (const x of selisihOpname([kertas], { k: 8 }, { tanggal: '2026-06-30', dokumen: { jenis: 'Berita Acara Inventarisasi', nomor: 'BA-OP-01/2026' } })) kertas = catat(kertas, x.input)
  const h = nilaiLangkah(P.langkah, P.kunci, [], { mutasiPersediaan: mutasi })
  assert.deepEqual(h.map((x) => x.skor), [1, 1, 1, 1])
  assert.ok(h.every((x) => x.tipe === 'persediaan' && x.mutasiId))
  const n = nilaiSkenario(P, P.kunci, [], { mutasiPersediaan: mutasi, manual: { r2: 80 } })
  assert.equal(n.total, 94)

  // Nilai pemakaian dihitung rata-rata (bukan FIFO) → kriteria nilai gagal saja
  const salah = mutasi.map((m) => (m.jenis === 'pemakaian' ? { ...m, nilai: 50 * 53_000 } : m))
  const h2 = nilaiLangkah(P.langkah, P.kunci, [], { mutasiPersediaan: salah })
  const kr = h2[1].kriteria.find((k) => k.nama === 'Nilai keluar (FIFO)')
  assert.equal(kr.ok, false); assert.equal(kr.harap, 2_630_000)
  assert.ok(h2[1].skor > 0.8 && h2[1].skor < 1)
  // Tanpa mutasi: skor 0, kriteria tetap ditampilkan; transaksi BMN tidak dipakai untuk langkah persediaan
  const h3 = nilaiLangkah(P.langkah, P.kunci, [{ id: 'x', jenis: 'pembelian', tanggal: '2026-01-05', dokumen: { nomor: '240105/2026' } }])
  assert.equal(h3[0].skor, 0); assert.equal(h3[0].mutasiId, null); assert.ok(h3[0].kriteria.length >= 5)
})

test('salin skenario: draf di kelas tujuan, kunci ikut, nilai/id tidak; geser tahun opsional', async () => {
  const { salinSkenario, tahunSkenario } = await import('../src/lib/penilaian.js')
  const asal = { id: 'sk1', kelasId: 'k1', dosenUid: 'd', status: 'terbit', batas: '2026-06-30', createdAt: 1, ...T }
  assert.equal(tahunSkenario(T.kunci), 2026)
  const a = salinSkenario(asal, T.kunci, { kelasId: 'k2' })
  assert.equal(a.data.status, 'draft'); assert.equal(a.data.kelasId, 'k2'); assert.equal(a.data.judul, T.judul)
  assert.equal(a.data.disalinDari, 'sk1'); assert.equal(a.data.batas, '')
  for (const x of ['id', 'dosenUid', 'createdAt', 'kunci']) assert.ok(!(x in a.data), x)
  assert.deepEqual(a.kunci, T.kunci)
  assert.notEqual(a.data.langkah, asal.langkah) // salinan, bukan referensi
  assert.match(salinSkenario(asal, T.kunci, { kelasId: 'k1' }).data.judul, /\(salinan\)$/)

  const b = salinSkenario(asal, T.kunci, { kelasId: 'k2', geser: { dari: 2026, ke: 2027 } })
  assert.equal(b.data.batas, '2027-06-30')
  assert.ok(b.data.judul.includes('2027') && !b.data.judul.includes('2026'))
  assert.ok(b.data.langkah.every((l) => !l.narasi.includes('2026')))
  assert.equal(b.kunci.l1.tanggal, '2027-03-15'); assert.equal(b.kunci.l1.nomorDokumen, 'NH-01/2027')
  assert.equal(b.kunci.l4.target.nup, 2); assert.equal(b.kunci.l1.nilai, 15000000) // angka tidak diubah
  assert.equal(b.kunci.l2.nomorDokumen, '240401/2027') // tahun di dalam nomor tetap terganti utuh
  assert.throws(() => salinSkenario(asal, T.kunci, {}), /kelas tujuan/)
})
