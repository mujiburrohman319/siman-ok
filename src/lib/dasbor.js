// Dashboard per fungsi (penatausahaan, pengamanan, pemeliharaan, pemanfaatan, pemindahtanganan & penghapusan)
// dan rekapitulasi per tingkat (satker → Pengguna Barang/kelas). Fungsi murni, tanpa Firebase.
import { GOLONGAN, cariKode, golonganDari } from '../data/kodeBarang.js'
import { JENIS_TRANSAKSI, cekObjekPemeliharaan, hitungPenyusutan } from './bmn.js'

export const TAB_DASBOR = [
  ['penatausahaan', 'Penatausahaan'],
  ['pengamanan', 'Pengamanan'],
  ['pemeliharaan', 'Pemeliharaan'],
  ['pemanfaatan', 'Pemanfaatan'],
  ['pemindahtanganan', 'Pemindahtanganan & penghapusan'],
]

const persen = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)
const dikuasai = (a) => !['dihapus'].includes(a.status)
const aktif = (a) => a.status === 'aktif'
const nilaiTrx = (t) => Math.abs((t.efek || []).reduce((s, e) => s + (Number(e.nilai) || 0), 0)) || Number(t.nilai) || 0

export function ringkasPenatausahaan(aset = [], transaksi = [], hariIni = new Date()) {
  const ada = aset.filter(dikuasai)
  const intra = ada.filter((a) => a.intrakomptabel !== false && ['aktif', 'dihentikan'].includes(a.status))
  const nilai = intra.reduce((s, a) => s + (Number(a.nilai) || 0), 0)
  const susut = intra.reduce((s, a) => s + hitungPenyusutan(a, hariIni).akumulasi, 0)
  const perGolongan = Object.entries(GOLONGAN).map(([g, label]) => {
    const l = ada.filter((a) => golonganDari(a.kodeBarang) === g)
    return { golongan: g, label, jumlah: l.length, nilai: l.reduce((s, a) => s + (Number(a.nilai) || 0), 0) }
  }).filter((r) => r.jumlah)
  const kondisi = { B: 0, RR: 0, RB: 0 }
  ada.forEach((a) => { kondisi[a.kondisi] = (kondisi[a.kondisi] || 0) + 1 })
  const bulan = hariIni.toISOString().slice(0, 7)
  return {
    nup: ada.length, nilai, susut, nilaiBuku: nilai - susut,
    intra: intra.length, ekstra: ada.filter((a) => a.intrakomptabel === false).length,
    perGolongan, kondisi,
    trxBulanIni: transaksi.filter((t) => String(t.tanggal || '').slice(0, 7) === bulan).length,
    trxTotal: transaksi.length,
  }
}

export function ringkasPengamanan(aset = [], hariIni = new Date()) {
  const ak = aset.filter(aktif)
  const tgl = hariIni.toISOString().slice(0, 10)
  const tanah = ak.filter((a) => golonganDari(a.kodeBarang) === '2')
  const gedung = ak.filter((a) => cariKode(a.kodeBarang)?.kib === 'gedung')
  const aab = ak.filter((a) => cariKode(a.kodeBarang)?.kib === 'aab')
  const isi = (v) => !!String(v || '').trim()
  const butir = [
    { id: 'sertifikat', aspek: 'Administrasi', label: 'Tanah bersertifikat', ada: tanah.filter((a) => isi(a.kib?.sertifikat)).length, dari: tanah.length },
    { id: 'imb', aspek: 'Administrasi', label: 'Gedung ber-IMB/PBG', ada: gedung.filter((a) => isi(a.kib?.imb)).length, dari: gedung.length },
    { id: 'bpkb', aspek: 'Administrasi', label: 'Kendaraan ber-BPKB', ada: aab.filter((a) => isi(a.kib?.bpkb)).length, dari: aab.length },
    { id: 'stnk', aspek: 'Administrasi', label: 'STNK masih berlaku', ada: aab.filter((a) => a.kib?.stnkBerlaku && a.kib.stnkBerlaku >= tgl).length, dari: aab.length },
    { id: 'lokasi', aspek: 'Fisik', label: 'Lokasi/ruang tercatat', ada: ak.filter((a) => isi(a.lokasiRuang)).length, dari: ak.length },
    { id: 'foto', aspek: 'Fisik', label: 'Memiliki foto aset', ada: ak.filter((a) => a.foto?.thumb).length, dari: ak.length },
    { id: 'psp', aspek: 'Hukum', label: 'Status penggunaan ditetapkan (PSP)', ada: ak.filter((a) => a.statusPenggunaan && a.statusPenggunaan !== 'belum_psp').length, dari: ak.length },
  ].map((b) => ({ ...b, persen: persen(b.ada, b.dari) }))
  const relevan = butir.filter((b) => b.dari)
  const skor = relevan.length ? Math.round(relevan.reduce((s, b) => s + b.persen, 0) / relevan.length) : null
  return { butir, skor, hilang: aset.filter((a) => a.status === 'hilang').length }
}

