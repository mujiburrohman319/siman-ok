// Wasdal persediaan dan hasil rekonsiliasi: temuan tambahan "Pemantauan oleh Sistem" di luar aset tetap.
// Fungsi murni (tanpa Firebase), diuji di tests/wasdalPersediaan.test.js. Digabung ke temuanWasdal() (wasdal.js).
// Temuan di sini tidak memiliki asetIds (bukan tingkat NUP), sehingga tidak masuk baris otomatis laporan wasdal per aset;
// rinciannya memakai barangIds (persediaan) atau periode (rekonsiliasi).
import { rupiah } from './bmn.js'
import { rekonsiliasi } from './rekonsiliasi.js'

/** Batas hari tanpa pemakaian sebelum persediaan dianggap berpotensi usang (latihan; dapat diubah via ref.batasUsangHari). */
export const BATAS_USANG_HARI = 365
/** Opname semesteran dianggap tepat bila tanggalnya dalam bulan terakhir semester s.d. 31 hari setelah akhir semester (latihan). */
export const TOLERANSI_OPNAME_HARI = 31

const ARAH_PAKAI = ['pemakaian', 'transfer_keluar', 'hibah_keluar', 'usang']
const iso = (d) => new Date(d).toISOString().slice(0, 10)
const geser = (tgl, hari) => { const d = new Date(`${tgl}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + hari); return iso(d) }
const pisah = (n) => Number(n || 0).toLocaleString('id-ID')

/** Semester yang memuat tanggal t (ISO): {kode, label, mulai, akhir}. */
export function semesterDari(t) {
  const y = Number(t.slice(0, 4))
  return t.slice(5, 7) <= '06'
    ? { kode: `${y}-S1`, label: `Semester I ${y}`, mulai: `${y}-01-01`, akhir: `${y}-06-30` }
    : { kode: `${y}-S2`, label: `Semester II ${y}`, mulai: `${y}-07-01`, akhir: `${y}-12-31` }
}

/** Semester terakhir yang sudah berakhir sebelum tanggal t. */
export function semesterSelesaiTerakhir(t) {
  const s = semesterDari(t)
  return semesterDari(geser(s.mulai, -1))
}

/** Rentang tanggal opname yang diterima untuk semester s: bulan terakhir semester s.d. akhir + toleransi. */
export function jendelaOpname(s) {
  return { mulai: `${s.akhir.slice(0, 7)}-01`, akhir: geser(s.akhir, TOLERANSI_OPNAME_HARI) }
}

/**
 * Status opname semesteran: apakah semester terakhir yang selesai sudah di-opname.
 * opname = [{tanggal, nomorBA}] (koleksi opnamePersediaan) — mutasi bersumber opname juga dihitung.
 * @returns {{semester, wajib:boolean, opname:object|null, jendela, jatuhTempo:boolean}}
 */
export function statusOpnameSemester({ barang = [], mutasi = [], opname = [], tanggal = new Date() }) {
  const hariIni = iso(tanggal)
  const s = semesterSelesaiTerakhir(hariIni)
  const j = jendelaOpname(s)
  // Wajib bila ada persediaan yang sudah tercatat sampai akhir semester tersebut.
  const wajib = mutasi.some((m) => m.tanggal <= s.akhir) && barang.length > 0
  const catatan = [
    ...opname.map((o) => ({ tanggal: o.tanggal, nomorBA: o.nomorBA })),
    ...mutasi.filter((m) => m.sumber?.opname).map((m) => ({ tanggal: m.tanggal, nomorBA: m.sumber.opname })),
  ]
  const ada = catatan.filter((o) => o.tanggal >= j.mulai && o.tanggal <= j.akhir).sort((a, b) => (a.tanggal < b.tanggal ? -1 : 1))[0] || null
  return { semester: s, wajib, opname: ada, jendela: j, jatuhTempo: hariIni > j.akhir }
}

/** Barang bersaldo yang tidak dipakai sejak batas hari: [{barang, sejak, hari, nilai}]. */
export function persediaanUsang({ barang = [], mutasi = [], tanggal = new Date(), batasHari = BATAS_USANG_HARI }) {
  const hariIni = iso(tanggal)
  const batas = geser(hariIni, -batasHari)
  const out = []
  for (const b of barang) {
    if (!(b.saldoQty > 0) || !b.lapisan?.length) continue
    const tertua = b.lapisan[0].tanggal
    const pakaiTerakhir = mutasi.filter((m) => m.barangId === b.id && ARAH_PAKAI.includes(m.jenis)).map((m) => m.tanggal).sort().at(-1)
    const sejak = pakaiTerakhir && pakaiTerakhir > tertua ? pakaiTerakhir : tertua
    if (sejak >= batas) continue
    const hari = Math.round((new Date(`${hariIni}T00:00:00Z`) - new Date(`${sejak}T00:00:00Z`)) / 864e5)
    const nilai = b.lapisan.reduce((s, l) => s + l.qty * l.harga, 0)
    out.push({ barang: b, sejak, hari, nilai })
  }
  return out.sort((a, b) => b.hari - a.hari)
}

/**
 * Periode rekonsiliasi (semester) yang memiliki data SAKTI, beserta hasil rekonsiliasi terkini dan status BAR.
 * dokRekon = dokumen satker/{s}/rekonsiliasi/{periode}: {id|periode, status, penjelasan{akun}}
 */
export function periodeRekonsiliasi({ transaksi = [], mutasiPersediaan = [], sakti = [], dokRekon = [], tanggal = new Date() }) {
  const hariIni = iso(tanggal)
  const kode = [...new Set(sakti.filter((s) => s.tanggal).map((s) => semesterDari(s.tanggal).kode))].sort()
  return kode.map((k) => {
    const s = semesterDari(k.endsWith('S1') ? `${k.slice(0, 4)}-01-01` : `${k.slice(0, 4)}-07-01`)
    const r = rekonsiliasi({ transaksi, mutasiPersediaan, sakti, mulai: s.mulai, akhir: s.akhir })
    const dok = dokRekon.find((d) => (d.periode || d.id) === k) || null
    const penjelasan = dok?.penjelasan || {}
    const tanpaPenjelasan = r.perAkun.filter((x) => x.selisih !== 0 && !String(penjelasan[x.akun] || '').trim())
    return { semester: s, hasil: r, dok, final: dok?.status === 'final', selesai: hariIni > s.akhir, tanpaPenjelasan }
  })
}

/**
 * Temuan wasdal persediaan + rekonsiliasi. Bentuk sama dengan temuanWasdal(): {kode, tingkat, judul, uraian, rekomendasi,
 * dasar, tautan, asetIds:[], barangIds?, kelompok}.
 */
export function temuanPersediaan({ persediaan = [], mutasiPersediaan = [], opnamePersediaan = [], transaksi = [], sakti = [], rekonsiliasi: dokRekon = [], ref = {}, tanggal = new Date() }) {
  const out = []
  const tambah = (t) => out.push({ asetIds: [], ...t })

  // 15. Opname fisik persediaan semesteran
  const op = statusOpnameSemester({ barang: persediaan, mutasi: mutasiPersediaan, opname: opnamePersediaan, tanggal })
  if (op.wajib && !op.opname && op.jatuhTempo) {
    tambah({
      kode: 'OPNAME_PERSEDIAAN', kelompok: 'persediaan', tingkat: 'sedang', tautan: '/persediaan',
      judul: `Opname fisik persediaan ${op.semester.label} belum dilaksanakan`,
      uraian: `Tidak ada Berita Acara opname bertanggal ${op.jendela.mulai} s.d. ${op.jendela.akhir}; saldo persediaan pada neraca belum diyakini sesuai fisik.`,
      rekomendasi: 'Laksanakan opname fisik, buat Berita Acara, lalu bukukan hasilnya di menu Persediaan → Opname fisik (selisih dibukukan otomatis).',
      dasar: 'PMK 181/2016 — inventarisasi persediaan setiap akhir semester',
    })
  }

  // 16. Persediaan berpotensi usang (tidak dipakai lama)
  const batasHari = Number(ref?.batasUsangHari) > 0 ? Number(ref.batasUsangHari) : BATAS_USANG_HARI
  const usang = persediaanUsang({ barang: persediaan, mutasi: mutasiPersediaan, tanggal, batasHari })
  if (usang.length) {
    tambah({
      kode: 'PERSEDIAAN_USANG', kelompok: 'persediaan', tingkat: 'sedang', tautan: '/persediaan', barangIds: usang.map((u) => u.barang.id),
      judul: 'Persediaan tidak dipakai lebih dari ' + pisah(batasHari) + ' hari (berpotensi usang)',
      uraian: usang.slice(0, 5).map((u) => `${u.barang.nama}: ${pisah(u.barang.saldoQty)} ${u.barang.satuan || ''} senilai ${rupiah(u.nilai)}, tidak dipakai ${pisah(u.hari)} hari`).join('; ')
        + (usang.length > 5 ? `; dan ${usang.length - 5} barang lain` : '') + '.',
      rekomendasi: 'Periksa kondisi fisik. Bila usang/rusak, buat Berita Acara dan bukukan mutasi "Usang / Rusak"; bila masih layak, rencanakan pemakaian atau hentikan pengadaan barang sejenis.',
      dasar: 'PSAP 05 — persediaan usang/rusak tidak lagi disajikan sebagai aset lancar',
    })
  }

  // 17. Mutasi usang/rusak tanpa Berita Acara
  const usangTanpaBA = mutasiPersediaan.filter((m) => m.jenis === 'usang' && !/berita acara/i.test(m.dokumen?.jenis || ''))
  if (usangTanpaBA.length) {
    tambah({
      kode: 'USANG_TANPA_BA', kelompok: 'persediaan', tingkat: 'rendah', tautan: '/persediaan', barangIds: [...new Set(usangTanpaBA.map((m) => m.barangId))],
      judul: 'Pengurangan persediaan usang/rusak tanpa Berita Acara',
      uraian: `${usangTanpaBA.length} mutasi "Usang / Rusak" memakai dokumen sumber selain Berita Acara.`,
      rekomendasi: 'Pengeluaran persediaan usang/rusak didukung Berita Acara pemeriksaan; lengkapi dokumen sumbernya.',
      dasar: 'PMK 181/2016 — pembukuan berdasarkan dokumen sumber',
    })
  }

  // 18–19. Hasil rekonsiliasi SIMAK-BMN vs SAKTI
  const per = periodeRekonsiliasi({ transaksi, mutasiPersediaan, sakti, dokRekon, tanggal })
  const selisih = per.filter((p) => p.tanpaPenjelasan.length)
  if (selisih.length) {
    tambah({
      kode: 'REKON_SELISIH', kelompok: 'rekonsiliasi', tingkat: 'tinggi', tautan: '/rekonsiliasi', periode: selisih.map((p) => p.semester.kode),
      judul: 'Selisih rekonsiliasi SIMAK-BMN dan SAKTI belum dijelaskan',
      uraian: selisih.map((p) => `${p.semester.label}: ` + p.tanpaPenjelasan.map((x) => `${x.akun} selisih ${rupiah(x.selisih)}`).join(', ')).join('; ') + '.',
      rekomendasi: 'Telusuri per SP2D di menu Rekonsiliasi: bukukan transaksi yang belum dicatat atau koreksi akun/nilai, lalu jelaskan selisih yang tersisa.',
      dasar: 'Rekonsiliasi internal SIMAK-BMN dengan SAKTI setiap semester',
    })
  }
  const belumFinal = per.filter((p) => p.selesai && !p.final && !p.tanpaPenjelasan.length)
  if (belumFinal.length) {
    tambah({
      kode: 'REKON_BELUM_FINAL', kelompok: 'rekonsiliasi', tingkat: 'rendah', tautan: '/rekonsiliasi', periode: belumFinal.map((p) => p.semester.kode),
      judul: 'Berita Acara Rekonsiliasi belum difinalkan',
      uraian: `${belumFinal.map((p) => p.semester.label).join(', ')} sudah berakhir dan memiliki realisasi SAKTI, tetapi BAR belum final.`,
      rekomendasi: 'Finalkan Berita Acara Rekonsiliasi di menu Rekonsiliasi setelah semua selisih dijelaskan.',
      dasar: 'Rekonsiliasi internal SIMAK-BMN dengan SAKTI setiap semester',
    })
  }
  return out
}
