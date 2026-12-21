// Mesin tiket ala SIMAN: status bertahap, posisi (peran pemegang), aksi per peran, log status.
// Fungsi murni, diuji di tests/tiket.test.js. Tabel transisi yang sama ditegakkan di firestore.rules
// (fungsi TRANSISI_TIKET()); tests/tiket.test.js memastikan keduanya identik.

export const PERAN_TIKET = {
  operator: 'Operator Satker',
  kpb: 'KPB Satker',
  koordinator: 'Koordinator KPKNL',
  analis: 'Analis KPKNL',
}

/** Status tiket. posisi = peran yang sedang memegang tiket; akhir = tiket tertutup. */
export const STATUS_TIKET = {
  '1.1': { label: 'Draf Satker', posisi: 'operator', tone: 'slate' },
  '1.2': { label: 'Pemeriksaan KPB', posisi: 'kpb', tone: 'amber' },
  '2.1': { label: 'Menunggu disposisi', posisi: 'koordinator', tone: 'blue' },
  '2.2': { label: 'Analisis', posisi: 'analis', tone: 'blue' },
  '2.3': { label: 'Menunggu keputusan', posisi: 'koordinator', tone: 'blue' },
  '3.1': { label: 'Tindak lanjut satker', posisi: 'operator', tone: 'violet' },
  '3.2': { label: 'Pemeriksaan tindak lanjut', posisi: 'kpb', tone: 'violet' },
  '9.1': { label: 'Selesai', posisi: null, akhir: true, tone: 'teal' },
  '9.2': { label: 'Ditolak', posisi: null, akhir: true, tone: 'rose' },
  '9.3': { label: 'Dibatalkan', posisi: null, akhir: true, tone: 'slate' },
}

/** Aksi = transisi status oleh satu peran. Semua aksi mewajibkan catatan (dicatat di log). */
export const AKSI_TIKET = [
  { kode: 'kirim', label: 'Kirim ke KPB', dari: '1.1', ke: '1.2', peran: 'operator' },
  { kode: 'batal', label: 'Batalkan tiket', dari: '1.1', ke: '9.3', peran: 'operator', bahaya: true },
  { kode: 'ajukan', label: 'Ajukan ke KPKNL', dari: '1.2', ke: '2.1', peran: 'kpb' },
  { kode: 'kembalikan_operator', label: 'Kembalikan ke operator', dari: '1.2', ke: '1.1', peran: 'kpb', kembali: true },
  { kode: 'disposisi', label: 'Disposisi ke analis', dari: '2.1', ke: '2.2', peran: 'koordinator', butuhAnalis: true },
  { kode: 'kembalikan_satker', label: 'Kembalikan ke satker', dari: '2.1', ke: '1.1', peran: 'koordinator', kembali: true },
  { kode: 'selesai_analisis', label: 'Selesai analisis', dari: '2.2', ke: '2.3', peran: 'analis' },
  // Koordinator mengambil alih bila analis tidak bergerak: tarik untuk disposisi ulang, atau putus sendiri.
  { kode: 'tarik_disposisi', label: 'Tarik dari analis', dari: '2.2', ke: '2.1', peran: 'koordinator', lepasAnalis: true, kembali: true, luarPosisi: true },
  { kode: 'ambil_alih', label: 'Ambil alih analisis', dari: '2.2', ke: '2.3', peran: 'koordinator', luarPosisi: true },
  { kode: 'minta_kelengkapan', label: 'Minta kelengkapan ke satker', dari: '2.2', ke: '1.1', peran: 'analis', kembali: true },
  { kode: 'revisi_analisis', label: 'Kembalikan ke analis', dari: '2.3', ke: '2.2', peran: 'koordinator', kembali: true },
  { kode: 'setujui', label: 'Setujui & terbitkan SK', dari: '2.3', ke: '3.1', peran: 'koordinator' },
  { kode: 'tolak', label: 'Tolak', dari: '2.3', ke: '9.2', peran: 'koordinator', bahaya: true },
  // Tahap 3 — tindak lanjut oleh satker setelah SK terbit
  { kode: 'ralat', label: 'Ralat SK', dari: '3.1', ke: '3.1', peran: 'koordinator', kembali: true, luarPosisi: true },
  { kode: 'lapor_tl', label: 'Laporkan tindak lanjut ke KPB', dari: '3.1', ke: '3.2', peran: 'operator' },
  { kode: 'kembalikan_tl', label: 'Kembalikan tindak lanjut', dari: '3.2', ke: '3.1', peran: 'kpb', kembali: true },
  { kode: 'selesai', label: 'Tutup tiket (selesai)', dari: '3.2', ke: '9.1', peran: 'kpb' },
]