export function ringkasPemeliharaan(aset = [], rkbmn = [], ref, tahun) {
  const ak = aset.filter(aktif)
  const objek = ak.filter((a) => cekObjekPemeliharaan(a, ref).boleh)
  const rk = rkbmn.find((d) => d.jenis === 'pemeliharaan' && (!tahun || Number(d.tahun) === Number(tahun)))
  const dalamRk = new Set((rk?.baris || []).map((b) => b.asetId))
  const disetujui = (rk?.baris || []).reduce((s, b) => s + (b.keputusan?.status === 'setuju' ? Number(b.biaya) || 0 : b.keputusan?.status === 'ubah' ? Number(b.keputusan.jumlah) || 0 : 0), 0)
  return {
    kondisi: { B: ak.filter((a) => a.kondisi === 'B').length, RR: ak.filter((a) => a.kondisi === 'RR').length, RB: ak.filter((a) => a.kondisi === 'RB').length },
    objek: objek.length,
    rusakRinganObjek: objek.filter((a) => a.kondisi === 'RR').length,
    tercakupRKBMN: objek.filter((a) => dalamRk.has(a.id)).length,
    statusRKBMN: rk?.status || null,
    biayaUsulan: (rk?.baris || []).reduce((s, b) => s + (Number(b.biaya) || 0), 0),
    biayaDisetujui: disetujui,
    rusakBerat: aset.filter((a) => a.kondisi === 'RB' || a.status === 'rusak_berat').length,
  }
}

export function ringkasPemanfaatan(aset = [], pnbp = []) {
  const ak = aset.filter(aktif)
  const dimanfaatkan = ak.filter((a) => a.statusPenggunaan === 'dimanfaatkan')
  const perJenis = {}
  dimanfaatkan.forEach((a) => { const j = a.pemanfaatan?.jenis || 'lainnya'; perJenis[j] = (perJenis[j] || 0) + 1 })
  const idle = ak.filter((a) => a.statusPenggunaan === 'idle')
  const lunas = pnbp.filter((p) => p.ntpn)
  return {
    dimanfaatkan: dimanfaatkan.length, nilaiDimanfaatkan: dimanfaatkan.reduce((s, a) => s + (Number(a.nilai) || 0), 0),
    perJenis: Object.entries(perJenis).map(([jenis, jumlah]) => ({ jenis, jumlah })),
    idle: idle.length, nilaiIdle: idle.reduce((s, a) => s + (Number(a.nilai) || 0), 0),
    pnbpTagihan: pnbp.reduce((s, p) => s + (Number(p.nilai) || 0), 0),
    pnbpLunas: lunas.reduce((s, p) => s + (Number(p.nilai) || 0), 0),
    jumlahBilling: pnbp.length, jumlahLunas: lunas.length,
    rasioPemanfaatan: persen(dimanfaatkan.length, dimanfaatkan.length + idle.length),
  }
}

