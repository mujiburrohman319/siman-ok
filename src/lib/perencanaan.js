// Perencanaan lanjutan (R5b) — fungsi murni, tanpa Firebase.
// RKBMN berjenjang (satker → Eselon I → Pengguna Barang → Pengelola), RP3BMN (rencana penggunaan, pemanfaatan,
// pemindahtanganan, penghapusan), SBSK eksisting, penelitian KPKNL, penelaahan kolektif, Hasil Penelaahan.
// Acuan umum: PP 27/2014 jo. PP 28/2020 dan PMK 150/2014. Bentuk, daftar periksa, dan pemetaan SBSK bersifat latihan.
import { golonganDari } from '../data/kodeBarang.js'

export class PerencanaanError extends Error {}

// ---------------------------------------------------------------- jenis RKBMN
export const JENIS_RKBMN = {
  pengadaan: { label: 'Pengadaan', grup: 'RKBMN', berbasisAset: false },
  pemeliharaan: { label: 'Pemeliharaan', grup: 'RKBMN', berbasisAset: true, kolomNilai: 'Perkiraan biaya' },
  penggunaan: {
    label: 'Penggunaan', grup: 'RP3BMN', berbasisAset: true, kolomNilai: 'Nilai buku',
    bentuk: { psp: 'Penetapan status penggunaan', alih_status: 'Alih status penggunaan', penggunaan_sementara: 'Penggunaan sementara', operasi_pihak_lain: 'Dioperasikan pihak lain' },
  },
  pemanfaatan: {
    label: 'Pemanfaatan', grup: 'RP3BMN', berbasisAset: true, kolomNilai: 'Perkiraan PNBP',
    bentuk: { sewa: 'Sewa', pinjam_pakai: 'Pinjam pakai', ksp: 'Kerja sama pemanfaatan', bgs_bsg: 'BGS/BSG', kspi: 'Kerja sama penyediaan infrastruktur' },
  },
  pemindahtanganan: {
    label: 'Pemindahtanganan', grup: 'RP3BMN', berbasisAset: true, kolomNilai: 'Perkiraan nilai',
    bentuk: { penjualan: 'Penjualan', tukar_menukar: 'Tukar menukar', hibah: 'Hibah', pmpp: 'Penyertaan modal pemerintah pusat' },
  },
  penghapusan: {
    label: 'Penghapusan', grup: 'RP3BMN', berbasisAset: true, kolomNilai: 'Nilai buku',
    bentuk: { pemusnahan: 'Pemusnahan', sebab_lain: 'Sebab lain (hilang/force majeure)' },
  },
}
export const jenisRP3 = (j) => JENIS_RKBMN[j]?.grup === 'RP3BMN'

/**
 * Syarat objek RP3BMN per aset. Kembalikan {boleh, alasan[], peringatan[]}.
 * Peringatan tidak memblokir (bahan pertimbangan penelaah).
 */
export function cekObjekRP3(aset, jenis, bentuk) {
  const alasan = []
  const peringatan = []
  const st = aset?.status
  const sp = aset?.statusPenggunaan
  if (!aset) return { boleh: false, alasan: ['Aset tidak ditemukan'], peringatan }
  if (st === 'dihapus') alasan.push('Aset sudah dihapuskan')
  if (jenis === 'penggunaan') {
    if (st !== 'aktif') alasan.push('Hanya BMN berstatus aktif')
    if (bentuk === 'psp' && sp === 'digunakan_sendiri') alasan.push('Sudah ditetapkan status penggunaannya')
    if (bentuk && bentuk !== 'psp' && aset.kondisi === 'RB') alasan.push('Kondisi rusak berat')
    if (bentuk && bentuk !== 'psp' && sp !== 'idle') peringatan.push('BMN masih digunakan untuk tugas dan fungsi satker')
  } else if (jenis === 'pemanfaatan') {
    if (st !== 'aktif') alasan.push('Hanya BMN berstatus aktif')
    if (aset.kondisi === 'RB') alasan.push('Kondisi rusak berat')
    if (sp === 'dimanfaatkan') alasan.push('Sedang dimanfaatkan')
    if (['bgs_bsg', 'ksp', 'kspi'].includes(bentuk) && !['2', '4'].includes(golonganDari(aset.kodeBarang))) peringatan.push('Bentuk ini lazimnya untuk tanah dan/atau bangunan')
    if (sp && !['idle', 'digunakan_sendiri'].includes(sp)) peringatan.push('Status penggunaan saat ini tidak lazim untuk dimanfaatkan')
  } else if (jenis === 'pemindahtanganan') {
    if (!['aktif', 'rusak_berat'].includes(st)) alasan.push('Hanya BMN aktif atau dalam Daftar Barang Rusak Berat')
    if (sp === 'dimanfaatkan') alasan.push('Sedang dimanfaatkan; selesaikan pemanfaatan dahulu')
    if (st === 'aktif' && sp !== 'idle' && aset.kondisi !== 'RB') peringatan.push('Pastikan BMN tidak lagi diperlukan untuk tugas dan fungsi')
  } else if (jenis === 'penghapusan') {
    if (bentuk === 'pemusnahan' && !(aset.kondisi === 'RB' || st === 'rusak_berat')) alasan.push('Pemusnahan hanya untuk BMN rusak berat')
    if (bentuk === 'sebab_lain' && st !== 'hilang') alasan.push('Sebab lain hanya untuk BMN dalam Daftar Barang Hilang')
  }
  return { boleh: alasan.length === 0, alasan, peringatan }
}

