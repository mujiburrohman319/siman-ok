// Laporan Wasdal periodik (R4c): periode dibuka dosen, satker mengisi status per aset ketidaksesuaian, kirim dengan
// ketepatan waktu, konsolidasi Pengguna Barang, pemantauan (insidentil), dan penertiban BMN satker.
// Fungsi murni tanpa Firebase, diuji di tests/wasdalPeriodik.test.js. Temuan otomatis berasal dari temuanWasdal() (wasdal.js).

export class WasdalError extends Error {}

export const JENIS_PERIODE = { semester1: 'Semester I', semester2: 'Semester II', tahunan: 'Tahunan' }

/** Jenis ketidaksesuaian per aset (kode sama dengan temuanWasdal) + jenis manual/pemantauan. */
export const JENIS_KETIDAKSESUAIAN = {
  NUP_GANDA: 'Kode barang dan NUP ganda',
  TANAH_SERTIFIKAT: 'Tanah belum bersertifikat',
  RB_AKTIF: 'Rusak berat masih di neraca',
  BELUM_USUL_HAPUS: 'RB/hilang belum diusulkan penghapusan',
  BMN_IDLE: 'BMN idle',
  SEWA_PNBP: 'Sewa tanpa PNBP tercatat',
  SALAH_BUKU: 'Intra/ekstrakomptabel tidak sesuai',
  NILAI_NOL: 'Tercatat tanpa nilai',
  AAB_DOKUMEN: 'Dokumen kendaraan belum lengkap',
  HAPUS_TANPA_SK: 'Penghapusan tanpa SK',
  TANPA_LOKASI: 'Belum memiliki lokasi ruangan',
  TANGGAL_DEPAN: 'Transaksi bertanggal ke depan',
  FISIK_TIDAK_DITEMUKAN: 'Fisik tidak ditemukan',
  DIKUASAI_PIHAK_LAIN: 'Dikuasai pihak lain tanpa dasar',
  KONDISI_TIDAK_SESUAI: 'Kondisi fisik tidak sesuai catatan',
  LAINNYA: 'Ketidaksesuaian lainnya',
}
/** Jenis yang tidak terdeteksi sistem: penertibannya diselesaikan dengan surat/catatan, bukan hilangnya temuan. */
export const JENIS_MANUAL = ['FISIK_TIDAK_DITEMUKAN', 'DIKUASAI_PIHAK_LAIN', 'KONDISI_TIDAK_SESUAI', 'LAINNYA']

export const STATUS_ADMINISTRASI = { belum: 'Belum ditindaklanjuti', proses: 'Dalam proses koreksi', sudah: 'Sudah dikoreksi' }
export const STATUS_LAPANGAN = { ada_baik: 'Ada, kondisi baik', ada_rusak: 'Ada, rusak', tidak_ditemukan: 'Tidak ditemukan', pihak_lain: 'Dikuasai pihak lain' }
export const RENCANA_TL = {
  koreksi_pembukuan: 'Koreksi pembukuan', reklasifikasi: 'Reklasifikasi', usul_penghapusan: 'Usulan penghapusan',
  usul_psp: 'Usulan PSP/penggunaan', pemanfaatan: 'Usulan pemanfaatan', pengamanan: 'Pengamanan administrasi/fisik', lainnya: 'Lainnya',
}
export const BENTUK_PENERTIBAN = {
  koreksi_pembukuan: 'Koreksi pembukuan', reklasifikasi: 'Reklasifikasi', penghapusan: 'Usulan penghapusan',
  psp: 'Penetapan status penggunaan', pengamanan: 'Pengamanan administrasi/fisik', pemanfaatan: 'Penyelesaian pemanfaatan/PNBP',
}
export const STATUS_LAPORAN = {
  draft: { label: 'Draf satker', tone: 'slate' },
  dikirim: { label: 'Dikirim', tone: 'blue' },
  dikembalikan: { label: 'Dikembalikan untuk revisi', tone: 'amber' },
  diterima: { label: 'Diterima Pengguna Barang', tone: 'teal' },
}