const JENIS_PEMINDAHTANGANAN = ['penjualan', 'hibah_keluar', 'tukar_menukar_keluar', 'pmpp']
const JENIS_PENGHAPUSAN = ['pemusnahan', 'penghapusan', 'penyerahan_ke_pengelola', 'transfer_keluar']

export function ringkasPemindahtanganan(aset = [], transaksi = []) {
  const kelompok = (daftar) => daftar.map((jenis) => {
    const l = transaksi.filter((t) => t.jenis === jenis)
    return { jenis, nama: JENIS_TRANSAKSI[jenis]?.nama || jenis, jumlah: l.length, nilai: l.reduce((s, t) => s + nilaiTrx(t), 0) }
  })
  const pindah = kelompok(JENIS_PEMINDAHTANGANAN)
  const hapus = kelompok(JENIS_PENGHAPUSAN)
  const calon = aset.filter((a) => ['rusak_berat', 'hilang'].includes(a.status) || (a.status === 'aktif' && a.kondisi === 'RB'))
  return {
    pindah, hapus,
    jumlahPindah: pindah.reduce((s, r) => s + r.jumlah, 0), nilaiPindah: pindah.reduce((s, r) => s + r.nilai, 0),
    jumlahHapus: hapus.reduce((s, r) => s + r.jumlah, 0), nilaiHapus: hapus.reduce((s, r) => s + r.nilai, 0),
    calonHapus: calon.length, nilaiCalonHapus: calon.reduce((s, a) => s + (Number(a.nilai) || 0), 0),
  }
}

/** Seluruh ringkasan fungsi untuk satu satker. */
export function ringkasSatker({ aset = [], transaksi = [], pnbp = [], rkbmn = [], ref, tahun, hariIni = new Date() }) {
  return {
    penatausahaan: ringkasPenatausahaan(aset, transaksi, hariIni),
    pengamanan: ringkasPengamanan(aset, hariIni),
    pemeliharaan: ringkasPemeliharaan(aset, rkbmn, ref, tahun),
    pemanfaatan: ringkasPemanfaatan(aset, pnbp),
    pemindahtanganan: ringkasPemindahtanganan(aset, transaksi),
  }
}

/** Indikator utama satu satker untuk tabel rekapitulasi per tingkat. */
export const INDIKATOR_REKAP = [
  { id: 'nup', label: 'NUP', ambil: (r) => r.penatausahaan.nup, jumlah: true },
  { id: 'nilai', label: 'Nilai perolehan', ambil: (r) => r.penatausahaan.nilai, jumlah: true, rupiah: true },
  { id: 'nilaiBuku', label: 'Nilai buku', ambil: (r) => r.penatausahaan.nilaiBuku, jumlah: true, rupiah: true },
  { id: 'pengamanan', label: 'Skor pengamanan', ambil: (r) => r.pengamanan.skor, rata: true },
  { id: 'rb', label: 'Rusak berat', ambil: (r) => r.pemeliharaan.rusakBerat, jumlah: true },
  { id: 'idle', label: 'BMN idle', ambil: (r) => r.pemanfaatan.idle, jumlah: true },
  { id: 'pnbp', label: 'PNBP lunas', ambil: (r) => r.pemanfaatan.pnbpLunas, jumlah: true, rupiah: true },
  { id: 'hapus', label: 'Pemindahtanganan + penghapusan', ambil: (r) => r.pemindahtanganan.jumlahPindah + r.pemindahtanganan.jumlahHapus, jumlah: true },
]

/** Rekapitulasi per tingkat: baris per satker + total tingkat Pengguna Barang (kelas). list = [{satker, ringkas}] */
export function rekapTingkat(list = []) {
  const rows = list.map(({ satker, ringkas }) => ({ satker, nilai: Object.fromEntries(INDIKATOR_REKAP.map((i) => [i.id, i.ambil(ringkas)])) }))
  const total = Object.fromEntries(INDIKATOR_REKAP.map((i) => {
    const v = rows.map((r) => r.nilai[i.id]).filter((x) => x != null)
    return [i.id, i.rata ? (v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null) : v.reduce((s, x) => s + x, 0)]
  }))
  return { rows, total }
}
