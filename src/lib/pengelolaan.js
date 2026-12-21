// Pengelolaan BMN tiga tahap (R4b): permohonan (satker) → penetapan/SK (KPKNL) → tindak lanjut (satker).
// Fungsi murni tanpa Firebase, diuji di tests/pengelolaan.test.js.
// Angka matriks kewenangan dan daftar dokumen adalah CONTOH LATIHAN, bukan angka/daftar regulasi;
// dosen menyesuaikan matriks di menu Referensi (referensi/config.kewenangan).
import { JENIS_USULAN } from './bmn.js'

export class PengelolaanError extends Error {}

// ---------------------------------------------------------------- matriks kewenangan
export const PEMUTUS = {
  pengguna_barang: 'Pengguna Barang',
  kpknl: 'Kepala KPKNL',
  kanwil: 'Kepala Kanwil DJKN',
  direktur: 'Direktur Jenderal Kekayaan Negara',
  menteri: 'Menteri Keuangan',
}

const M = 1_000_000_000
/** Baris dicocokkan menurut jenis usulan (lebih spesifik) lalu grup; rentang [nilaiMin, nilaiMaks) atas nilai perolehan. */
export const KEWENANGAN_DEFAULT = [
  { jenis: 'Penggunaan', nilaiMin: 0, nilaiMaks: 100_000_000, pemutus: 'pengguna_barang' },
  { jenis: 'Penggunaan', nilaiMin: 100_000_000, nilaiMaks: null, pemutus: 'kpknl' },
  { jenis: 'Pemanfaatan', nilaiMin: 0, nilaiMaks: 10 * M, pemutus: 'kpknl' },
  { jenis: 'Pemanfaatan', nilaiMin: 10 * M, nilaiMaks: null, pemutus: 'kanwil' },
  { jenis: 'ksp', nilaiMin: 0, nilaiMaks: null, pemutus: 'direktur' },
  { jenis: 'bgs_bsg', nilaiMin: 0, nilaiMaks: null, pemutus: 'direktur' },
  { jenis: 'Pemindahtanganan', nilaiMin: 0, nilaiMaks: 1 * M, pemutus: 'kpknl' },
  { jenis: 'Pemindahtanganan', nilaiMin: 1 * M, nilaiMaks: 10 * M, pemutus: 'kanwil' },
  { jenis: 'Pemindahtanganan', nilaiMin: 10 * M, nilaiMaks: 100 * M, pemutus: 'direktur' },
  { jenis: 'Pemindahtanganan', nilaiMin: 100 * M, nilaiMaks: null, pemutus: 'menteri' },
  { jenis: 'Penghapusan', nilaiMin: 0, nilaiMaks: 100_000_000, pemutus: 'pengguna_barang' },
  { jenis: 'Penghapusan', nilaiMin: 100_000_000, nilaiMaks: 1 * M, pemutus: 'kpknl' },
  { jenis: 'Penghapusan', nilaiMin: 1 * M, nilaiMaks: null, pemutus: 'kanwil' },
]

const cocokNilai = (b, n) => n >= Number(b.nilaiMin || 0) && (b.nilaiMaks === null || b.nilaiMaks === '' || b.nilaiMaks === undefined || n < Number(b.nilaiMaks))

/** Kesimpulan batasan kewenangan: siapa yang berwenang memutus permohonan jenis × nilai. */
export function pemutusUsulan(jenis, nilai, matriks) {
  const rows = matriks?.length ? matriks : KEWENANGAN_DEFAULT
  const n = Number(nilai) || 0
  const grup = JENIS_USULAN[jenis]?.grup
  const b = rows.find((r) => r.jenis === jenis && cocokNilai(r, n)) || rows.find((r) => r.jenis === grup && cocokNilai(r, n))
  const kode = b?.pemutus || 'kpknl'
  return { kode, label: PEMUTUS[kode] || kode, baris: b || null }
}

/** Validasi baris matriks yang disunting dosen. Mengembalikan daftar pesan galat (kosong = sah). */
export function validasiMatriks(rows) {
  const out = []
  const jenisSah = new Set([...Object.keys(JENIS_USULAN), ...Object.values(JENIS_USULAN).map((j) => j.grup)])
  rows.forEach((r, i) => {
    const n = `Baris ${i + 1}`
    if (!jenisSah.has(r.jenis)) out.push(`${n}: jenis/grup "${r.jenis}" tidak dikenal`)
    if (!PEMUTUS[r.pemutus]) out.push(`${n}: pemutus tidak dikenal`)
    if (!(Number(r.nilaiMin) >= 0)) out.push(`${n}: nilai minimum tidak sah`)
    if (r.nilaiMaks !== null && r.nilaiMaks !== '' && !(Number(r.nilaiMaks) > Number(r.nilaiMin))) out.push(`${n}: nilai maksimum harus lebih besar dari minimum`)
  })
  return out
}