/** Bentuk awal yang cocok untuk satu aset pada jenis RP3BMN (untuk prefill saat aset dipilih). */
export function bentukAwal(aset, jenis) {
  const daftar = Object.keys(JENIS_RKBMN[jenis]?.bentuk || {})
  return daftar.find((b) => cekObjekRP3(aset, jenis, b).boleh) || daftar[0] || ''
}

// ---------------------------------------------------------------- alur berjenjang
export const STATUS_RKBMN = {
  draft: { label: 'Draf', tone: 'slate', tahap: 0 },
  reviu_apip: { label: 'Reviu APIP', tone: 'amber', tahap: 1 },
  verif_es1: { label: 'Verifikasi Eselon I', tone: 'violet', tahap: 2 },
  verif_pb: { label: 'Verifikasi Pengguna Barang', tone: 'violet', tahap: 3 },
  diajukan: { label: 'Penelitian & penelaahan Pengelola', tone: 'blue', tahap: 4 },
  dikembalikan: { label: 'Dikembalikan', tone: 'rose', tahap: 0 },
  disetujui: { label: 'Hasil Penelaahan terbit', tone: 'teal', tahap: 5 },
}
export const TAHAP_RKBMN = ['Penyusunan satker', 'Reviu APIP', 'Verifikasi Eselon I', 'Verifikasi Pengguna Barang', 'Penelitian & penelaahan', 'Hasil Penelaahan']

// Aksi verifikasi berjenjang. Pihak: eselon1 / pengguna_barang (mahasiswa yang ditugaskan atau dosen).
// WAJIB sama dengan TRANSISI_RKBMN() di firestore.rules (dijaga tests/perencanaan.test.js).
export const AKSI_RKBMN = [
  { kode: 'apip_lolos', dari: 'reviu_apip', ke: 'verif_es1', pihak: 'apip', label: 'Nyatakan telah direviu & teruskan ke Eselon I' },
  { kode: 'apip_kembali', dari: 'reviu_apip', ke: 'draft', pihak: 'apip', label: 'Kembalikan ke penyusun' },
  { kode: 'es1_lolos', dari: 'verif_es1', ke: 'verif_pb', pihak: 'eselon1', label: 'Lolos verifikasi — teruskan ke Pengguna Barang' },
  { kode: 'es1_kembali', dari: 'verif_es1', ke: 'dikembalikan', pihak: 'eselon1', label: 'Kembalikan ke satker' },
  { kode: 'pb_lolos', dari: 'verif_pb', ke: 'diajukan', pihak: 'pengguna_barang', label: 'Ajukan ke Pengelola Barang' },
  { kode: 'pb_kembali', dari: 'verif_pb', ke: 'dikembalikan', pihak: 'pengguna_barang', label: 'Kembalikan ke satker' },
]
export const transisiRkbmnRules = () => AKSI_RKBMN.map((a) => `${a.dari}>${a.ke}:${a.pihak}`)

/** Aksi yang tersedia bagi pengguna dengan himpunan pihak tertentu (dosen dianggap memegang semua pihak). */
export const aksiRKBMN = (dok, pihak = []) => AKSI_RKBMN.filter((a) => a.dari === (dok?.status || 'draft') && pihak.includes(a.pihak))

