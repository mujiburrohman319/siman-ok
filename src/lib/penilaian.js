// Penilaian otomatis skenario kasus: jawaban mahasiswa (transaksi yang dibukukan) dibandingkan dengan kunci.
// Fungsi murni — diuji di tests/penilaian.test.js.
import { JENIS_TRANSAKSI } from './bmn.js'
import { JENIS_MUTASI } from './persediaan.js'
import { cocokkanTiket } from './penilaianProses.js'

/** Konversi angka ke huruf. Sesuaikan dengan pedoman akademik kampus bila berbeda. */
export const SKALA_HURUF = [[80, 'A'], [75, 'AB'], [70, 'B'], [65, 'BC'], [60, 'C'], [50, 'D'], [0, 'E']]
export const huruf = (n) => SKALA_HURUF.find(([b]) => n >= b)[1]

export const SUMBER_RUBRIK = {
  otomatis: 'Otomatis dari langkah skenario',
  wasdal: 'Skor kepatuhan wasdal',
  proses: 'Skor proses (tiket & laporan wasdal)',
  manual: 'Dinilai dosen',
}

const norm = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const kelompok = (jenis) => JENIS_TRANSAKSI[jenis]?.kelompok

/**
 * Kriteria yang dinilai untuk satu kunci. Bobot dinormalisasi ke kriteria yang berlaku.
 * kunci: { jenis, tanggal, nomorDokumen, kodeBarang?, target?: {kodeBarang, nup}, nilai?, kondisiBaru? }
 */
function kriteria(kunci, t) {
  const k = []
  const add = (nama, bobot, harap, dapat, ok) => k.push({ nama, bobot, harap, dapat, ok })
  add('Jenis transaksi', 35, JENIS_TRANSAKSI[kunci.jenis]?.nama || kunci.jenis, t ? t.namaJenis || t.jenis : '—', !!t && t.jenis === kunci.jenis)
  add('Tanggal', 15, kunci.tanggal, t?.tanggal || '—', !!t && t.tanggal === kunci.tanggal)
  if (kelompok(kunci.jenis) === 'tambah' || !kunci.target) {
    add('Kode barang', 20, kunci.kodeBarang || '—', t?.kodeBarang || '—', !!t && (!kunci.kodeBarang || t.kodeBarang === kunci.kodeBarang))
  } else {
    const h = `${kunci.target.kodeBarang} NUP ${kunci.target.nup}`
    add('Barang yang ditransaksikan', 20, h, t ? `${t.kodeBarang} NUP ${t.nup}` : '—', !!t && t.kodeBarang === kunci.target.kodeBarang && Number(t.nup) === Number(kunci.target.nup))
  }
  if (kunci.nilai !== undefined && kunci.nilai !== null && kunci.nilai !== '') {
    add('Nilai', 20, Number(kunci.nilai), t ? Number(t.nilai) : '—', !!t && Number(t.nilai) === Number(kunci.nilai))
  }
  if (kunci.kondisiBaru) add('Kondisi baru', 20, kunci.kondisiBaru, t?.kondisiBaru || '—', !!t && t.kondisiBaru === kunci.kondisiBaru)
  add('Nomor dokumen sumber', 10, kunci.nomorDokumen || '—', t?.dokumen?.nomor || '—', !!t && (!kunci.nomorDokumen || norm(t.dokumen?.nomor) === norm(kunci.nomorDokumen)))
  return k
}

/**
 * Kriteria langkah persediaan. kunci: { tipe:'persediaan', jenis (JENIS_MUTASI), tanggal, kodeBarang, qty, nilai?, nomorDokumen }
 * m = dokumen mutasiPersediaan (jenis, tanggal, kode, qty, nilai FIFO, dokumen). Nilai keluar menguji pemahaman FIFO.
 */
