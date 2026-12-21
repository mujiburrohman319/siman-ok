// Cek kesiapan proyek Firebase sungguhan (rules terbaru terpasang, indeks tersedia).
// Emulator tidak menegakkan indeks, sehingga kueri collection group bisa lolos uji lokal tetapi gagal di proyek asli.
// Fungsi murni: daftar cek berupa deskriptor kueri (dibangun menjadi kueri Firestore di halaman Kesiapan).

export const KELOMPOK_CEK = {
  konfigurasi: 'Konfigurasi & profil',
  rules: 'Aturan keamanan (rules)',
  indeks: 'Indeks kueri lintas satker',
}

/**
 * Deskriptor: {id, kelompok, label, fitur, tipe 'doc'|'koleksi'|'group', path(ctx)|koleksi, filter [field, op, nilai], butuhKelas}.
 * Nilai '__cek__' sengaja tidak pernah ada: kueri tetap dievaluasi rules dan indeks tanpa membaca data.
 */
export const DAFTAR_CEK = [
  { id: 'referensi', kelompok: 'rules', label: 'Baca referensi/config', fitur: 'Dasar', tipe: 'doc', path: () => ['referensi', 'config'] },
  { id: 'kelas', kelompok: 'rules', label: 'Daftar kelas', fitur: 'Dasar', tipe: 'koleksi', path: () => ['kelas'] },
  { id: 'satker', kelompok: 'rules', label: 'Daftar satker', fitur: 'Dasar', tipe: 'koleksi', path: () => ['satker'] },
  { id: 'penugasan', kelompok: 'rules', label: 'Penugasan analis/verifikator (semua kelas)', fitur: 'R4a/R5b', tipe: 'group', koleksi: 'penugasan' },
  { id: 'payung', kelompok: 'rules', label: 'Inventarisasi payung kelas', fitur: 'R5c', tipe: 'koleksi', butuhKelas: true, path: (c) => ['kelas', c.kelasId, 'inventarisasiPayung'] },
  { id: 'konsolidasi', kelompok: 'rules', label: 'Konsolidasi wasdal berjenjang', fitur: 'R5c', tipe: 'koleksi', butuhKelas: true, path: (c) => ['kelas', c.kelasId, 'konsolidasiWasdal'], filter: ['periodeId', '==', '__cek__'] },
  { id: 'tiket-koordinator', kelompok: 'indeks', label: 'Tiket menunggu koordinator', fitur: 'Tugas Saya (dosen)', tipe: 'group', koleksi: 'tiket', filter: ['posisi', 'in', ['koordinator', 'analis']] },
  { id: 'tiket-analis', kelompok: 'indeks', label: 'Tiket disposisi analis', fitur: 'Tugas Saya (analis)', tipe: 'group', koleksi: 'tiket', filter: ['analisUid', '==', '__cek__'] },
  { id: 'rkbmn-diajukan', kelompok: 'indeks', label: 'RKBMN menunggu penelaahan', fitur: 'Telaah', tipe: 'group', koleksi: 'rkbmn', filter: ['status', '==', 'diajukan'] },
  { id: 'rkbmn-berjenjang', kelompok: 'indeks', label: 'RKBMN verifikasi berjenjang', fitur: 'Telaah', tipe: 'group', koleksi: 'rkbmn', filter: ['status', 'in', ['verif_es1', 'verif_pb']] },
  { id: 'rkbmn-perubahan', kelompok: 'indeks', label: 'Usulan perubahan hasil penelaahan', fitur: 'Telaah', tipe: 'group', koleksi: 'rkbmn', filter: ['perubahan.status', '==', 'diajukan'] },
  { id: 'usulan', kelompok: 'indeks', label: 'Usulan lama menunggu keputusan', fitur: 'Telaah', tipe: 'group', koleksi: 'usulan', filter: ['status', '==', 'diajukan'] },
  { id: 'inventarisasi-payung', kelompok: 'indeks', label: 'Lembar kerja turunan inventarisasi payung', fitur: 'R5c', tipe: 'group', koleksi: 'inventarisasi', filter: ['payungId', '==', '__cek__'] },
]

const POLA_TAUTAN = /https:\/\/console\.firebase\.google\.com\/[^\s"')]+/

/** Menggolongkan galat Firestore menjadi tindakan yang dapat dikerjakan dosen. */
export function klasifikasiGalat(e) {
  const kode = String(e?.code || '').replace(/^firestore\//, '')
  const pesan = String(e?.message || e || '')
  if (kode === 'permission-denied') return { jenis: 'rules', pesan: 'Ditolak rules — rules di proyek belum versi terbaru (atau profil Anda bukan dosen).' }
  if (kode === 'failed-precondition' || /requires an? (collection group )?index|index/i.test(pesan)) {
    const tautan = pesan.match(POLA_TAUTAN)?.[0] || null
    return { jenis: 'indeks', pesan: 'Indeks belum tersedia untuk kueri ini.', tautan }
  }
  if (kode === 'unavailable' || kode === 'deadline-exceeded' || /waktu habis/i.test(pesan)) return { jenis: 'jaringan', pesan: 'Tidak dapat menghubungi Firestore (jaringan/database).' }
  if (kode === 'not-found') return { jenis: 'database', pesan: 'Database tidak ditemukan — periksa VITE_FIRESTORE_DB (mis. siman).' }
  return { jenis: 'lain', pesan: pesan || 'Galat tidak dikenal' }
}

/** Cek konfigurasi tanpa jaringan: proyek, nama database, emulator, peran. */
export function cekKonfigurasi({ projectId, database, emulator, role }) {
  return [
    { id: 'proyek', kelompok: 'konfigurasi', label: 'Proyek Firebase', ok: !!projectId, info: projectId || 'VITE_FIREBASE_PROJECT_ID kosong' },
    { id: 'database', kelompok: 'konfigurasi', label: 'Database Firestore', ok: !!database && database !== '(default)', peringatan: database === '(default)', info: database === '(default)' ? '(default) — rules & data proyek ini ada di database bernama "siman"; isi VITE_FIRESTORE_DB' : database },
    { id: 'emulator', kelompok: 'konfigurasi', label: 'Mode', ok: !emulator, peringatan: !!emulator, info: emulator ? 'Emulator lokal — bukan proyek sungguhan' : 'Proyek sungguhan' },
    { id: 'peran', kelompok: 'konfigurasi', label: 'Peran akun ini', ok: ['pengelola', 'admin'].includes(role), info: role || 'tanpa profil' },
  ]
}

/** Ringkasan hasil: hasil[] = {id, kelompok, label, ok, peringatan?, galat?: klasifikasiGalat()}. */
export function ringkasKesiapan(hasil = []) {
  const gagal = hasil.filter((h) => !h.ok && !h.peringatan && !h.lewati)
  const indeks = gagal.filter((h) => h.galat?.jenis === 'indeks')
  const tautan = [...new Set(indeks.map((h) => h.galat.tautan).filter(Boolean))]
  return {
    jumlah: hasil.length,
    lulus: hasil.filter((h) => h.ok).length,
    gagal: gagal.length,
    peringatan: hasil.filter((h) => h.peringatan).length,
    rulesLama: gagal.some((h) => h.galat?.jenis === 'rules'),
    indeksKurang: indeks.length,
    tautanIndeks: tautan,
    jaringan: gagal.some((h) => ['jaringan', 'database'].includes(h.galat?.jenis)),
    siap: gagal.length === 0,
  }
}