/** Pihak verifikasi pengguna terhadap satker: dari penugasan dosen (kelas/{k}/penugasan/{uid}). */
export function pihakRKBMN(satkerId, { isStaff = false, penugasan = null, apip = false } = {}) {
  if (isStaff) return ['apip', 'eselon1', 'pengguna_barang', 'pengelola']
  const out = []
  if (apip) out.push('apip')
  if (penugasan?.eselon1?.includes(satkerId)) out.push('eselon1')
  if (penugasan?.penggunaBarang?.includes(satkerId)) out.push('pengguna_barang')
  if (penugasan?.peran?.includes('analis_kpknl') && penugasan.satkerTugas?.includes(satkerId)) out.push('analis')
  return out
}

/** Patch dokumen RKBMN untuk satu aksi verifikasi (catatan wajib saat mengembalikan). */
export function terapkanAksiRKBMN(dok, kode, { catatan = '', nama = '', waktu = new Date().toISOString() } = {}) {
  const a = AKSI_RKBMN.find((x) => x.kode === kode)
  if (!a) throw new PerencanaanError('Aksi tidak dikenal')
  if ((dok?.status || 'draft') !== a.dari) throw new PerencanaanError(`Aksi ${a.label} hanya dari status ${STATUS_RKBMN[a.dari].label}`)
  const kembali = ['draft', 'dikembalikan'].includes(a.ke)
  if (kembali && !catatan.trim()) throw new PerencanaanError('Tuliskan catatan pengembalian')
  const jejak = { hasil: kembali ? 'dikembalikan' : 'lolos', catatan: catatan.trim(), oleh: nama, tanggal: waktu }
  const patch = { status: a.ke, riwayat: [...(dok.riwayat || []), { status: a.ke, oleh: nama, waktu, catatan: catatan.trim() || a.label }] }
  if (a.pihak === 'apip') {
    if (!catatan.trim()) throw new PerencanaanError('Tuliskan Catatan Hasil Reviu (CHR)')
    patch.reviuApip = { catatan: catatan.trim(), oleh: nama, tanggal: waktu }
  } else {
    patch.verifikasi = { ...(dok.verifikasi || {}), [a.pihak === 'eselon1' ? 'es1' : 'pb']: jejak }
  }
  return patch
}

// ---------------------------------------------------------------- nilai baris & hasil penelaahan
export function nilaiUsulan(b, jenis) {
  return jenis === 'pengadaan' ? (Number(b.usulan) || 0) * (Number(b.hargaSatuan) || 0) : Number(b.biaya) || 0
}
export function nilaiDisetujui(b, jenis) {
  const k = b.keputusan?.status
  if (k === 'setuju') return nilaiUsulan(b, jenis)
  if (k === 'ubah') return jenis === 'pengadaan' ? (Number(b.keputusan.jumlah) || 0) * (Number(b.hargaSatuan) || 0) : Number(b.keputusan.jumlah) || 0
  return 0
}
const LABEL_KEPUTUSAN = { setuju: 'Disetujui', ubah: 'Disetujui dengan perubahan', tolak: 'Ditolak' }

/** Baris tabel Hasil Penelaahan untuk satu dokumen RKBMN. */
export function barisHasilPenelaahan(dok) {
  const jenis = dok.jenis
  const bentuk = JENIS_RKBMN[jenis]?.bentuk || {}
  const rows = (dok.baris || []).map((b) => ({
    uraian: jenis === 'pengadaan' ? `${b.uraian || '—'}${b.kodeProgram ? ` (${b.kodeProgram})` : ''}` : `${b.label || '—'}${b.bentuk ? ` — ${bentuk[b.bentuk] || b.bentuk}` : ''}${b.uraian ? `: ${b.uraian}` : ''}`,
    jumlahUsulan: jenis === 'pengadaan' ? Number(b.usulan) || 0 : 1,
    jumlahDisetujui: jenis === 'pengadaan'
      ? (b.keputusan?.status === 'setuju' ? Number(b.usulan) || 0 : b.keputusan?.status === 'ubah' ? Number(b.keputusan.jumlah) || 0 : 0)
      : (['setuju', 'ubah'].includes(b.keputusan?.status) ? 1 : 0),
    nilaiUsulan: nilaiUsulan(b, jenis),
    nilaiDisetujui: nilaiDisetujui(b, jenis),
    keputusan: LABEL_KEPUTUSAN[b.keputusan?.status] || 'Belum diputus',
    catatan: b.keputusan?.catatan || '',
  }))
  const total = rows.reduce((s, r) => ({ usulan: s.usulan + r.nilaiUsulan, disetujui: s.disetujui + r.nilaiDisetujui }), { usulan: 0, disetujui: 0 })
  return { rows, total }
}