function kriteriaPersediaan(kunci, m) {
  const k = []
  const add = (nama, bobot, harap, dapat, ok) => k.push({ nama, bobot, harap, dapat, ok })
  add('Jenis mutasi', 30, JENIS_MUTASI[kunci.jenis]?.nama || kunci.jenis, m ? m.namaJenis || m.jenis : '—', !!m && m.jenis === kunci.jenis)
  add('Tanggal', 15, kunci.tanggal, m?.tanggal || '—', !!m && m.tanggal === kunci.tanggal)
  add('Barang persediaan', 20, kunci.kodeBarang || '—', m ? `${m.kode}${m.nama ? ` ${m.nama}` : ''}` : '—', !!m && (!kunci.kodeBarang || m.kode === kunci.kodeBarang))
  if (kunci.qty !== undefined && kunci.qty !== null && kunci.qty !== '') add('Kuantitas', 15, Number(kunci.qty), m ? Number(m.qty) : '—', !!m && Number(m.qty) === Number(kunci.qty))
  if (kunci.nilai !== undefined && kunci.nilai !== null && kunci.nilai !== '') {
    add(JENIS_MUTASI[kunci.jenis]?.arah === 'keluar' ? 'Nilai keluar (FIFO)' : 'Nilai', 15, Number(kunci.nilai), m ? Number(m.nilai) : '—', !!m && Number(m.nilai) === Number(kunci.nilai))
  }
  add('Nomor dokumen sumber', 10, kunci.nomorDokumen || '—', m?.dokumen?.nomor || '—', !!m && (!kunci.nomorDokumen || norm(m.dokumen?.nomor) === norm(kunci.nomorDokumen)))
  return k
}

const skorDari = (k) => {
  const total = k.reduce((s, x) => s + x.bobot, 0)
  return total ? k.reduce((s, x) => s + (x.ok ? x.bobot : 0), 0) / total : 0
}

/**
 * Cocokkan setiap langkah dengan satu transaksi (sekali pakai). Urutan pencarian kandidat:
 * nomor dokumen + jenis sama → nomor dokumen sama → jenis + tanggal sama. Dari kandidat dipilih skor tertinggi.
 * @returns {{id, skor:number, transaksiId:string|null, kriteria:object[]}[]}
 */
export function nilaiLangkah(langkah, kunciMap, transaksi, { tiket = [], aset = [], mutasiPersediaan = [] } = {}) {
  const terpakai = new Set()
  const tiketTerpakai = new Set()
  const mutasiTerpakai = new Set()
  const asetMap = Object.fromEntries(aset.map((a) => [a.id, a]))
  return langkah.map((l) => {
    const kunci = kunciMap?.[l.id]
    if (kunci?.tipe === 'tiket') {
      if (!kunci.jenisUsulan) return { id: l.id, skor: 0, tiketId: null, kriteria: [], tanpaKunci: true }
      const h = cocokkanTiket(kunci, tiket, asetMap, tiketTerpakai)
      if (h.tiketId) tiketTerpakai.add(h.tiketId)
      return { id: l.id, tipe: 'tiket', skor: h.skor, tiketId: h.tiketId, kriteria: h.kriteria }
    }
    if (kunci?.tipe === 'persediaan') {
      if (!kunci.jenis) return { id: l.id, tipe: 'persediaan', skor: 0, mutasiId: null, kriteria: [], tanpaKunci: true }
      const h = cocokkan(kunci, mutasiPersediaan.filter((m) => !mutasiTerpakai.has(m.id)), kriteriaPersediaan)
      if (h.dok) mutasiTerpakai.add(h.dok.id)
      return { id: l.id, tipe: 'persediaan', skor: h.skor, mutasiId: h.dok?.id || null, kriteria: h.kriteria }
    }
    if (!kunci?.jenis) return { id: l.id, skor: 0, transaksiId: null, kriteria: [], tanpaKunci: true }
    const h = cocokkan(kunci, transaksi.filter((t) => !terpakai.has(t.id)), kriteria)
    if (h.dok) terpakai.add(h.dok.id)
    return { id: l.id, skor: h.skor, transaksiId: h.dok?.id || null, kriteria: h.kriteria }
  })
}

/** Kandidat: nomor dokumen + jenis sama → nomor dokumen sama → jenis + tanggal sama; dipilih skor tertinggi. */
function cocokkan(kunci, bebas, fnKriteria) {
  const nomor = norm(kunci.nomorDokumen)
  const kandidat = [
    bebas.filter((t) => nomor && norm(t.dokumen?.nomor) === nomor && t.jenis === kunci.jenis),
    bebas.filter((t) => nomor && norm(t.dokumen?.nomor) === nomor),
    bebas.filter((t) => t.jenis === kunci.jenis && t.tanggal === kunci.tanggal),
  ].find((l) => l.length) || []
  let terbaik = null
  for (const t of kandidat) {
    const k = fnKriteria(kunci, t)
    const s = skorDari(k)
    if (!terbaik || s > terbaik.skor) terbaik = { dok: t, kriteria: k, skor: s }
  }
  return terbaik || { dok: null, kriteria: fnKriteria(kunci, null), skor: 0 }
}