// ---------------------------------------------------------------- dokumen per tahap
export const DOKUMEN_LAIN = 'Dokumen Lainnya'
const PERMOHONAN = {
  psp: ['Daftar Barang'],
  penggunaan_sementara: ['Daftar Barang', 'Surat Pernyataan Penggunaan Sementara'],
  alih_status: ['Daftar Barang', 'Surat Kesediaan Penerima'],
  sewa: ['Surat Pernyataan Calon Penyewa', 'Perhitungan Nilai Sewa'],
  pinjam_pakai: ['Surat Permohonan Peminjam'],
  ksp: ['Kajian Kelayakan KSP'],
  bgs_bsg: ['Kajian Kelayakan BGS/BSG'],
  penjualan: ['Daftar Barang', 'Berita Acara Penelitian'],
  tukar_menukar: ['Daftar Barang', 'Surat Penawaran Mitra'],
  hibah: ['Daftar Barang', 'Surat Permohonan Penerima Hibah'],
  pmpp: ['Daftar Barang', 'Kajian PMPP'],
  pemusnahan: ['Berita Acara Penelitian', 'Foto Barang'],
  penghapusan: ['Berita Acara Penelitian', 'Surat Keterangan Hilang/Rusak'],
}

// ---------------------------------------------------------------- tindak lanjut
const dok = (kode, label) => ({ kode, label, tipe: 'dokumen', dok: label })
const BILLING = { kode: 'billing', label: 'Kode billing PNBP diterbitkan', tipe: 'billing' }
const SETORAN = { kode: 'setoran', label: 'Setoran PNBP (NTPN)', tipe: 'setoran' }
const BUKUKAN = { kode: 'bukukan', label: 'Transaksi pengurangan dibukukan', tipe: 'bukukan' }
const CATAT = { kode: 'catat', label: 'Status penggunaan aset diperbarui', tipe: 'otomatis' }
const LELANG = { kode: 'lelang', label: 'Lelang: nilai limit & risalah lelang', tipe: 'lelang' }

const TL = {
  psp: [CATAT],
  penggunaan_sementara: [CATAT],
  alih_status: [dok('bast', 'BAST Alih Status'), BUKUKAN],
  sewa: [CATAT, dok('perjanjian', 'Perjanjian Sewa'), BILLING, SETORAN],
  pinjam_pakai: [CATAT, dok('perjanjian', 'Perjanjian Pinjam Pakai')],
  ksp: [CATAT, dok('perjanjian', 'Perjanjian KSP'), BILLING, SETORAN],
  bgs_bsg: [CATAT, dok('perjanjian', 'Perjanjian BGS/BSG'), BILLING, SETORAN],
  penjualan: [LELANG, BILLING, SETORAN, BUKUKAN],
  tukar_menukar: [dok('bast', 'BAST Tukar Menukar'), BUKUKAN],
  hibah: [dok('bast', 'Naskah Hibah dan BAST'), BUKUKAN],
  pmpp: [dok('bast', 'BAST PMPP'), BUKUKAN],
  pemusnahan: [dok('ba', 'Berita Acara Pemusnahan'), BUKUKAN],
  penghapusan: [BUKUKAN],
}

/** Langkah tindak lanjut satker setelah SK terbit, berurutan. */
export const langkahTindakLanjut = (jenis) => TL[jenis] || []

/** Jenis dokumen yang wajib ada pada suatu tahap. */
export function dokumenWajib(jenis, tahap) {
  if (tahap === 'permohonan') return ['Surat Permohonan', ...(PERMOHONAN[jenis] || [])]
  if (tahap === 'penetapan') return ['Nota Analisis']
  if (tahap === 'tindak_lanjut') return langkahTindakLanjut(jenis).filter((l) => l.dok).map((l) => l.dok)
  return []
}

