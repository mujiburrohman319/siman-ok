// Penilaian proses (R4c): kinerja satker dari jejak tiket & laporan wasdal, kinerja analis KPKNL,
// dan langkah skenario bertipe tiket. Fungsi murni — diuji di tests/penilaianProses.test.js.
import { JENIS_USULAN } from './bmn.js'
import { dokumenWajib } from './pengelolaan.js'
import { STATUS_TIKET } from './tiket.js'

const JAM = 3600 * 1000
const HARI = 24 * JAM
/** Timestamp Firestore | Date | ISO | ms → ms. */
export const ms = (w) => (w == null ? null : typeof w === 'number' ? w : w.toMillis ? w.toMillis() : w.seconds != null ? w.seconds * 1000 : new Date(w).getTime())
const batas01 = (x) => Math.max(0, Math.min(1, x))
const bulat = (x) => Math.round(x * 100) / 100

/** Aksi yang mengembalikan tiket ke satker (menandakan permohonan kurang tertib). */
export const AKSI_KEMBALI_SATKER = ['kembalikan_operator', 'kembalikan_satker', 'minta_kelengkapan', 'kembalikan_tl']
/** Aksi yang menandakan dokumen permohonan tidak lengkap. */
export const AKSI_KURANG_DOKUMEN = ['kembalikan_satker', 'minta_kelengkapan']

/**
 * Ringkasan satu tiket dari log statusnya.
 * @returns {{id, jenis, asetIds, status, final, dibuatMs, kirimMs, ajukanMs, selesaiMs, lamaHari, kembali, kurangDokumen,
 *            analisUid, durasiAnalisisJam, revisiAnalisis}}
 */
export function ringkasTiket(tiket, log = []) {
  const urut = [...log].sort((a, b) => ms(a.waktu) - ms(b.waktu))
  const pertama = (aksi) => ms(urut.find((l) => l.aksi === aksi)?.waktu)
  const hitung = (daftar) => urut.filter((l) => daftar.includes(l.aksi)).length
  const final = !!STATUS_TIKET[tiket.status]?.akhir
  const dibuatMs = ms(urut[0]?.waktu) ?? ms(tiket.createdAt)
  const selesaiMs = final ? ms(urut.at(-1)?.waktu) : null
  // durasi analisis: setiap disposisi → selesai_analisis berikutnya (dijumlah bila ada revisi)
  let durasi = 0, mulai = null, adaAnalisis = false
  for (const l of urut) {
    if (l.aksi === 'disposisi' || l.aksi === 'revisi_analisis') mulai = ms(l.waktu)
    if ((l.aksi === 'selesai_analisis' || l.aksi === 'minta_kelengkapan') && mulai != null) { durasi += ms(l.waktu) - mulai; mulai = null; adaAnalisis = true }
  }
  return {
    id: tiket.id, jenis: tiket.jenis, asetIds: tiket.asetIds || [], status: tiket.status, final,
    dibuatMs, kirimMs: pertama('kirim'), ajukanMs: pertama('ajukan'), selesaiMs,
    lamaHari: final && dibuatMs != null ? bulat((selesaiMs - dibuatMs) / HARI) : null,
    kembali: hitung(AKSI_KEMBALI_SATKER), kurangDokumen: hitung(AKSI_KURANG_DOKUMEN) > 0,
    analisUid: tiket.analisUid || null,
    durasiAnalisisJam: adaAnalisis ? bulat(durasi / JAM) : null,
    revisiAnalisis: hitung(['revisi_analisis']),
  }
}

/** Ambang skor proses (latihan; dapat disesuaikan). */
export const AMBANG_PROSES = { lamaIdealHari: 7, lamaMaksHari: 30, potongPerKembali: 25, analisIdealJam: 24, analisMaksJam: 168 }

/**
 * Skor proses satker 0..100 dari ringkasan tiket dan laporan wasdal periodik.
 * laporanWasdal = [{status, tepatWaktu, dikirimPada}] (satu per periode yang sudah lewat batas atau sudah dikirim).
 * Komponen tanpa data diabaikan dari rata-rata. Mengembalikan {skor|null, komponen[]}.
 */
export function skorProses({ tiket = [], laporanWasdal = [] }, a = AMBANG_PROSES) {
  const komponen = []
  const add = (kode, nama, skor, ket) => komponen.push({ kode, nama, skor: skor == null ? null : bulat(skor * 100), ket })
  const selesai = tiket.filter((t) => t.lamaHari != null)
  if (selesai.length) {
    const rata = selesai.reduce((s, t) => s + t.lamaHari, 0) / selesai.length
    add('lama', 'Lama penyelesaian tiket', batas01(1 - (rata - a.lamaIdealHari) / (a.lamaMaksHari - a.lamaIdealHari)), `rata-rata ${bulat(rata)} hari (${selesai.length} tiket selesai)`)
  } else add('lama', 'Lama penyelesaian tiket', null, 'belum ada tiket selesai')
  const diajukan = tiket.filter((t) => t.kirimMs != null)
  if (diajukan.length) {
    const lengkap = diajukan.filter((t) => !t.kurangDokumen).length
    add('dokumen', 'Kelengkapan dokumen', lengkap / diajukan.length, `${lengkap} dari ${diajukan.length} tiket tanpa permintaan kelengkapan`)
    const kembali = diajukan.reduce((s, t) => s + t.kembali, 0)
    add('kembali', 'Jumlah pengembalian', batas01(1 - (kembali / diajukan.length) * (a.potongPerKembali / 100)), `${kembali} kali dikembalikan pada ${diajukan.length} tiket`)
  } else {
    add('dokumen', 'Kelengkapan dokumen', null, 'belum ada tiket yang dikirim')
    add('kembali', 'Jumlah pengembalian', null, 'belum ada tiket yang dikirim')
  }
  if (laporanWasdal.length) {
    const tepat = laporanWasdal.filter((l) => l.dikirimPada && l.tepatWaktu).length
    add('wasdal', 'Ketepatan laporan wasdal', tepat / laporanWasdal.length, `${tepat} dari ${laporanWasdal.length} laporan tepat waktu`)
  } else add('wasdal', 'Ketepatan laporan wasdal', null, 'belum ada periode laporan')
  const ada = komponen.filter((k) => k.skor != null)
  return { skor: ada.length ? bulat(ada.reduce((s, k) => s + k.skor, 0) / ada.length) : null, komponen }
}

