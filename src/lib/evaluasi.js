// Evaluasi kinerja BMN (simulasi): indikator teknis dan finansial/ekonomi, scorecard, rekomendasi, monitoring triwulan.
// Indikator dan bobot bersifat latihan. Diuji di tests/r5a.test.js.

export const SIFAT_ASET = { komersial: 'Komersial (menghasilkan pendapatan)', nonkomersial: 'Non komersial (layanan)' }

/**
 * Indikator: id, kelompok teknis|finansial, label, skala.
 * Teknis: nilai 1..5 diisi tim; finansial dihitung dari angka.
 */
export const INDIKATOR_TEKNIS = [
  { id: 'kondisi', label: 'Kondisi fisik (1 rusak berat – 5 sangat baik)' },
  { id: 'kesesuaian', label: 'Kesesuaian dengan tugas dan fungsi (1–5)' },
  { id: 'keamanan', label: 'Keamanan & legalitas dokumen (1–5)' },
]

const batas = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const bulat = (x) => Math.round(x * 100) / 100

/** Skor 0..100 tingkat penggunaan (jam/hari terpakai dibanding kapasitas). */
export const skorUtilisasi = (terpakai, kapasitas) => (Number(kapasitas) > 0 ? bulat(batas(Number(terpakai) / Number(kapasitas)) * 100) : null)

/**
 * Indikator finansial/ekonomi.
 * komersial: rasio pendapatan / biaya operasional-pemeliharaan (≥1,5 → 100; ≤0,5 → 0).
 * nonkomersial: biaya per penerima layanan dibanding standar (≤ standar → 100; ≥ 2× standar → 0).
 */
export function skorFinansial(sifat, f = {}) {
  if (sifat === 'komersial') {
    const biaya = Number(f.biaya) || 0
    if (!biaya) return null
    const rasio = (Number(f.pendapatan) || 0) / biaya
    return { rasio: bulat(rasio), skor: bulat(batas((rasio - 0.5) / 1) * 100) }
  }
  const penerima = Number(f.penerima) || 0
  const standar = Number(f.standarBiaya) || 0
  if (!penerima || !standar) return null
  const per = (Number(f.biaya) || 0) / penerima
  return { biayaPer: Math.round(per), skor: bulat(batas(1 - (per - standar) / standar) * 100) }
}

export const BOBOT_SCORECARD = { teknis: 40, utilisasi: 30, finansial: 30 }
export const KATEGORI_KINERJA = [
  [80, 'optimal', 'Optimal', 'teal', 'Pertahankan penggunaan dan pemeliharaan rutin.'],
  [60, 'cukup', 'Cukup optimal', 'blue', 'Optimalkan: tingkatkan penggunaan atau manfaatkan (sewa/pinjam pakai) bagian yang belum terpakai.'],
  [40, 'kurang', 'Kurang optimal', 'amber', 'Evaluasi alih status atau pemanfaatan; susun rencana perbaikan kinerja.'],
  [0, 'tidak', 'Tidak optimal', 'rose', 'Usulkan alih status, pemindahtanganan, atau penyerahan kepada Pengelola (BMN idle).'],
]

/**
 * Scorecard: { teknis 0..100, utilisasi 0..100, finansial 0..100|null, total, kategori, rekomendasi }.
 * Komponen null diabaikan dan bobot dinormalisasi.
 */
export function scorecard(ev) {
  const nilaiT = INDIKATOR_TEKNIS.map((i) => Number(ev.teknis?.[i.id]) || 0).filter(Boolean)
  const teknis = nilaiT.length === INDIKATOR_TEKNIS.length ? bulat(((nilaiT.reduce((s, x) => s + x, 0) / nilaiT.length - 1) / 4) * 100) : null
  const utilisasi = skorUtilisasi(ev.utilisasi?.terpakai, ev.utilisasi?.kapasitas)
  const fin = skorFinansial(ev.sifat, ev.finansial)
  const komp = { teknis, utilisasi, finansial: fin?.skor ?? null }
  const ada = Object.entries(komp).filter(([, v]) => v != null)
  const bobot = ada.reduce((s, [k]) => s + BOBOT_SCORECARD[k], 0)
  const total = bobot ? bulat(ada.reduce((s, [k, v]) => s + BOBOT_SCORECARD[k] * v, 0) / bobot) : null
  const kat = total == null ? null : KATEGORI_KINERJA.find(([b]) => total >= b)
  return {
    ...komp, detailFinansial: fin, total, lengkap: ada.length === 3,
    kategori: kat?.[1] || null, labelKategori: kat?.[2] || '—', tone: kat?.[3] || 'slate', rekomendasi: kat?.[4] || '',
  }
}

export const STATUS_EVALUASI = {
  draft: ['Kertas kerja tim', 'slate'], laporan: ['Laporan terbit — tindak lanjut satker', 'blue'], selesai: ['Selesai', 'teal'],
}
export const TRIWULAN = ['I', 'II', 'III', 'IV']

/** Syarat terbit laporan evaluasi: tim ber-SK/ST, scorecard lengkap, simpulan tim terisi. */
export function syaratLaporan(ev) {
  const k = []
  if (!ev.tim?.nomorST) k.push('Nomor SK/ST tim belum diisi')
  if (!ev.tim?.anggota?.length) k.push('Anggota tim belum diisi')
  if (!scorecard(ev).lengkap) k.push('Indikator teknis, utilisasi, dan finansial/ekonomi belum lengkap')
  if (!ev.simpulan?.trim()) k.push('Simpulan tim belum diisi')
  return k
}

/** Evaluasi selesai bila monitoring empat triwulan tercatat. */
export function syaratSelesai(ev) {
  const ada = new Set((ev.monitoring || []).map((m) => m.triwulan))
  const kurang = TRIWULAN.filter((t) => !ada.has(t))
  return kurang.length ? [`Monitoring triwulan ${kurang.join(', ')} belum dicatat`] : []
}
