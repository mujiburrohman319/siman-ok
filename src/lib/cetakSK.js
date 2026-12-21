// Cetakan Surat Keputusan persetujuan pengelolaan BMN (SIMULASI) beserta lampiran daftar aset.
// Format meniru struktur keputusan secara umum; bukan formulir resmi dan tanpa logo/kop instansi.
import { namaBerkas } from './ekspor.js'
import { rupiah, tanggalID } from './bmn.js'

/**
 * sk = {nomor, tanggal, namaJenis, pemutus, mitra, jangkaWaktu, ralat[], nomorTiket, ditetapkanNama}
 * satker = {kode, nama}; aset = [{kodeBarang, nup, namaBarang, merk, nilai}]
 */
export async function unduhSK(sk, satker, aset = []) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const L = pdf.internal.pageSize.getWidth()
  const kiri = 20
  const lebarTeks = L - 40
  let y = 18
  const tengah = (t, size = 11, gaya = 'bold') => { pdf.setFont('helvetica', gaya).setFontSize(size).text(t, L / 2, y, { align: 'center' }); y += size * 0.5 }
  const para = (t, size = 10) => {
    pdf.setFont('helvetica', 'normal').setFontSize(size)
    const baris = pdf.splitTextToSize(t, lebarTeks)
    pdf.text(baris, kiri, y)
    y += baris.length * 4.8 + 2
  }

  pdf.setFontSize(8).setTextColor(150).text('DOKUMEN SIMULASI PEMBELAJARAN — BUKAN KEPUTUSAN RESMI', L / 2, 10, { align: 'center' })
  pdf.setTextColor(20)
  tengah(`KEPUTUSAN ${String(sk.pemutus || 'KEPALA KPKNL').toUpperCase()} (SIMULASI)`, 12)
  tengah(`NOMOR ${sk.nomor}`, 10, 'normal')
  y += 2
  tengah('TENTANG', 10, 'normal')
  const judul = pdf.splitTextToSize(`PERSETUJUAN ${String(sk.namaJenis || '').toUpperCase()} BARANG MILIK NEGARA PADA ${String(satker?.nama || '').toUpperCase()}`, lebarTeks)
  pdf.setFont('helvetica', 'bold').setFontSize(10).text(judul, L / 2, y, { align: 'center' })
  y += judul.length * 5 + 4

  para(`Menimbang: bahwa berdasarkan permohonan Satuan Kerja ${satker?.kode || ''} ${satker?.nama || ''} pada tiket ${sk.nomorTiket || '-'} serta hasil penelitian, perlu menetapkan keputusan tentang persetujuan ${String(sk.namaJenis || '').toLowerCase()} Barang Milik Negara.`)
  para('Mengingat: Peraturan Pemerintah Nomor 27 Tahun 2014 sebagaimana telah diubah dengan Peraturan Pemerintah Nomor 28 Tahun 2020 tentang Pengelolaan Barang Milik Negara/Daerah.')
  y += 1
  tengah('MEMUTUSKAN', 10)
  y += 1
  para(`KESATU: Menyetujui ${String(sk.namaJenis || '').toLowerCase()} Barang Milik Negara sebagaimana tercantum dalam Lampiran Keputusan ini${sk.mitra ? ` kepada/dengan ${sk.mitra}` : ''}.`)
  if (sk.jangkaWaktu) para(`KEDUA: Jangka waktu ${sk.jangkaWaktu.bulan} bulan, terhitung sejak ${tanggalID(sk.jangkaWaktu.mulai)} sampai dengan ${tanggalID(sk.jangkaWaktu.selesai)}.`)
  para(`${sk.jangkaWaktu ? 'KETIGA' : 'KEDUA'}: Kuasa Pengguna Barang wajib melaksanakan tindak lanjut dan melaporkannya sesuai ketentuan.`)
  para(`Keputusan ini mulai berlaku pada tanggal ditetapkan.${sk.ralat?.length ? ` Telah diralat ${sk.ralat.length} kali; ralat terakhir mengganti nomor ${sk.ralat.at(-1).nomorLama}.` : ''}`)

  y += 4
  const xTtd = L - 80
  pdf.setFont('helvetica', 'normal').setFontSize(10)
  pdf.text(`Ditetapkan pada tanggal ${tanggalID(sk.tanggal)}`, xTtd, y)
  pdf.text(String(sk.pemutus || 'Kepala KPKNL'), xTtd, y + 5)
  pdf.text('ttd. (simulasi)', xTtd, y + 18)
  pdf.text(sk.ditetapkanNama || '..............................', xTtd, y + 24)

  pdf.addPage()
  y = 18
  pdf.setFont('helvetica', 'bold').setFontSize(10).text(`LAMPIRAN KEPUTUSAN NOMOR ${sk.nomor}`, kiri, y)
  pdf.setFont('helvetica', 'normal').text(`Tanggal ${tanggalID(sk.tanggal)} — Daftar Barang Milik Negara`, kiri, y + 5)
  const baris = aset.length
    ? aset.map((a, i) => [i + 1, a.kodeBarang, a.nup, `${a.namaBarang}${a.merk ? ` (${a.merk})` : ''}`, rupiah(a.nilai)])
    : (sk.ringkasAset || []).map((r, i) => [i + 1, r, '', '', ''])
  autoTable(pdf, {
    startY: y + 10,
    head: [['No', 'Kode Barang', 'NUP', 'Nama Barang', 'Nilai Perolehan']],
    body: baris,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 1.8, lineColor: [203, 213, 225], lineWidth: 0.1, textColor: [30, 41, 59] },
    headStyles: { fillColor: [226, 242, 239], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 4: { halign: 'right' } },
    margin: { left: kiri, right: kiri },
  })
  const n = pdf.getNumberOfPages()
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i)
    pdf.setFontSize(7).setTextColor(120)
    pdf.text('SIMANTAP — Aplikasi Simulasi Pembelajaran, bukan dokumen resmi.', kiri, pdf.internal.pageSize.getHeight() - 8)
    pdf.text(`Halaman ${i} dari ${n}`, L - kiri, pdf.internal.pageSize.getHeight() - 8, { align: 'right' })
  }
  pdf.save(`${namaBerkas(`SK ${sk.nomor}`)}.pdf`)
}
