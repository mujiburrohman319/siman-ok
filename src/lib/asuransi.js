// Perencanaan asuransi BMN (simulasi): objek, profil risiko, harga pertanggungan, premi, sinkron RKBMN pemeliharaan.
// Tarif dan bobot bersifat latihan.
import { cariKode, golonganDari } from '../data/kodeBarang.js'
import { hitungPenyusutan } from './bmn.js'

export const FAKTOR_RISIKO = {
  banjir: 'Rawan banjir', gempa: 'Rawan gempa', kebakaran: 'Rawan kebakaran', huruhara: 'Rawan huru-hara',
}
export const TINGKAT_FAKTOR = { 0: 'Rendah', 1: 'Sedang', 2: 'Tinggi' }
/** Tarif premi per tahun (desimal) per kategori risiko — latihan. */
export const TARIF_PREMI = {
  gedung: { rendah: 0.0005, sedang: 0.001, tinggi: 0.002 },
  kendaraan: { rendah: 0.02, sedang: 0.025, tinggi: 0.03 },
}
export const KATEGORI_RISIKO = { rendah: ['Rendah', 'teal'], sedang: ['Sedang', 'amber'], tinggi: ['Tinggi', 'rose'] }

/** Objek asuransi: gedung & bangunan aktif atau alat angkutan bermotor aktif, tidak rusak berat. */
export function jenisObjek(aset) {
  if (aset.status !== 'aktif' || aset.kondisi === 'RB') return null
  if (golonganDari(aset.kodeBarang) === '4') return 'gedung'
  if (cariKode(aset.kodeBarang)?.kib === 'aab') return 'kendaraan'
  return null
}

/** Skor risiko 0..8 dari faktor {banjir:0..2,...} → kategori. */
export function profilRisiko(faktor = {}) {
  const skor = Object.keys(FAKTOR_RISIKO).reduce((s, k) => s + (Number(faktor[k]) || 0), 0)
  return { skor, kategori: skor >= 5 ? 'tinggi' : skor >= 2 ? 'sedang' : 'rendah' }
}

/** Harga pertanggungan: nilai taksiran bila diisi, selain itu nilai buku per tanggal (dibulatkan ke ribuan). */
export function hargaPertanggungan(aset, tanggal = new Date(), taksiran = null) {
  if (Number(taksiran) > 0) return Math.round(Number(taksiran))
  return Math.max(0, Math.round(hitungPenyusutan(aset, tanggal).nilaiBuku / 1000) * 1000)
}

/** Hitung baris rencana asuransi: {asetId, faktor, taksiran} → + jenis, risiko, hp, tarif, premi. */
export function hitungBarisAsuransi(baris, aset, tanggal = new Date()) {
  const jenis = jenisObjek(aset)
  const risiko = profilRisiko(baris.faktor)
  const hp = hargaPertanggungan(aset, tanggal, baris.taksiran)
  const tarif = jenis ? TARIF_PREMI[jenis][risiko.kategori] : 0
  return { ...baris, jenis, risiko, hp, tarif, premi: Math.round(hp * tarif) }
}

/**
 * Sinkronisasi dengan RKBMN pemeliharaan tahun yang sama: aset yang diasuransikan harus ada di RKBMN pemeliharaan
 * (premi dianggarkan bersama pemeliharaan) dan tidak boleh objek asuransi yang dikeluarkan dari RKBMN.
 */
export function sinkronRKBMN(barisAsuransi, rkbmnPemeliharaan) {
  const ada = new Set((rkbmnPemeliharaan?.baris || []).map((b) => b.asetId))
  const belum = barisAsuransi.filter((b) => !ada.has(b.asetId)).map((b) => b.asetId)
  return { adaRKBMN: !!rkbmnPemeliharaan, belum, sinkron: !!rkbmnPemeliharaan && !belum.length }
}

export function ringkasAsuransi(barisTerhitung) {
  return {
    jumlah: barisTerhitung.length,
    hp: barisTerhitung.reduce((s, b) => s + b.hp, 0),
    premi: barisTerhitung.reduce((s, b) => s + b.premi, 0),
    tidakLayak: barisTerhitung.filter((b) => !b.jenis).length,
  }
}
