// Inventarisasi payung tingkat Pengguna Barang (K/L = kelas): tim ber-ST, diturunkan ke satker, laporan per tingkat.
// Fungsi murni, tanpa Firebase. Lembar kerja tiap satker tetap memakai koleksi satker/{s}/inventarisasi.

export class PayungError extends Error {}

export const STATUS_PAYUNG = {
  draft: { label: 'Draf — penyiapan tim', tone: 'slate' },
  berjalan: { label: 'Berjalan di satker', tone: 'amber' },
  selesai: { label: 'Selesai — laporan Pengguna Barang', tone: 'teal' },
}
export const PERAN_TIM = { ketua: 'Ketua tim', sekretaris: 'Sekretaris', anggota: 'Anggota' }
export const JENIS_PAYUNG = { sensus: 'Sensus barang', opname_kdp: 'Opname fisik KDP' }

export const nomorPayung = (tahun, urut) => `INV-${tahun}-${String(urut).padStart(3, '0')}`

/** Syarat menurunkan inventarisasi ke satker: ST tim, ketua + minimal satu anggota lain, satker sasaran, jadwal wajar. */
export function syaratTurunkan(p = {}) {
  const k = []
  if (!String(p.judul || '').trim()) k.push('Judul kegiatan belum diisi')
  if (!String(p.nomorST || '').trim()) k.push('Nomor surat tugas tim belum diisi')
  const tim = (p.tim || []).filter((t) => String(t.nama || '').trim())
  if (!tim.some((t) => t.peran === 'ketua')) k.push('Tim belum memiliki ketua')
  if (tim.length < 2) k.push('Tim minimal dua orang')
  if (!(p.satkerIds || []).length) k.push('Belum ada satker sasaran')
  if (!p.mulai || !p.batas) k.push('Tanggal mulai dan batas penyelesaian wajib diisi')
  else if (p.batas < p.mulai) k.push('Batas penyelesaian sebelum tanggal mulai')
  return k
}

/** Dokumen sesi inventarisasi yang diturunkan ke satu satker (status diisi db: berjalan). */
export function sesiTurunan(p, payungId) {
  if (syaratTurunkan(p).length) throw new PayungError(syaratTurunkan(p).join('; '))
  return {
    jenis: p.jenis || 'sensus', tanggal: p.mulai, batas: p.batas, payungId, payungNomor: p.nomor || '',
    tim: (p.tim || []).filter((t) => String(t.nama || '').trim()), nomorST: p.nomorST, hasil: {},
  }
}

/**
 * Rekap tingkat Pengguna Barang dari sesi satker yang terhubung ke payung.
 * sesiList = [{id, satkerId, status, ringkasan, selesaiPada}]
 */
export function rekapPayung(p, sesiList = []) {
  const rows = (p.satkerIds || []).map((satkerId) => {
    const s = sesiList.find((x) => x.satkerId === satkerId)
    const r = s?.ringkasan || {}
    const selesai = s?.status === 'selesai'
    return {
      satkerId, sesiId: s?.id || null,
      status: !s ? 'belum_diturunkan' : selesai ? 'selesai' : 'berjalan',
      diperiksa: r.diperiksa || 0, ditemukan: r.ditemukan || 0, kondisiBerubah: r.kondisiBerubah || 0, tidakDitemukan: r.tidakDitemukan || 0,
      tepatWaktu: selesai ? !!(s.selesaiPada && String(s.selesaiPada).slice(0, 10) <= p.batas) : null,
      nomorBA: s?.nomorBA || '',
    }
  })
  const jumlah = (k) => rows.reduce((t, r) => t + r[k], 0)
  const total = { diperiksa: jumlah('diperiksa'), ditemukan: jumlah('ditemukan'), kondisiBerubah: jumlah('kondisiBerubah'), tidakDitemukan: jumlah('tidakDitemukan') }
  const selesai = rows.filter((r) => r.status === 'selesai').length
  return {
    rows, total, selesai,
    persenSelesai: rows.length ? Math.round((selesai / rows.length) * 100) : 0,
    tepatWaktu: rows.filter((r) => r.tepatWaktu).length,
    semuaSelesai: rows.length > 0 && selesai === rows.length,
    persenDitemukan: total.diperiksa ? Math.round((total.ditemukan / total.diperiksa) * 1000) / 10 : 0,
  }
}

/** Syarat menutup payung dengan Laporan Hasil Inventarisasi tingkat Pengguna Barang. */
export function syaratTutup(p, rekap, laporan = {}) {
  const k = []
  if (p.status !== 'berjalan') k.push('Inventarisasi belum diturunkan ke satker')
  if (!rekap.semuaSelesai) k.push(`Baru ${rekap.selesai}/${rekap.rows.length} satker selesai`)
  if (!String(laporan.nomor || '').trim()) k.push('Nomor laporan hasil inventarisasi belum diisi')
  if (!laporan.tanggal) k.push('Tanggal laporan belum diisi')
  return k
}