// ---------------------------------------------------------------- penelitian KPKNL
export const DAFTAR_PENELITIAN = [
  { id: 'surat_pengantar', label: 'Surat pengantar Pengguna Barang tersedia' },
  { id: 'chr_apip', label: 'Catatan Hasil Reviu APIP tersedia', otomatis: (d) => !!d.reviuApip?.catatan },
  { id: 'verif_es1', label: 'Lolos verifikasi Eselon I', otomatis: (d) => d.verifikasi?.es1?.hasil === 'lolos' },
  { id: 'verif_pb', label: 'Lolos verifikasi Pengguna Barang', otomatis: (d) => d.verifikasi?.pb?.hasil === 'lolos' },
  { id: 'data_bmn', label: 'Sesuai Daftar Barang/SIMAK-BMN satker' },
  { id: 'sbsk', label: 'Didukung data SBSK eksisting', hanya: 'pengadaan' },
]
export const daftarPenelitian = (jenis) => DAFTAR_PENELITIAN.filter((p) => !p.hanya || p.hanya === jenis)

/** Butir penelitian yang belum terpenuhi (otomatis dari dokumen, lainnya dari centang analis). */
export function kekuranganPenelitian(dok, centang = {}) {
  return daftarPenelitian(dok.jenis).filter((p) => !(p.otomatis ? p.otomatis(dok) : centang[p.id])).map((p) => p.label)
}

/** Isi keputusan baris dari rekomendasi analis bila penelaah belum memutus baris tersebut. */
export function terapkanRekomendasi(baris = [], rekomendasi = {}) {
  return baris.map((b) => {
    const k = b.id || b.asetId
    return !b.keputusan?.status && rekomendasi[k]?.status ? { ...b, keputusan: { ...rekomendasi[k] } } : b
  })
}

// ---------------------------------------------------------------- penelaahan kolektif
/** Rekap penelaahan kolektif per satker untuk satu tahun & jenis. daftar = [{satkerId, ...dok}]. */
export function rekapKolektif(daftar = []) {
  const rows = daftar.map((d) => {
    const { total } = barisHasilPenelaahan(d)
    return {
      satkerId: d.satkerId, status: d.status, jumlahBaris: (d.baris || []).length,
      nilaiUsulan: total.usulan, nilaiDisetujui: total.disetujui,
      diteliti: !!d.penelitian?.tanggal, siapTelaah: d.status === 'diajukan' && !!d.penelitian?.tanggal,
    }
  })
  const total = rows.reduce((s, r) => ({ usulan: s.usulan + r.nilaiUsulan, disetujui: s.disetujui + r.nilaiDisetujui, baris: s.baris + r.jumlahBaris }), { usulan: 0, disetujui: 0, baris: 0 })
  return { rows, total, diteliti: rows.filter((r) => r.diteliti).length }
}

// ---------------------------------------------------------------- SBSK eksisting
// Pemetaan SBSK → aset: kodeAwalan (awalan kode barang) dan ukur 'unit' (jumlah NUP) atau 'luas' (Σ luas bangunan KIB).
export const PEMETAAN_SBSK_DEFAULT = {
  'aadb-jabatan': { kodeAwalan: '3.02.01.01.001', ukur: 'unit' },
  'aadb-operasional': { kodeAwalan: '3.02.01.01.003', ukur: 'unit' },
  'ruang-pegawai': { kodeAwalan: '4.01.01.01', ukur: 'luas' },
  'laptop-pegawai': { kodeAwalan: '3.10.01.02', ukur: 'unit' },
}
const pemetaan = (s) => ({ ...(PEMETAAN_SBSK_DEFAULT[s.id] || {}), ...(s.kodeAwalan ? { kodeAwalan: s.kodeAwalan } : {}), ...(s.ukur ? { ukur: s.ukur } : {}) })

/**
 * SBSK eksisting: bandingkan kebutuhan menurut standar (jumlah dasar × standar) dengan BMN yang dikuasai.
 * dasar = {sbskId: jumlah dasar}. Aset dihitung bila aktif, tidak rusak berat; idle dicatat terpisah.
 */
