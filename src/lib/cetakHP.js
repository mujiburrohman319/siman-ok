// Cetakan Hasil Penelaahan RKBMN/RP3BMN (SIMULASI): per satker atau kolektif (satu Pengguna Barang/kelas).
// Struktur meniru dokumen hasil penelaahan secara umum; bukan formulir resmi dan tanpa logo/kop instansi.
import { namaBerkas } from './ekspor.js'
import { rupiah, tanggalID } from './bmn.js'
import { JENIS_RKBMN, barisHasilPenelaahan, rekapKolektif } from './perencanaan.js'

const GAYA = {
  theme: 'grid',
  styles: { fontSize: 8, cellPadding: 1.6, lineColor: [203, 213, 225], lineWidth: 0.1, textColor: [30, 41, 59] },
  headStyles: { fillColor: [226, 242, 239], textColor: [15, 23, 42], fontStyle: 'bold' },
}

/**
 * item = [{satker:{kode,nama}, dok}] (satu item = cetakan per satker; banyak item = kolektif).
 * opsi = {tahun, jenis, penelaah}
 */
export async function unduhHasilPenelaahan(item, { tahun, jenis, penelaah = '' } = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' })
  const L = pdf.internal.pageSize.getWidth()
  const kiri = 14
  const nama = JENIS_RKBMN[jenis]?.label || jenis
  const grup = JENIS_RKBMN[jenis]?.grup || 'RKBMN'
  const kolektif = item.length > 1
  let y = 16

  pdf.setFontSize(8).setTextColor(150).text('DOKUMEN SIMULASI PEMBELAJARAN — BUKAN DOKUMEN RESMI', L / 2, 9, { align: 'center' })
  pdf.setTextColor(20).setFont('helvetica', 'bold').setFontSize(12)
  pdf.text(`HASIL PENELAAHAN ${grup} ${nama.toUpperCase()} TAHUN ANGGARAN ${tahun}`, L / 2, y, { align: 'center' })
  y += 6
  pdf.setFont('helvetica', 'normal').setFontSize(10)
  pdf.text(kolektif ? `Penelaahan kolektif — ${item.length} satuan kerja` : `${item[0].satker?.kode || ''} · ${item[0].satker?.nama || ''}`, L / 2, y, { align: 'center' })
  y += 8

  if (kolektif) {
    const r = rekapKolektif(item.map((x) => ({ satkerId: x.satker?.kode, ...x.dok })))
    autoTable(pdf, {
      ...GAYA, startY: y, margin: { left: kiri, right: kiri },
      head: [['No', 'Satuan kerja', 'Baris', 'Nilai usulan', 'Nilai disetujui', 'Status']],
      body: [
        ...item.map((x, i) => [i + 1, `${x.satker?.kode || ''} · ${x.satker?.nama || ''}`, r.rows[i].jumlahBaris, rupiah(r.rows[i].nilaiUsulan), rupiah(r.rows[i].nilaiDisetujui), x.dok.status === 'disetujui' ? 'Ditetapkan' : 'Dalam penelaahan']),
        ['', 'Jumlah', r.total.baris, rupiah(r.total.usulan), rupiah(r.total.disetujui), ''],
      ],
      columnStyles: { 0: { halign: 'center', cellWidth: 10 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    })
    y = pdf.lastAutoTable.finalY + 8
  }

  for (const { satker, dok } of item) {
    const hp = barisHasilPenelaahan(dok)
    if (y > pdf.internal.pageSize.getHeight() - 50) { pdf.addPage(); y = 16 }
    if (kolektif) { pdf.setFont('helvetica', 'bold').setFontSize(10).text(`${satker?.kode || ''} · ${satker?.nama || ''}`, kiri, y); y += 3 }
    const pengadaan = jenis === 'pengadaan'
    autoTable(pdf, {
      ...GAYA, startY: y + 2, margin: { left: kiri, right: kiri },
      head: [['No', pengadaan ? 'Uraian kebutuhan (program/kegiatan)' : 'BMN — bentuk: rencana', 'Jml usulan', 'Jml disetujui', 'Nilai usulan', 'Nilai disetujui', 'Hasil', 'Catatan penelaah']],
      body: [
        ...hp.rows.map((r, i) => [i + 1, r.uraian, r.jumlahUsulan, r.jumlahDisetujui, rupiah(r.nilaiUsulan), rupiah(r.nilaiDisetujui), r.keputusan, r.catatan]),
        ['', 'Jumlah', '', '', rupiah(hp.total.usulan), rupiah(hp.total.disetujui), '', ''],
      ],
      columnStyles: { 0: { halign: 'center', cellWidth: 9 }, 1: { cellWidth: 80 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
    })
    y = pdf.lastAutoTable.finalY + 4
    pdf.setFont('helvetica', 'normal').setFontSize(8.5)
    const jejak = [
      dok.reviuApip?.catatan && `CHR APIP: ${dok.reviuApip.catatan}`,
      dok.verifikasi?.es1 && `Verifikasi Eselon I (${dok.verifikasi.es1.oleh}): ${dok.verifikasi.es1.catatan || 'lolos'}`,
      dok.verifikasi?.pb && `Verifikasi Pengguna Barang (${dok.verifikasi.pb.oleh}): ${dok.verifikasi.pb.catatan || 'lolos'}`,
      dok.penelitian?.simpulan && `Penelitian KPKNL (${dok.penelitian.oleh}): ${dok.penelitian.simpulan}`,
      dok.telaah?.catatan && `Catatan penelaahan: ${dok.telaah.catatan}`,
    ].filter(Boolean)
    for (const t of jejak) {
      const b = pdf.splitTextToSize(t, L - 2 * kiri)
      if (y + b.length * 4 > pdf.internal.pageSize.getHeight() - 14) { pdf.addPage(); y = 16 }
      pdf.text(b, kiri, y); y += b.length * 4
    }
    y += 6
  }

  if (y > pdf.internal.pageSize.getHeight() - 40) { pdf.addPage(); y = 20 }
  const ttd = item.length === 1 && item[0].dok.tandaTangan?.length ? item[0].dok.tandaTangan : [
    { peran: 'Pengguna Barang (simulasi)', nama: '..............................' },
    { peran: 'Pengelola Barang (simulasi)', nama: penelaah || '..............................' },
  ]
  pdf.setFontSize(9.5)
  ttd.forEach((t, i) => {
    const x = i === 0 ? kiri + 10 : L - 90
    pdf.text(t.peran, x, y)
    pdf.text('ttd. (simulasi)', x, y + 14)
    pdf.text(`${t.nama}${t.tanggal ? ` — ${tanggalID(t.tanggal)}` : ''}`, x, y + 20)
  })

  const n = pdf.getNumberOfPages()
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i)
    pdf.setFontSize(7).setTextColor(120)
    pdf.text('SIMANTAP — Aplikasi Simulasi Pembelajaran, bukan dokumen resmi.', kiri, pdf.internal.pageSize.getHeight() - 7)
    pdf.text(`Halaman ${i} dari ${n}`, L - kiri, pdf.internal.pageSize.getHeight() - 7, { align: 'right' })
    pdf.setTextColor(20)
  }
  pdf.save(`${namaBerkas(`Hasil Penelaahan ${nama} TA ${tahun}${kolektif ? ' kolektif' : ` ${item[0].satker?.kode || ''}`}`)}.pdf`)
}