/** Pilihan jenis dokumen saat mengunggah pada tahap tertentu. */
export const pilihanDokumen = (jenis, tahap) => [...dokumenWajib(jenis, tahap), DOKUMEN_LAIN]

/** Dokumen wajib yang belum diunggah. lampiran = [{jenisDokumen}] */
export const dokumenKurang = (wajib, lampiran = []) => wajib.filter((w) => !lampiran.some((l) => l.jenisDokumen === w))

/**
 * Ringkasan tindak lanjut: status per langkah, langkah aktif (pertama yang belum selesai),
 * dan status keseluruhan belum | proses | selesai.
 */
export function ringkasTindakLanjut(jenis, tl = {}) {
  const langkah = langkahTindakLanjut(jenis).map((l) => ({ ...l, ...(tl[l.kode] || {}), selesai: !!tl[l.kode]?.selesai }))
  const aktif = langkah.find((l) => !l.selesai) || null
  const nSelesai = langkah.filter((l) => l.selesai).length
  const status = nSelesai === langkah.length ? 'selesai' : nSelesai === 0 && !langkah.some((l) => tl[l.kode]) ? 'belum' : 'proses'
  return { langkah, aktif, status, selesaiSemua: nSelesai === langkah.length }
}
export const LABEL_STATUS_TL = { belum: 'Belum selesai', proses: 'Dalam proses', selesai: 'Sudah selesai' }

/** Langkah hanya boleh dikerjakan berurutan. */
export function cekLangkahAktif(jenis, tl, kode) {
  const r = ringkasTindakLanjut(jenis, tl)
  if (!r.aktif) throw new PengelolaanError('Semua langkah tindak lanjut sudah selesai')
  if (r.aktif.kode !== kode) throw new PengelolaanError(`Selesaikan dulu langkah "${r.aktif.label}"`)
  return r.aktif
}

// ---------------------------------------------------------------- syarat aksi tiket
/**
 * Kekurangan yang menghalangi aksi tiket (kosong = boleh).
 * lampiran = dokumen tiket [{jenisDokumen}], tiket = {jenis, tindakLanjut}.
 */
export function syaratAksi(tiket, kodeAksi, lampiran = []) {
  const kurang = (tahap) => dokumenKurang(dokumenWajib(tiket.jenis, tahap), lampiran).map((d) => `Dokumen "${d}" belum diunggah`)
  if (kodeAksi === 'kirim' || kodeAksi === 'ajukan') return kurang('permohonan')
  if (kodeAksi === 'selesai_analisis' || kodeAksi === 'ambil_alih') return kurang('penetapan')
  if (kodeAksi === 'lapor_tl' || kodeAksi === 'selesai') {
    const r = ringkasTindakLanjut(tiket.jenis, tiket.tindakLanjut)
    return r.langkah.filter((l) => !l.selesai).map((l) => `Langkah tindak lanjut "${l.label}" belum selesai`)
  }
  return []
}

