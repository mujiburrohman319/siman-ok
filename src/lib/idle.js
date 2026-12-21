// Penertiban BMN idle (simulasi alur penetapan & penyerahan BMN idle kepada Pengelola Barang).
// Fungsi murni — diuji di tests/r5a.test.js. Status dan peran wajib sama dengan TRANSISI_IDLE() di firestore.rules.
export class IdleError extends Error {}

export const STATUS_IDLE = {
  identifikasi: { label: 'Identifikasi KPKNL', tone: 'slate' },
  klarifikasi: { label: 'Menunggu jawaban satker', tone: 'amber' },
  dijawab: { label: 'Jawaban satker diterima', tone: 'blue' },
  ditetapkan: { label: 'Ditetapkan sebagai BMN idle', tone: 'violet' },
  diserahkan: { label: 'Diserahkan kepada Pengelola', tone: 'teal', akhir: true },
  tidak_idle: { label: 'Bukan BMN idle (digunakan kembali)', tone: 'teal', akhir: true },
}

/** pihak: 'pengelola' = dosen/analis KPKNL yang ditugaskan; 'satker' = anggota satker. */
export const AKSI_IDLE = [
  { kode: 'klarifikasi', label: 'Kirim surat klarifikasi', dari: 'identifikasi', ke: 'klarifikasi', pihak: 'pengelola' },
  { kode: 'jawab', label: 'Kirim jawaban klarifikasi', dari: 'klarifikasi', ke: 'dijawab', pihak: 'satker' },
  { kode: 'tetapkan', label: 'Tetapkan BMN idle', dari: 'dijawab', ke: 'ditetapkan', pihak: 'pengelola' },
  { kode: 'batalkan', label: 'Terima alasan — bukan idle', dari: 'dijawab', ke: 'tidak_idle', pihak: 'pengelola' },
  { kode: 'serahkan', label: 'Serahkan kepada Pengelola (BAST)', dari: 'ditetapkan', ke: 'diserahkan', pihak: 'satker' },
]

export const PILIHAN_JAWABAN = {
  digunakan: 'Masih/akan digunakan untuk tugas dan fungsi',
  tidak_digunakan: 'Tidak digunakan; bersedia diserahkan',
}

export const nomorIdle = (kodeSatker, tahun, urut) => `IDL-${kodeSatker}-${tahun}-${String(urut).padStart(3, '0')}`
export const transisiIdleRules = () => AKSI_IDLE.map((a) => `${a.dari}>${a.ke}:${a.pihak}`)

const wajib = (v, pesan) => { if (!v || !String(v).trim()) throw new IdleError(pesan) }

/**
 * Validasi aksi + data isian, mengembalikan patch dokumen idle (tanpa riwayat/waktu).
 * isi: klarifikasi {nomor, tanggal, batasJawab}; jawab {pilihan, alasan, rencana}; tetapkan {nomor, tanggal};
 *      batalkan {catatan}; serahkan {nomor, tanggal} (BAST).
 */
export function terapkanAksiIdle(dok, kode, pihak, isi = {}) {
  const a = AKSI_IDLE.find((x) => x.kode === kode)
  if (!a) throw new IdleError(`Aksi tidak dikenal: ${kode}`)
  if (dok.status !== a.dari) throw new IdleError(`Aksi "${a.label}" hanya pada status ${STATUS_IDLE[a.dari].label}`)
  if (pihak !== a.pihak) throw new IdleError(`Aksi "${a.label}" dilakukan ${a.pihak === 'satker' ? 'satker' : 'Pengelola Barang/KPKNL'}`)
  const patch = { status: a.ke }
  if (kode === 'klarifikasi') {
    wajib(isi.nomor, 'Nomor surat klarifikasi wajib diisi'); wajib(isi.tanggal, 'Tanggal surat wajib diisi'); wajib(isi.batasJawab, 'Batas jawaban wajib diisi')
    if (isi.batasJawab < isi.tanggal) throw new IdleError('Batas jawaban tidak boleh sebelum tanggal surat')
    patch.klarifikasi = { nomor: isi.nomor.trim(), tanggal: isi.tanggal, batasJawab: isi.batasJawab }
  }
  if (kode === 'jawab') {
    if (!PILIHAN_JAWABAN[isi.pilihan]) throw new IdleError('Pilih jawaban klarifikasi')
    wajib(isi.alasan, 'Alasan/penjelasan wajib diisi')
    if (isi.pilihan === 'digunakan') wajib(isi.rencana, 'Rencana penggunaan wajib diisi bila BMN masih digunakan')
    patch.jawaban = { pilihan: isi.pilihan, alasan: isi.alasan.trim(), rencana: (isi.rencana || '').trim(), tanggal: isi.tanggal || null }
  }
  if (kode === 'tetapkan') {
    wajib(isi.nomor, 'Nomor keputusan penetapan wajib diisi'); wajib(isi.tanggal, 'Tanggal penetapan wajib diisi')
    patch.penetapan = { nomor: isi.nomor.trim(), tanggal: isi.tanggal }
  }
  if (kode === 'batalkan') {
    if (dok.jawaban?.pilihan !== 'digunakan') throw new IdleError('Hanya bila satker menyatakan BMN masih digunakan')
    wajib(isi.catatan, 'Catatan alasan penerimaan wajib diisi')
    patch.catatanPengelola = isi.catatan.trim()
  }
  if (kode === 'serahkan') {
    wajib(isi.nomor, 'Nomor BAST penyerahan wajib diisi'); wajib(isi.tanggal, 'Tanggal BAST wajib diisi')
    patch.bast = { nomor: isi.nomor.trim(), tanggal: isi.tanggal }
  }
  return patch
}

/** Jatuh tempo jawaban satker. */
export const lewatBatasJawab = (dok, hariIni = new Date().toISOString().slice(0, 10)) => dok.status === 'klarifikasi' && !!dok.klarifikasi?.batasJawab && hariIni > dok.klarifikasi.batasJawab

/** Aset berstatus idle yang belum punya proses idle berjalan (kandidat identifikasi). */
export function kandidatIdle(aset, prosesAda = []) {
  const berjalan = new Set(prosesAda.filter((p) => !STATUS_IDLE[p.status]?.akhir).map((p) => p.asetId))
  return aset.filter((a) => a.status === 'aktif' && a.statusPenggunaan === 'idle' && !berjalan.has(a.id))
}