/**
 * Kinerja analis KPKNL (mahasiswa yang ditugaskan): kecepatan (jam analisis) dan ketepatan (tanpa revisi koordinator).
 * @returns {[uid]: {jumlah, rataJam, kecepatan, ketepatan, skor}}
 */
export function skorAnalis(ringkasan, a = AMBANG_PROSES) {
  const per = {}
  for (const t of ringkasan) if (t.analisUid && t.durasiAnalisisJam != null) (per[t.analisUid] ||= []).push(t)
  return Object.fromEntries(Object.entries(per).map(([uid, l]) => {
    const rataJam = l.reduce((s, t) => s + t.durasiAnalisisJam, 0) / l.length
    const kecepatan = batas01(1 - (rataJam - a.analisIdealJam) / (a.analisMaksJam - a.analisIdealJam)) * 100
    const ketepatan = (l.filter((t) => !t.revisiAnalisis).length / l.length) * 100
    return [uid, { jumlah: l.length, rataJam: bulat(rataJam), kecepatan: bulat(kecepatan), ketepatan: bulat(ketepatan), skor: bulat((kecepatan + ketepatan) / 2) }]
  }))
}

/**
 * Kriteria langkah skenario bertipe tiket.
 * kunci: {tipe:'tiket', jenisUsulan, target?:{kodeBarang, nup}, batas?: 'YYYY-MM-DD', dokumen?: string[]}
 * t: ringkasan tiket + dokumen[] (jenisDokumen terunggah); asetMap: {id: aset}
 */
export function kriteriaTiket(kunci, t, asetMap = {}) {
  const k = []
  const add = (nama, bobot, harap, dapat, ok) => k.push({ nama, bobot, harap, dapat, ok })
  add('Jenis usulan', 35, JENIS_USULAN[kunci.jenisUsulan]?.nama || kunci.jenisUsulan, t ? JENIS_USULAN[t.jenis]?.nama || t.jenis : '—', !!t && t.jenis === kunci.jenisUsulan)
  if (kunci.target?.kodeBarang) {
    const aset = (t?.asetIds || []).map((id) => asetMap[id]).filter(Boolean)
    add('Aset yang diusulkan', 25, `${kunci.target.kodeBarang} NUP ${kunci.target.nup}`, aset.length ? aset.map((x) => `${x.kodeBarang} NUP ${x.nup}`).join(', ') : '—',
      aset.some((x) => x.kodeBarang === kunci.target.kodeBarang && Number(x.nup) === Number(kunci.target.nup)))
  }
  const wajib = kunci.dokumen?.length ? kunci.dokumen : dokumenWajib(kunci.jenisUsulan, 'permohonan')
  const kurang = wajib.filter((d) => !(t?.dokumen || []).includes(d))
  add('Dokumen permohonan', 20, wajib.join(', '), t ? (kurang.length ? `kurang: ${kurang.join(', ')}` : 'lengkap') : '—', !!t && !kurang.length)
  const ajukan = t?.ajukanMs != null ? new Date(t.ajukanMs + 7 * JAM).toISOString().slice(0, 10) : null // tanggal WIB
  add('Diajukan ke Pengelola Barang', 20, kunci.batas ? `paling lambat ${kunci.batas}` : 'diajukan', ajukan || 'belum diajukan', !!ajukan && (!kunci.batas || ajukan <= kunci.batas))
  return k
}

const skorDari = (k) => {
  const total = k.reduce((s, x) => s + x.bobot, 0)
  return total ? k.reduce((s, x) => s + (x.ok ? x.bobot : 0), 0) / total : 0
}

/** Pilih tiket terbaik (belum terpakai) untuk kunci tiket. Mengembalikan {tiketId, skor, kriteria}. */
export function cocokkanTiket(kunci, tiket, asetMap, terpakai = new Set()) {
  let terbaik = null
  for (const t of tiket.filter((x) => !terpakai.has(x.id) && x.status !== '9.3' && x.jenis === kunci.jenisUsulan)) {
    const k = kriteriaTiket(kunci, t, asetMap)
    const s = skorDari(k)
    if (!terbaik || s > terbaik.skor) terbaik = { tiketId: t.id, skor: s, kriteria: k }
  }
  return terbaik || { tiketId: null, skor: 0, kriteria: kriteriaTiket(kunci, null, asetMap) }
}