/**
 * Nilai akhir satu satker untuk satu skenario.
 * rubrik: [{id, kode, uraian, bobot, sumber: 'otomatis'|'wasdal'|'proses'|'manual'}]
 * langkah: [{id, narasi, rubrikId, bobot}]
 * manual: {rubrikId: 0..100}; skorWasdal: 0..100; skorProses: 0..100|null (lihat penilaianProses.js)
 * tiket: ringkasTiket(...) + dokumen[] untuk langkah bertipe tiket; aset: daftar aset satker;
 * mutasiPersediaan: mutasi persediaan satker untuk langkah bertipe persediaan
 */
export function nilaiSkenario({ rubrik = [], langkah = [] }, kunciMap, transaksi, { manual = {}, skorWasdal = 0, skorProses = null, tiket = [], aset = [], mutasiPersediaan = [] } = {}) {
  const hasilLangkah = nilaiLangkah(langkah, kunciMap, transaksi, { tiket, aset, mutasiPersediaan })
  const perRubrik = rubrik.map((r) => {
    let skor = null
    if (r.sumber === 'manual') skor = manual[r.id] === undefined || manual[r.id] === '' ? null : Math.max(0, Math.min(100, Number(manual[r.id])))
    else if (r.sumber === 'wasdal') skor = skorWasdal
    else if (r.sumber === 'proses') skor = skorProses
    else {
      const ls = langkah.map((l, i) => ({ l, h: hasilLangkah[i] })).filter(({ l }) => l.rubrikId === r.id)
      const b = ls.reduce((s, { l }) => s + (Number(l.bobot) || 1), 0)
      skor = b ? (ls.reduce((s, { l, h }) => s + (Number(l.bobot) || 1) * h.skor, 0) / b) * 100 : null
    }
    return { id: r.id, kode: r.kode, uraian: r.uraian, bobot: Number(r.bobot) || 0, sumber: r.sumber, skor: skor === null ? null : Math.round(skor * 100) / 100 }
  })
  const dinilai = perRubrik.filter((r) => r.skor !== null && r.bobot > 0)
  const totalBobot = dinilai.reduce((s, r) => s + r.bobot, 0)
  const total = totalBobot ? Math.round((dinilai.reduce((s, r) => s + r.bobot * r.skor, 0) / totalBobot) * 100) / 100 : 0
  const lengkap = perRubrik.every((r) => r.skor !== null || !r.bobot)
  return { langkah: hasilLangkah, rubrik: perRubrik, total, huruf: huruf(total), lengkap }
}

const id = (p, i) => `${p}${i + 1}`