// ---------------------------------------------------------------- waktu periode (WIB)
const WIB = '+07:00'
/** generateMs = awal hari tglGenerate (WIB); batasMs = akhir hari batasKirim (WIB). */
export function waktuPeriode(tglGenerate, batasKirim) {
  const generateMs = Date.parse(`${tglGenerate}T00:00:00${WIB}`)
  const batasMs = Date.parse(`${batasKirim}T23:59:59${WIB}`)
  if (!Number.isFinite(generateMs) || !Number.isFinite(batasMs)) throw new WasdalError('Tanggal periode tidak sah')
  if (batasMs < generateMs) throw new WasdalError('Batas kirim tidak boleh sebelum tanggal generate')
  return { generateMs, batasMs }
}

/** Tahap periode pada saat `nowMs`: sebelum_generate (boleh tambah manual) | pengisian | lewat_batas. */
export function tahapPeriode(periode, nowMs = Date.now()) {
  const { generateMs, batasMs } = waktuPeriode(periode.tglGenerate, periode.batasKirim)
  if (nowMs < generateMs) return 'sebelum_generate'
  return nowMs <= batasMs ? 'pengisian' : 'lewat_batas'
}

// ---------------------------------------------------------------- isi laporan
/** Baris otomatis dari temuanWasdal: {asetId: {jenis:[kode]}} — hanya temuan tingkat aset yang dikenal. */
export function barisOtomatis(temuan = []) {
  const out = {}
  for (const t of temuan) {
    if (!JENIS_KETIDAKSESUAIAN[t.kode]) continue
    for (const id of t.asetIds || []) (out[id] ||= { jenis: [] }).jenis.push(t.kode)
  }
  return out
}

/** Gabungan baris otomatis + manual dengan isiannya. */
export function barisLaporan(laporan = {}) {
  const ids = new Set([...Object.keys(laporan.otomatis || {}), ...Object.keys(laporan.manual || {})])
  return [...ids].map((asetId) => {
    const o = laporan.otomatis?.[asetId]
    const m = laporan.manual?.[asetId]
    return {
      asetId, otomatis: !!o, manual: !!m,
      jenis: [...new Set([...(o?.jenis || []), ...(m?.jenis || [])])],
      keterangan: m?.keterangan || '',
      isian: laporan.isian?.[asetId] || {},
    }
  })
}

export const isianLengkap = (isian = {}) => !!(isian.administrasi && isian.lapangan && isian.rencana)

/** Rekapan ketidaksesuaian per jenis: jumlah aset, berapa sudah dikoreksi. */
export function rekapKetidaksesuaian(baris) {
  const m = {}
  for (const b of baris) for (const j of b.jenis) {
    const r = (m[j] ||= { jenis: j, label: JENIS_KETIDAKSESUAIAN[j] || j, jumlah: 0, sudah: 0, otomatis: 0 })
    r.jumlah++
    if (b.isian.administrasi === 'sudah') r.sudah++
    if (b.otomatis) r.otomatis++
  }
  return Object.values(m).sort((a, b) => b.jumlah - a.jumlah)
}

/** Syarat kirim: sudah digenerate dan semua baris terisi lengkap. Mengembalikan daftar kekurangan. */
export function syaratKirim(laporan) {
  if (!laporan?.otomatis) return ['Laporan belum digenerate']
  if (!['draft', 'dikembalikan'].includes(laporan.status)) return ['Laporan sudah dikirim']
  const kurang = barisLaporan(laporan).filter((b) => !isianLengkap(b.isian))
  return kurang.length ? [`${kurang.length} aset belum diisi status administrasi, status lapangan, dan rencana tindak lanjut`] : []
}

/** Tambah baris manual: hanya sebelum tanggal generate. */
export function cekTambahManual(periode, nowMs = Date.now()) {
  if (tahapPeriode(periode, nowMs) !== 'sebelum_generate') throw new WasdalError('Penambahan aset manual hanya dapat dilakukan sebelum tanggal generate')
}

