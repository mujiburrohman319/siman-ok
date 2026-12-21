// Catatan galat kueri realtime yang sebelumnya diam-diam dianggap "kosong" (antrean Telaah, Tugas Saya).
// Di proyek sungguhan galat ini biasanya berarti indeks belum dibuat atau rules belum diperbarui.
import { useSyncExternalStore } from 'react'
import { klasifikasiGalat } from './kesiapan.js'

let daftar = []
const pendengar = new Set()
const umumkan = () => pendengar.forEach((f) => f())

export function catatGalatKueri(label, e) {
  const g = { label, ...klasifikasiGalat(e) }
  console.error(`[SIMANTAP] Kueri "${label}" gagal:`, e?.message || e)
  if (daftar.some((x) => x.label === label)) return
  daftar = [...daftar, g]
  umumkan()
}

export function useGalatKueri() {
  return useSyncExternalStore((f) => { pendengar.add(f); return () => pendengar.delete(f) }, () => daftar)
}