/** Tahap pengelolaan menurut status: permohonan (satker), penetapan (KPKNL), tindak lanjut (satker). */
export const tahapTiket = (status) => ({ 1: 'permohonan', 2: 'penetapan', 3: 'tindak_lanjut' }[String(status)[0]] || 'selesai')

export class TiketError extends Error {}

export const MODUL_TIKET = { pengelolaan: { kode: 'PGL', nama: 'Usulan Pengelolaan' } }

/** Nomor tiket: {MODUL}-{kode satker}-{tahun}-{urut 4 digit}. */
export function nomorTiket(modul, kodeSatker, tahun, urut) {
  const m = MODUL_TIKET[modul]
  if (!m) throw new TiketError(`Modul tiket tidak dikenal: ${modul}`)
  return `${m.kode}-${kodeSatker}-${tahun}-${String(urut).padStart(4, '0')}`
}

/**
 * Peran pengguna terhadap satu satker.
 * - operator: anggota satker
 * - kpb: anggota yang ditunjuk di satker.kpbUids; bila belum ada yang ditunjuk, semua anggota
 * - analis: ditugaskan dosen untuk satker ini (penugasan.satkerTugas)
 * - koordinator: dosen (staf)
 */
export function peranDi(uid, satker, { isStaff = false, penugasan = null } = {}) {
  const out = []
  const anggota = satker?.anggota || []
  if (anggota.includes(uid)) {
    out.push('operator')
    const kpb = satker.kpbUids || []
    if (!kpb.length || kpb.includes(uid)) out.push('kpb')
  }
  if (penugasan?.peran?.includes('analis_kpknl') && penugasan.satkerTugas?.includes(satker?.id)) out.push('analis')
  if (isStaff) out.push('koordinator')
  return out
}

/** Aksi yang boleh dilakukan pemegang peran tersebut atas tiket ini. Analis hanya pada tiket yang didisposisikan kepadanya. */
export function aksiTersedia(tiket, peran, uid) {
  return AKSI_TIKET.filter((a) => a.dari === tiket.status && peran.includes(a.peran) && (a.peran !== 'analis' || tiket.analisUid === uid))
}

/**
 * Terapkan aksi. aktor = {uid, nama, peran: string[]}; opsi = {catatan, analisUid, analisNama}.
 * @returns {{patch: object, log: object, aksi: object}} patch untuk dokumen tiket, log untuk subkoleksi log
 */