export const tepatWaktu = (dikirimMs, periode) => dikirimMs <= waktuPeriode(periode.tglGenerate, periode.batasKirim).batasMs

// ---------------------------------------------------------------- konsolidasi
/**
 * Konsolidasi Pengguna Barang untuk satu periode.
 * satker = [{id, kode, nama}], laporan = {satkerId: laporan}
 */
export function konsolidasi(satker, laporan, periode, nowMs = Date.now()) {
  const lewat = tahapPeriode(periode, nowMs) === 'lewat_batas'
  const baris = satker.map((s) => {
    const l = laporan[s.id]
    const b = l ? barisLaporan(l) : []
    const terkirim = l && ['dikirim', 'diterima'].includes(l.status)
    return {
      satker: s, laporan: l || null, status: l?.status || 'belum_dibuat', terkirim: !!terkirim,
      ketepatan: terkirim || l?.dikirimPada ? (l.tepatWaktu ? 'tepat' : 'terlambat') : lewat ? 'belum_terlambat' : 'belum',
      jumlahAset: b.length, sudahDikoreksi: b.filter((x) => x.isian.administrasi === 'sudah').length,
    }
  })
  const gabung = rekapKetidaksesuaian(Object.values(laporan).flatMap((l) => barisLaporan(l)))
  return {
    baris, gabung,
    sudahKirim: baris.filter((b) => b.terkirim).length,
    tepat: baris.filter((b) => b.ketepatan === 'tepat').length,
    terlambat: baris.filter((b) => b.ketepatan === 'terlambat' || b.ketepatan === 'belum_terlambat').length,
  }
}
export const LABEL_KETEPATAN = { tepat: ['Tepat waktu', 'teal'], terlambat: ['Terlambat', 'rose'], belum_terlambat: ['Belum kirim (lewat batas)', 'rose'], belum: ['Belum kirim', 'slate'] }

// ---------------------------------------------------------------- penertiban
export const nomorPenertiban = (kodeSatker, sumberId, i) => `PNT-${kodeSatker}-${sumberId}-${String(i + 1).padStart(3, '0')}`
export const STATUS_PENERTIBAN = { terbuka: ['Terbuka', 'amber'], proses: ['Dalam proses', 'blue'], selesai: ['Selesai', 'teal'] }

/**
 * Penertiban baru dari baris laporan/pemantauan, kecuali aset yang masih punya penertiban belum selesai.
 * @returns {{asetId, jenisTemuan}[]}
 */
export function penertibanBaru(baris, penertibanAda = []) {
  const terbuka = new Set(penertibanAda.filter((p) => p.status !== 'selesai').map((p) => p.asetId))
  return baris.filter((b) => b.jenis.length && !terbuka.has(b.asetId)).map((b) => ({ asetId: b.asetId, jenisTemuan: b.jenis }))
}

/**
 * Penertiban dapat diselesaikan bila surat penertiban tercatat dan temuan otomatis atas aset itu sudah hilang
 * dari Pemantauan oleh Sistem. Jenis manual/pemantauan cukup dengan surat + catatan.
 * temuanSekarang = hasil temuanWasdal() terkini.
 */
export function cekSelesaiPenertiban(p, temuanSekarang = []) {
  const kurang = []
  if (!p.bentuk) kurang.push('Bentuk penertiban belum dipilih')
  if (!p.surat?.nomor) kurang.push('Surat penertiban belum dicatat')
  const masih = barisOtomatis(temuanSekarang)[p.asetId]?.jenis || []
  const tersisa = (p.jenisTemuan || []).filter((j) => !JENIS_MANUAL.includes(j) && masih.includes(j))
  if (tersisa.length) kurang.push(`Temuan masih muncul di Pemantauan oleh Sistem: ${tersisa.map((j) => JENIS_KETIDAKSESUAIAN[j] || j).join(', ')}`)
  return kurang
}