/** Contoh skenario siap pakai, berbasis data contoh satker (Kelas & Satker → Isi data contoh). */
export function templatSkenario(tahun = new Date().getFullYear()) {
  const rubrik = [
    { id: 'r1', kode: 'Sub-CPMK 1', uraian: 'Membukukan perolehan BMN sesuai dokumen sumber', bobot: 35, sumber: 'otomatis' },
    { id: 'r2', kode: 'Sub-CPMK 2', uraian: 'Membukukan perubahan kondisi, nilai, dan reklasifikasi BMN', bobot: 35, sumber: 'otomatis' },
    { id: 'r3', kode: 'Sub-CPMK 3', uraian: 'Menjaga ketertiban penatausahaan (hasil wasdal)', bobot: 15, sumber: 'wasdal' },
    { id: 'r4', kode: 'Sub-CPMK 4', uraian: 'Menganalisis dampak transaksi pada LBKP dan neraca (dinilai dosen)', bobot: 15, sumber: 'manual' },
  ]
  const data = [
    ['r1', `Pada 15 Maret ${tahun} satker menerima hibah 1 unit laptop dari PT Sambas Digital senilai Rp15.000.000 berdasarkan Naskah Hibah nomor NH-01/${tahun}. Laptop ditempatkan di R. Prodi ASP.`,
      { jenis: 'hibah_masuk', tanggal: `${tahun}-03-15`, kodeBarang: '3.10.01.02.002', nilai: 15000000, nomorDokumen: `NH-01/${tahun}` }],
    ['r1', `Pada 2 April ${tahun} satker membeli 1 unit printer seharga Rp3.500.000. SP2D nomor 240401/${tahun} terbit pada tanggal yang sama.`,
      { jenis: 'pembelian', tanggal: `${tahun}-04-02`, kodeBarang: '3.10.02.03.003', nilai: 3500000, nomorDokumen: `240401/${tahun}` }],
    ['r1', `Pada 8 April ${tahun} satker membeli 1 meja kerja pegawai seharga Rp750.000 (kuitansi KW-08/${tahun}). Perhatikan batas kapitalisasi.`,
      { jenis: 'pembelian', tanggal: `${tahun}-04-08`, kodeBarang: '3.05.01.05.010', nilai: 750000, nomorDokumen: `KW-08/${tahun}` }],
    ['r2', `Pada 10 Mei ${tahun} pemeriksaan kondisi (BA-PK-01/${tahun}) menyatakan Laptop NUP 2 rusak berat. Catat perubahan kondisinya.`,
      { jenis: 'koreksi_kondisi', tanggal: `${tahun}-05-10`, target: { kodeBarang: '3.10.01.02.002', nup: 2 }, kondisiBaru: 'RB', nomorDokumen: `BA-PK-01/${tahun}` }],
    ['r2', `Berdasarkan berita acara yang sama, pada 11 Mei ${tahun} Laptop NUP 2 dikeluarkan dari neraca ke Daftar Barang Rusak Berat.`,
      { jenis: 'reklasifikasi_rusak_berat', tanggal: `${tahun}-05-11`, target: { kodeBarang: '3.10.01.02.002', nup: 2 }, nomorDokumen: `BA-PK-01/${tahun}` }],
    ['r2', `Pada 20 Juni ${tahun} renovasi Gedung Kantor (NUP 1) selesai dengan nilai Rp450.000.000 dan menambah masa manfaat. SP2D nomor 240620/${tahun}.`,
      { jenis: 'pengembangan_nilai', tanggal: `${tahun}-06-20`, target: { kodeBarang: '4.01.01.01.001', nup: 1 }, nilai: 450000000, nomorDokumen: `240620/${tahun}` }],
  ]
  const langkah = data.map(([rubrikId, narasi], i) => ({ id: id('l', i), narasi, rubrikId, bobot: 1 }))
  const kunci = Object.fromEntries(data.map(([, , k], i) => [id('l', i), k]))
  return {
    judul: `Kasus Semester I ${tahun}: Mutasi BMN Satker`,
    petunjuk: 'Bukukan setiap peristiwa di menu Transaksi BMN. Isi nomor dokumen persis seperti pada soal agar jawaban dapat dikenali. Setelah selesai, periksa LBKP Semester I dan menu Wasdal.',
    rubrik, langkah, kunci,
  }
}

/**
 * Templat skenario persediaan (FIFO, opname, usang), berbasis persediaan contoh satker
 * (Persediaan → Isi data contoh: saldo awal 31 Desember tahun lalu — kertas 40 rim @Rp52.000, tinta 12 botol @Rp95.000).
 */