export function terapkanAksi(tiket, kodeAksi, aktor, opsi = {}) {
  const aksi = AKSI_TIKET.find((a) => a.kode === kodeAksi)
  if (!aksi) throw new TiketError(`Aksi tidak dikenal: ${kodeAksi}`)
  if (STATUS_TIKET[tiket.status]?.akhir) throw new TiketError('Tiket sudah selesai')
  if (aksi.dari !== tiket.status) throw new TiketError(`Aksi "${aksi.label}" tidak berlaku pada status ${STATUS_TIKET[tiket.status]?.label || tiket.status}`)
  if (!aktor.peran.includes(aksi.peran)) throw new TiketError(`Aksi ini hanya untuk ${PERAN_TIKET[aksi.peran]}`)
  if (aksi.peran === 'analis' && tiket.analisUid !== aktor.uid) throw new TiketError('Tiket ini didisposisikan kepada analis lain')
  const catatan = String(opsi.catatan || '').trim()
  if (!catatan) throw new TiketError('Catatan wajib diisi')
  const patch = { status: aksi.ke, posisi: STATUS_TIKET[aksi.ke].posisi }
  if (aksi.butuhAnalis) {
    if (!opsi.analisUid) throw new TiketError('Pilih analis yang ditugaskan')
    patch.analisUid = opsi.analisUid
    patch.analisNama = opsi.analisNama || ''
  }
  if (aksi.lepasAnalis) { patch.analisUid = ''; patch.analisNama = '' }
  const log = { aksi: aksi.kode, dari: tiket.status, ke: aksi.ke, peran: aksi.peran, uid: aktor.uid, nama: aktor.nama || '', catatan }
  return { patch, log, aksi }
}

/** Log pertama saat tiket dibuat. */
export const logDibuat = (aktor) => ({ aksi: 'buat', dari: null, ke: '1.1', peran: 'operator', uid: aktor.uid, nama: aktor.nama || '', catatan: 'Tiket dibuat' })

/** Lama dalam hari dan jam, mis. "2 hari 5 jam" atau "45 menit". */
export function lamaTiket(mulaiMs, sekarangMs = Date.now()) {
  const menit = Math.max(0, Math.floor((sekarangMs - mulaiMs) / 60000))
  const hari = Math.floor(menit / 1440)
  const jam = Math.floor((menit % 1440) / 60)
  if (hari) return `${hari} hari ${jam} jam`
  if (jam) return `${jam} jam ${menit % 60} menit`
  return `${menit} menit`
}

/**
 * Tenggat per status (jam, latihan; dapat diubah dosen di Referensi → ref.tenggatStatus).
 * Dihitung dari statusSejak (waktu server saat status terakhir berubah).
 */
export const TENGGAT_DEFAULT = { '1.1': 72, '1.2': 48, '2.1': 24, '2.2': 48, '2.3': 24, '3.1': 168, '3.2': 48 }

/** Tenggat tiket pada status sekarang: {jam, batasMs, sisaMs, tingkat aman|dekat|lewat, label}; null bila tiket final/tanpa tenggat. */
export function tenggatTiket(tiket, ref = null, sekarangMs = Date.now()) {
  if (!tiket || STATUS_TIKET[tiket.status]?.akhir) return null
  const mulai = typeof tiket.statusSejak?.toMillis === 'function' ? tiket.statusSejak.toMillis() : Number(tiket.statusSejak)
  const jam = Number(ref?.tenggatStatus?.[tiket.status] ?? TENGGAT_DEFAULT[tiket.status])
  if (!mulai || !(jam > 0)) return null
  const batasMs = mulai + jam * 36e5
  const sisaMs = batasMs - sekarangMs
  const tingkat = sisaMs < 0 ? 'lewat' : sisaMs <= Math.min(jam * 36e5 * 0.25, 12 * 36e5) ? 'dekat' : 'aman'
  const label = tingkat === 'lewat' ? `lewat ${lamaTiket(batasMs, sekarangMs)}` : `sisa ${lamaTiket(sekarangMs, batasMs)}`
  return { jam, batasMs, sisaMs, tingkat, label }
}
export const TONE_TENGGAT = { aman: 'teal', dekat: 'amber', lewat: 'rose' }

/** Daftar transisi "dari>ke:peran" — sumber untuk TRANSISI_TIKET() di firestore.rules. */
export const transisiRules = () => [...new Set(AKSI_TIKET.map((a) => `${a.dari}>${a.ke}:${a.peran}`))].sort()
export const STATUS_AKHIR = Object.keys(STATUS_TIKET).filter((k) => STATUS_TIKET[k].akhir)