// ---------------------------------------------------------------- konsolidasi berjenjang (R5c)
// Eselon I (mahasiswa yang ditugaskan, untuk satker binaannya) → Pengguna Barang (dosen) → Pengelola Barang:
// Kantor Wilayah → Direktorat (dosen memerankan). Setiap jenjang mengirim satu snapshot rekap yang tidak dapat diubah.
/**
 * Kode formulir wasdal (latihan, bukan nomor formulir resmi): PL = laporan sisi satker/Pengguna Barang tingkat
 * kuasa (laporan periodik, BA pemantauan, penertiban), PB = konsolidasi berjenjang.
 */
export const FORMULIR_WASDAL = {
  laporan: 'PL-1', pemantauan: 'PL-2', penertiban: 'PL-3',
  eselon1: 'PB-1', pengguna_barang: 'PB-2', kanwil: 'PB-3', direktorat: 'PB-4', berjenjang: 'PB-5',
}
export const labelFormulir = (jenis) => (FORMULIR_WASDAL[jenis] ? `Formulir ${FORMULIR_WASDAL[jenis]} (latihan)` : '')

export const TINGKAT_KONSOLIDASI = [
  { id: 'eselon1', label: 'Eselon I', sisi: 'Pengguna Barang', formulir: FORMULIR_WASDAL.eselon1 },
  { id: 'pengguna_barang', label: 'Pengguna Barang (K/L)', sisi: 'Pengguna Barang', formulir: FORMULIR_WASDAL.pengguna_barang },
  { id: 'kanwil', label: 'Kantor Wilayah', sisi: 'Pengelola Barang', formulir: FORMULIR_WASDAL.kanwil },
  { id: 'direktorat', label: 'Direktorat', sisi: 'Pengelola Barang', formulir: FORMULIR_WASDAL.direktorat },
]
export const idKonsolidasi = (periodeId, tingkat, uid) => (tingkat === 'eselon1' ? `${periodeId}-eselon1-${uid}` : `${periodeId}-${tingkat}`)

/** Snapshot rekap yang disimpan pada dokumen konsolidasi (hasil konsolidasi()). */
export function snapshotKonsolidasi(k) {
  return {
    jumlahSatker: k.baris.length, sudahKirim: k.sudahKirim, tepat: k.tepat, terlambat: k.terlambat,
    diterima: k.baris.filter((b) => b.status === 'diterima').length,
    asetTidakSesuai: k.baris.reduce((s, b) => s + b.jumlahAset, 0),
    sudahDikoreksi: k.baris.reduce((s, b) => s + b.sudahDikoreksi, 0),
    gabung: k.gabung.map((g) => ({ jenis: g.jenis, label: g.label, jumlah: g.jumlah, sudah: g.sudah })),
  }
}

/**
 * Syarat mengirim konsolidasi pada satu jenjang. k = konsolidasi() atas satker jenjang itu;
 * ada = {pengguna_barang, kanwil, direktorat: dokumen|null, eselon1: [dokumen]}.
 */
export function syaratKonsolidasi(tingkat, k, ada = {}) {
  const kurang = []
  if (!k?.baris?.length) kurang.push('Tidak ada satker pada jenjang ini')
  if (ada[tingkat] && tingkat !== 'eselon1') kurang.push('Konsolidasi jenjang ini sudah dikirim')
  if (tingkat === 'eselon1' && k && k.sudahKirim < k.baris.length) kurang.push(`Baru ${k.sudahKirim}/${k.baris.length} satker binaan mengirim laporan`)
  if (tingkat === 'pengguna_barang' && k) {
    const belum = k.baris.filter((b) => b.status !== 'diterima').length
    if (belum) kurang.push(`${belum} laporan satker belum diterima Pengguna Barang`)
  }
  if (tingkat === 'kanwil' && !ada.pengguna_barang) kurang.push('Pengguna Barang belum mengirim konsolidasi')
  if (tingkat === 'direktorat' && !ada.kanwil) kurang.push('Kantor Wilayah belum mengirim konsolidasi')
  return kurang
}