export function templatSkenarioPersediaan(tahun = new Date().getFullYear()) {
  const rubrik = [
    { id: 'r1', kode: 'Sub-CPMK 1', uraian: 'Membukukan mutasi persediaan sesuai dokumen sumber dengan metode FIFO', bobot: 70, sumber: 'otomatis' },
    { id: 'r2', kode: 'Sub-CPMK 2', uraian: 'Menyajikan LBKP persediaan dan menjelaskan hasil opname (dinilai dosen)', bobot: 30, sumber: 'manual' },
  ]
  const KERTAS = '1.01.03.01.002'
  const TINTA = '1.01.03.01.005'
  const data = [
    [`Pada 5 Januari ${tahun} satker membeli 20 rim kertas HVS A4 seharga Rp55.000 per rim. SP2D nomor 240105/${tahun}.`,
      { tipe: 'persediaan', jenis: 'pembelian', tanggal: `${tahun}-01-05`, kodeBarang: KERTAS, qty: 20, nilai: 1_100_000, nomorDokumen: `240105/${tahun}` }],
    [`Pada 20 Januari ${tahun} bagian umum memakai 50 rim kertas berdasarkan Bukti Pengeluaran Persediaan BPP-01/${tahun}. Nilai keluar dihitung FIFO.`,
      { tipe: 'persediaan', jenis: 'pemakaian', tanggal: `${tahun}-01-20`, kodeBarang: KERTAS, qty: 50, nilai: 40 * 52_000 + 10 * 55_000, nomorDokumen: `BPP-01/${tahun}` }],
    [`Pada 15 Juni ${tahun} pemeriksaan gudang menemukan 2 botol tinta printer rusak (Berita Acara BA-RSK-01/${tahun}). Keluarkan dari persediaan.`,
      { tipe: 'persediaan', jenis: 'usang', tanggal: `${tahun}-06-15`, kodeBarang: TINTA, qty: 2, nilai: 2 * 95_000, nomorDokumen: `BA-RSK-01/${tahun}` }],
    [`Opname fisik 30 Juni ${tahun} (BA-OP-01/${tahun}) menghitung kertas HVS tinggal 8 rim. Bukukan hasil opname di menu Persediaan → Opname fisik.`,
      { tipe: 'persediaan', jenis: 'selisih_kurang', tanggal: `${tahun}-06-30`, kodeBarang: KERTAS, qty: 2, nilai: 2 * 55_000, nomorDokumen: `BA-OP-01/${tahun}` }],
  ]
  const langkah = data.map(([narasi], i) => ({ id: id('p', i), narasi, rubrikId: 'r1', bobot: 1 }))
  const kunci = Object.fromEntries(data.map(([, k], i) => [id('p', i), k]))
  return {
    judul: `Kasus Semester I ${tahun}: Persediaan`,
    petunjuk: 'Isi data contoh persediaan bila belum ada (menu Persediaan). Bukukan setiap peristiwa secara kronologis di menu Persediaan; isi nomor dokumen persis seperti pada soal. Setelah selesai, periksa LBKP Persediaan Semester I.',
    rubrik, langkah, kunci,
  }
}

/** Tahun yang paling sering dipakai tanggal kunci jawaban (dasar "geser tahun" saat menyalin). */
export function tahunSkenario(kunci = {}) {
  const hitung = {}
  for (const k of Object.values(kunci)) for (const t of [k?.tanggal, k?.batas]) if (/^\d{4}-/.test(t || '')) hitung[t.slice(0, 4)] = (hitung[t.slice(0, 4)] || 0) + 1
  const [th] = Object.entries(hitung).sort((a, b) => b[1] - a[1])[0] || []
  return th ? Number(th) : null
}

/**
 * Salinan skenario untuk kelas lain (atau kelas yang sama). Hasil selalu draf, tanpa nilai; kunci ikut disalin.
 * geser = {dari, ke}: ganti tahun pada tanggal kunci, nomor dokumen, judul, petunjuk, narasi, dan batas pengerjaan.
 * @returns {{data:object, kunci:object}} siap untuk simpanSkenario(null, data, kunci, uid)
 */
export function salinSkenario(s, kunci = {}, { kelasId, judul, geser = null } = {}) {
  if (!kelasId) throw new Error('Pilih kelas tujuan')
  const ganti = geser && geser.dari && geser.ke && Number(geser.dari) !== Number(geser.ke)
    ? (v) => (typeof v === 'string' ? v.replace(new RegExp(`(?<!\\d)${geser.dari}(?!\\d)`, 'g'), String(geser.ke)) : v)
    : (v) => v
  const gantiObj = (o) => (o && typeof o === 'object' && !Array.isArray(o)
    ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? gantiObj(v) : ganti(v)]))
    : o)
  const data = {
    judul: (judul || '').trim() || (kelasId === s.kelasId ? `${ganti(s.judul)} (salinan)` : ganti(s.judul)),
    petunjuk: ganti(s.petunjuk || ''),
    batas: s.batas && ganti(s.batas) !== s.batas ? ganti(s.batas) : '',
    status: 'draft',
    kelasId,
    rubrik: (s.rubrik || []).map((r) => ({ ...r })),
    langkah: (s.langkah || []).map((l) => ({ ...l, narasi: ganti(l.narasi || '') })),
    disalinDari: s.id || null,
  }
  const k = Object.fromEntries(data.langkah.map((l) => [l.id, gantiObj(kunci[l.id] || {})]))
  return { data, kunci: k }
}
