// Cetak Kartu Identitas Barang (KIB) per aset dan label NUP ber-QR (SIMULASI, tanpa logo instansi).
import { cariKode } from '../data/kodeBarang.js'
import { KIB } from '../data/kib.js'
import { KONDISI, STATUS_ASET, STATUS_PENGGUNAAN, akunAset, hitungPenyusutan, rupiah, tanggalID } from './bmn.js'
import { namaBerkas } from './ekspor.js'

/** Isi QR label: teks ringkas yang dapat dibaca pemindai mana pun (bukan URL). */
export function isiQR(aset, satker) {
  return ['SIMANTAP-SIMULASI', satker?.kode || '-', aset.kodeBarang, `NUP ${aset.nup}`, aset.namaBarang].join('|')
}

/** Baris kartu: identitas umum + field KIB sesuai jenis barang. Mengembalikan {judul, umum[[l,v]], kib[[l,v]]}. */
export function isiKartu(aset, tanggal = new Date()) {
  const kode = cariKode(aset.kodeBarang)
  const def = kode?.kib && KIB[kode.kib]
  const susut = hitungPenyusutan(aset, tanggal)
  const umum = [
    ['Kode barang', aset.kodeBarang], ['NUP', String(aset.nup)], ['Nama barang', aset.namaBarang], ['Merk/tipe', aset.merk || '-'],
    ['Akun neraca', akunAset(aset)], ['Tanggal perolehan', tanggalID(aset.tglPerolehan)], ['Asal perolehan', aset.asalPerolehan || '-'],
    ['Nilai perolehan', rupiah(aset.nilai)], ['Akumulasi penyusutan', rupiah(susut.akumulasi)], ['Nilai buku', rupiah(susut.nilaiBuku)],
    ['Kondisi', KONDISI[aset.kondisi] || '-'], ['Status', STATUS_ASET[aset.status] || '-'],
    ['Status penggunaan', STATUS_PENGGUNAAN[aset.statusPenggunaan] || '-'], ['Lokasi ruangan', aset.lokasiRuang || '-'],
  ]
  const kib = def ? def.field.map((f) => [f.l, f.t === 'date' && aset.kib?.[f.k] ? tanggalID(aset.kib[f.k]) : String(aset.kib?.[f.k] ?? '-') || '-']) : []
  return { judul: def ? def.nama : 'Kartu Identitas Barang', umum, kib }
}

async function qrDataUrl(teks) {
  const QR = await import('qrcode')
  return (QR.default || QR).toDataURL(teks, { margin: 1, width: 240, errorCorrectionLevel: 'M' })
}

/** Unduh KIB satu aset (A4 potret) dengan QR di pojok kanan atas. */
export async function unduhKIB(aset, satker, { foto = null } = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const L = pdf.internal.pageSize.getWidth()
  const k = isiKartu(aset)
  pdf.setFontSize(8).setTextColor(150).text('DOKUMEN SIMULASI PEMBELAJARAN — BUKAN DOKUMEN RESMI', L / 2, 10, { align: 'center' })
  pdf.setTextColor(20).setFont('helvetica', 'bold').setFontSize(13).text(k.judul.toUpperCase(), 20, 22)
  pdf.setFont('helvetica', 'normal').setFontSize(10).text(`${satker?.kode || ''} · ${satker?.nama || ''}`, 20, 28)
  pdf.addImage(await qrDataUrl(isiQR(aset, satker)), 'PNG', L - 48, 14, 28, 28)
  if (foto?.startsWith('data:image/jpeg')) { try { pdf.addImage(foto, 'JPEG', L - 80, 14, 28, 28) } catch { /* foto rusak: abaikan */ } }
  const tabel = (judul, baris, startY) => autoTable(pdf, {
    startY, head: [[judul, '']], body: baris, theme: 'grid', margin: { left: 20, right: 20 },
    styles: { fontSize: 9, cellPadding: 1.8 }, headStyles: { fillColor: [15, 118, 110] }, columnStyles: { 0: { cellWidth: 55, fontStyle: 'bold' } },
  })
  tabel('Identitas barang', k.umum, 46)
  if (k.kib.length) tabel(`Rincian ${k.judul}`, k.kib, pdf.lastAutoTable.finalY + 6)
  const y = pdf.lastAutoTable.finalY + 16
  pdf.setFontSize(9).text(`Dicetak ${tanggalID(new Date())}`, 20, y)
  pdf.text('Kuasa Pengguna Barang', L - 70, y)
  pdf.text('(.................................)', L - 70, y + 22)
  pdf.save(`${namaBerkas(`KIB ${aset.kodeBarang} NUP ${aset.nup}`)}.pdf`)
}

/** Unduh label NUP ber-QR untuk satu atau banyak aset (A4, 3 × 8 label 63,5 × 33,9 mm). */
export async function unduhLabel(daftarAset, satker) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = 63.5, H = 33.9, X0 = 7.2, Y0 = 12.9, KOLOM = 3, BARIS = 8
  for (let i = 0; i < daftarAset.length; i++) {
    const a = daftarAset[i]
    const n = i % (KOLOM * BARIS)
    if (i && n === 0) pdf.addPage()
    const x = X0 + (n % KOLOM) * W, y = Y0 + Math.floor(n / KOLOM) * H
    pdf.setDrawColor(200).roundedRect(x + 1, y + 1, W - 2, H - 2, 2, 2)
    pdf.addImage(await qrDataUrl(isiQR(a, satker)), 'PNG', x + 3, y + 4, 25, 25)
    pdf.setTextColor(20).setFont('helvetica', 'bold').setFontSize(8).text(`${a.kodeBarang}`, x + 30, y + 8)
    pdf.setFontSize(11).text(`NUP ${a.nup}`, x + 30, y + 14)
    pdf.setFont('helvetica', 'normal').setFontSize(7).text(pdf.splitTextToSize(a.namaBarang, W - 33).slice(0, 2), x + 30, y + 19)
    pdf.setFontSize(6).setTextColor(120).text(pdf.splitTextToSize(`${satker?.kode || ''} · simulasi`, W - 33)[0], x + 30, y + 29)
  }
  pdf.save(`${namaBerkas(`Label NUP ${satker?.kode || ''}`)}.pdf`)
}