export function sbskEksisting(sbsk = [], aset = [], dasar = {}) {
  return sbsk.map((s) => {
    const { kodeAwalan = '', ukur = 'unit' } = pemetaan(s)
    const cocok = kodeAwalan ? aset.filter((a) => a.status === 'aktif' && String(a.kodeBarang || '').startsWith(kodeAwalan)) : []
    const ukurAset = (a) => (ukur === 'luas' ? Number(a.kib?.luasBangunan) || 0 : 1)
    const layak = cocok.filter((a) => a.kondisi !== 'RB' && a.statusPenggunaan !== 'idle')
    const eksisting = layak.reduce((t, a) => t + ukurAset(a), 0)
    const idle = cocok.filter((a) => a.statusPenggunaan === 'idle').reduce((t, a) => t + ukurAset(a), 0)
    const rusakBerat = cocok.filter((a) => a.kondisi === 'RB').reduce((t, a) => t + ukurAset(a), 0)
    const jumlahDasar = Number(dasar[s.id]) || 0
    const kebutuhan = Math.ceil(jumlahDasar * (Number(s.standar) || 0) * 100) / 100
    const selisih = Math.round((kebutuhan - eksisting) * 100) / 100
    return {
      sbskId: s.id, jenis: s.jenis, satuan: s.satuan, dasar: s.dasar, standar: s.standar, kodeAwalan, ukur,
      jumlahDasar, kebutuhan, eksisting, idle, rusakBerat, selisih,
      status: !kodeAwalan ? 'tanpa_pemetaan' : selisih > 0 ? 'kurang' : selisih < 0 ? 'lebih' : 'sesuai',
    }
  })
}
export const STATUS_SBSK = {
  kurang: ['Kurang', 'amber'], sesuai: ['Sesuai', 'teal'], lebih: ['Melebihi standar', 'rose'], tanpa_pemetaan: ['Belum dipetakan', 'slate'],
}

/** Baris RKBMN pengadaan dari SBSK eksisting yang masih kurang (usulan = selisih, setelah dikurangi BMN idle). */
export function barisDariSbsk(hasil = [], kodeUntuk = (awalan) => awalan, buatId = () => Math.random().toString(36).slice(2, 9)) {
  return hasil
    .filter((h) => h.status === 'kurang' && h.ukur === 'unit')
    .map((h) => ({
      id: buatId(), uraian: h.jenis, sbskId: h.sbskId, dasarJumlah: h.jumlahDasar, kodeBarang: kodeUntuk(h.kodeAwalan),
      usulan: Math.max(0, Math.ceil(h.selisih - h.idle)), hargaSatuan: '', kodeProgram: '', dariSbsk: true,
    }))
    .filter((b) => b.usulan > 0)
}

// ---------------------------------------------------------------- RP3BMN ↔ usulan pengelolaan
const PETA_USULAN = {
  psp: ['penggunaan', 'psp'], alih_status: ['penggunaan', 'alih_status'], penggunaan_sementara: ['penggunaan', 'penggunaan_sementara'],
  sewa: ['pemanfaatan', 'sewa'], pinjam_pakai: ['pemanfaatan', 'pinjam_pakai'], ksp: ['pemanfaatan', 'ksp'], bgs_bsg: ['pemanfaatan', 'bgs_bsg'],
  penjualan: ['pemindahtanganan', 'penjualan'], tukar_menukar: ['pemindahtanganan', 'tukar_menukar'], hibah: ['pemindahtanganan', 'hibah'], pmpp: ['pemindahtanganan', 'pmpp'],
  pemusnahan: ['penghapusan', 'pemusnahan'], penghapusan: ['penghapusan', 'sebab_lain'],
}
/**
 * Apakah usulan pengelolaan atas aset-aset tercantum dalam RP3BMN yang telah ditetapkan.
 * rkbmn = daftar dokumen RKBMN satker. Kembalikan {relevan, tercantum[], belum[]}.
 */
export function cekRP3Usulan(rkbmn = [], jenisUsulan, asetIds = []) {
  const peta = PETA_USULAN[jenisUsulan]
  if (!peta) return { relevan: false, tercantum: [], belum: [] }
  const [jenis, bentuk] = peta
  const disetujui = rkbmn.filter((d) => d.jenis === jenis && d.status === 'disetujui')
  const ada = (id) => disetujui.some((d) => (d.baris || []).some((b) => b.asetId === id && b.bentuk === bentuk && ['setuju', 'ubah'].includes(b.keputusan?.status)))
  return { relevan: true, jenis, tercantum: asetIds.filter(ada), belum: asetIds.filter((id) => !ada(id)) }
}