// ---------------------------------------------------------------- PNBP simulasi
/** Kode billing simulasi 15 digit, deterministik dari nomor tiket + urutan tagihan (diawali 8 = latihan). */
export function kodeBilling(nomorTiket, urut = 1) {
  let h = 2166136261
  for (const c of `${nomorTiket}#${urut}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  return `8${String(h).padStart(10, '0').slice(-10)}${String(urut).padStart(4, '0')}`
}

/** NTPN simulasi: 16 karakter huruf besar/angka. */
export function validasiNTPN(ntpn) {
  const s = String(ntpn || '').trim().toUpperCase()
  if (!/^[0-9A-Z]{16}$/.test(s)) throw new PengelolaanError('NTPN harus 16 karakter huruf/angka')
  return s
}

export const PERIODISITAS = { sekaligus: 'Sekaligus', tahunan: 'Tahunan', semesteran: 'Semesteran', bulanan: 'Bulanan' }

/** Jadwal pembayaran sederhana: total dibagi rata per periode dalam jangka waktu (pembulatan ke periode terakhir). */
export function jadwalPembayaran(total, durasiBulan, periodisitas, mulai) {
  const langkah = { sekaligus: Infinity, tahunan: 12, semesteran: 6, bulanan: 1 }[periodisitas] || Infinity
  const bulan = Math.max(1, Number(durasiBulan) || 1)
  const n = langkah === Infinity ? 1 : Math.ceil(bulan / langkah)
  const per = Math.floor(Number(total) / n)
  return Array.from({ length: n }, (_, i) => ({
    ke: i + 1,
    jatuhTempo: tambahBulan(mulai, langkah === Infinity ? 0 : i * langkah),
    nilai: i === n - 1 ? Number(total) - per * (n - 1) : per,
  }))
}

/** Lelang: harga laku tidak boleh di bawah nilai limit. */
export function validasiLelang({ nilaiLimit, hargaLaku, nomorRisalah }) {
  if (!(Number(nilaiLimit) > 0)) throw new PengelolaanError('Nilai limit wajib diisi')
  if (!String(nomorRisalah || '').trim()) throw new PengelolaanError('Nomor risalah lelang wajib diisi')
  if (!(Number(hargaLaku) >= Number(nilaiLimit))) throw new PengelolaanError('Harga laku lelang tidak boleh di bawah nilai limit')
}

/** Nilai PNBP yang ditagih untuk tiket ini. */
export function nilaiTagihan(tiket) {
  if (tiket.jenis === 'penjualan') return Number(tiket.tindakLanjut?.lelang?.hargaLaku) || 0
  if (tiket.jenis === 'sewa') return Number(tiket.data?.nilaiSewa) || 0
  return Number(tiket.data?.nilaiKontribusi) || 0
}

// ---------------------------------------------------------------- SK: jangka waktu & ralat
export function tambahBulan(tanggal, bulan) {
  const [y, m, d] = String(tanggal).slice(0, 10).split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + Number(bulan), 1))
  const akhirBulan = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  t.setUTCDate(Math.min(d, akhirBulan))
  return t.toISOString().slice(0, 10)
}

/** Jangka waktu pemanfaatan/penggunaan sementara sejak tanggal mulai. */
export const JENIS_BERJANGKA = ['sewa', 'pinjam_pakai', 'ksp', 'bgs_bsg', 'penggunaan_sementara']
export function jangkaWaktu(mulai, durasiBulan) {
  const bulan = Number(durasiBulan) || 0
  if (!mulai || !bulan) return null
  return { mulai, bulan, selesai: tambahBulan(mulai, bulan) }
}

/** Pengingat akhir jangka waktu: berjalan | segera (≤ ambangHari) | berakhir. */
export function statusJangkaWaktu(jw, hariIni = new Date().toISOString().slice(0, 10), ambangHari = 60) {
  if (!jw?.selesai) return null
  const sisa = Math.round((Date.parse(jw.selesai) - Date.parse(String(hariIni).slice(0, 10))) / 86400000)
  if (sisa < 0) return { kode: 'berakhir', label: `Berakhir ${-sisa} hari lalu`, sisaHari: sisa, tone: 'rose' }
  if (sisa <= ambangHari) return { kode: 'segera', label: `Berakhir ${sisa} hari lagi`, sisaHari: sisa, tone: 'amber' }
  return { kode: 'berjalan', label: `Berjalan, sisa ${sisa} hari`, sisaHari: sisa, tone: 'teal' }
}

/** Validasi data SK (persetujuan maupun perekaman SK lama). */
export function validasiSK({ nomor, tanggal }, hariIni = new Date().toISOString().slice(0, 10)) {
  if (!String(nomor || '').trim()) throw new PengelolaanError('Nomor SK wajib diisi')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || ''))) throw new PengelolaanError('Tanggal SK tidak sah')
  if (tanggal > String(hariIni).slice(0, 10)) throw new PengelolaanError('Tanggal SK tidak boleh melewati hari ini')
}

/**
 * Ralat persetujuan: hanya pada tahap tindak lanjut, sebelum ada setoran atau pembukuan,
 * dan harus benar-benar mengubah nomor atau tanggal SK.
 */
export function validasiRalat(tiket, baru, hariIni) {
  if (tiket.status !== '3.1') throw new PengelolaanError('Ralat hanya dapat dilakukan saat tiket pada tahap tindak lanjut satker')
  validasiSK(baru, hariIni)
  const tl = tiket.tindakLanjut || {}
  if (tl.setoran?.selesai || tl.bukukan?.selesai || tl.bukukan?.asetSelesai?.length) throw new PengelolaanError('SK tidak dapat diralat setelah PNBP disetor atau transaksi dibukukan')
  const k = tiket.keputusan || {}
  if (String(baru.nomor).trim() === k.nomorSK && baru.tanggal === k.tanggal) throw new PengelolaanError('Nomor dan tanggal SK tidak berubah')
}
