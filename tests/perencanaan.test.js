import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  AKSI_RKBMN, PerencanaanError, aksiRKBMN, barisDariSbsk, barisHasilPenelaahan, bentukAwal, cekObjekRP3, cekRP3Usulan,
  kekuranganPenelitian, pihakRKBMN, rekapKolektif, sbskEksisting, terapkanAksiRKBMN, terapkanRekomendasi, transisiRkbmnRules,
} from '../src/lib/perencanaan.js'
import { REFERENSI_DEFAULT } from '../src/lib/bmn.js'

test('RKBMN berjenjang: APIP → Eselon I → Pengguna Barang → Pengelola, catatan wajib saat mengembalikan', () => {
  let d = { status: 'reviu_apip', riwayat: [] }
  assert.throws(() => terapkanAksiRKBMN(d, 'es1_lolos', { nama: 'X' }), PerencanaanError)
  assert.throws(() => terapkanAksiRKBMN(d, 'apip_lolos', { nama: 'APIP' }), /CHR/)
  d = { ...d, ...terapkanAksiRKBMN(d, 'apip_lolos', { nama: 'APIP', catatan: 'Sesuai' }) }
  assert.equal(d.status, 'verif_es1')
  assert.equal(d.reviuApip.catatan, 'Sesuai')
  assert.throws(() => terapkanAksiRKBMN(d, 'es1_kembali', { nama: 'Es1' }), /catatan/)
  d = { ...d, ...terapkanAksiRKBMN(d, 'es1_lolos', { nama: 'Es1' }) }
  assert.equal(d.status, 'verif_pb')
  assert.equal(d.verifikasi.es1.hasil, 'lolos')
  const kembali = terapkanAksiRKBMN(d, 'pb_kembali', { nama: 'PB', catatan: 'Lengkapi SBSK' })
  assert.equal(kembali.status, 'dikembalikan')
  assert.equal(kembali.verifikasi.pb.hasil, 'dikembalikan')
  assert.equal(kembali.verifikasi.es1.hasil, 'lolos')
  d = { ...d, ...terapkanAksiRKBMN(d, 'pb_lolos', { nama: 'PB' }) }
  assert.equal(d.status, 'diajukan')
  assert.equal(d.riwayat.length, 3)
})

test('RKBMN berjenjang: pihak dari penugasan dan transisi sama dengan rules', () => {
  const pen = { peran: ['analis_kpknl'], satkerTugas: ['s2'], eselon1: ['s1'], penggunaBarang: ['s3'] }
  assert.deepEqual(pihakRKBMN('s1', { penugasan: pen }), ['eselon1'])
  assert.deepEqual(pihakRKBMN('s2', { penugasan: pen, apip: true }), ['apip', 'analis'])
  assert.ok(pihakRKBMN('s9', { isStaff: true }).includes('pengguna_barang'))
  assert.deepEqual(aksiRKBMN({ status: 'verif_es1' }, ['eselon1']).map((a) => a.kode), ['es1_lolos', 'es1_kembali'])
  assert.deepEqual(aksiRKBMN({ status: 'verif_es1' }, ['pengguna_barang']), [])
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  const m = rules.match(/function TRANSISI_RKBMN\(\) \{\s*return \[([^\]]*)\]/)
  assert.ok(m, 'TRANSISI_RKBMN() ada di rules')
  assert.deepEqual(m[1].split(',').map((x) => x.trim().replace(/'/g, '')).filter(Boolean), transisiRkbmnRules())
  assert.equal(AKSI_RKBMN.length, 6)
})

test('RP3BMN: syarat objek per jenis & bentuk', () => {
  const aktifIdle = { status: 'aktif', kondisi: 'B', statusPenggunaan: 'idle', kodeBarang: '4.01.01.01.001' }
  const rb = { status: 'aktif', kondisi: 'RB', statusPenggunaan: 'digunakan_sendiri', kodeBarang: '3.10.01.02.002' }
  const hilang = { status: 'hilang', kondisi: 'B', kodeBarang: '3.10.01.02.002' }
  assert.equal(cekObjekRP3(aktifIdle, 'pemanfaatan', 'sewa').boleh, true)
  assert.equal(cekObjekRP3(rb, 'pemanfaatan', 'sewa').boleh, false)
  assert.equal(cekObjekRP3({ ...aktifIdle, statusPenggunaan: 'dimanfaatkan' }, 'pemanfaatan', 'sewa').boleh, false)
  assert.ok(cekObjekRP3({ ...rb, kondisi: 'B' }, 'pemanfaatan', 'bgs_bsg').peringatan.length > 0)
  assert.equal(cekObjekRP3(rb, 'penghapusan', 'pemusnahan').boleh, true)
  assert.equal(cekObjekRP3(aktifIdle, 'penghapusan', 'pemusnahan').boleh, false)
  assert.equal(cekObjekRP3(hilang, 'penghapusan', 'sebab_lain').boleh, true)
  assert.equal(cekObjekRP3(hilang, 'pemindahtanganan', 'penjualan').boleh, false)
  assert.equal(cekObjekRP3({ ...aktifIdle, statusPenggunaan: 'digunakan_sendiri' }, 'penggunaan', 'psp').boleh, false)
  assert.equal(bentukAwal(hilang, 'penghapusan'), 'sebab_lain')
  assert.equal(bentukAwal(rb, 'penghapusan'), 'pemusnahan')
})

test('Hasil penelaahan: nilai usulan vs disetujui, rekomendasi analis, rekap kolektif', () => {
  const p = { jenis: 'pengadaan', status: 'diajukan', baris: [
    { id: 'b1', uraian: 'Laptop', usulan: 4, hargaSatuan: 10, keputusan: { status: 'setuju' } },
    { id: 'b2', uraian: 'Mobil', usulan: 2, hargaSatuan: 100, keputusan: { status: 'ubah', jumlah: 1 } },
    { id: 'b3', uraian: 'Gedung', usulan: 1, hargaSatuan: 1000, keputusan: { status: 'tolak', catatan: 'Ada BMN idle' } },
  ] }
  const hp = barisHasilPenelaahan(p)
  assert.deepEqual(hp.total, { usulan: 1240, disetujui: 140 })
  assert.equal(hp.rows[1].jumlahDisetujui, 1)
  assert.equal(hp.rows[2].keputusan, 'Ditolak')
  const m = { jenis: 'pemanfaatan', status: 'disetujui', baris: [{ asetId: 'a1', label: 'Gedung', bentuk: 'sewa', biaya: 50, keputusan: { status: 'ubah', jumlah: 60 } }] }
  assert.equal(barisHasilPenelaahan(m).rows[0].uraian, 'Gedung — Sewa')
  assert.equal(barisHasilPenelaahan(m).total.disetujui, 60)
  const r = rekapKolektif([{ satkerId: 's1', ...p, penelitian: { tanggal: 'x' } }, { satkerId: 's2', ...m }])
  assert.equal(r.diteliti, 1)
  assert.equal(r.rows[0].siapTelaah, true)
  assert.equal(r.total.disetujui, 200)
  const isi = terapkanRekomendasi([{ id: 'b1' }, { id: 'b2', keputusan: { status: 'tolak' } }], { b1: { status: 'setuju' }, b2: { status: 'setuju' } })
  assert.equal(isi[0].keputusan.status, 'setuju')
  assert.equal(isi[1].keputusan.status, 'tolak')
  const dok = { jenis: 'pengadaan', reviuApip: { catatan: 'ok' }, verifikasi: { es1: { hasil: 'lolos' }, pb: { hasil: 'lolos' } } }
  assert.deepEqual(kekuranganPenelitian(dok, { surat_pengantar: true }), ['Sesuai Daftar Barang/SIMAK-BMN satker', 'Didukung data SBSK eksisting'])
  assert.equal(kekuranganPenelitian({ ...dok, jenis: 'pemeliharaan' }, { surat_pengantar: true, data_bmn: true }).length, 0)
})

test('SBSK eksisting: kebutuhan vs BMN dikuasai, idle, luas bangunan, baris RKBMN', () => {
  const aset = [
    { kodeBarang: '3.10.01.02.002', status: 'aktif', kondisi: 'B', statusPenggunaan: 'digunakan_sendiri' },
    { kodeBarang: '3.10.01.02.001', status: 'aktif', kondisi: 'RR' },
    { kodeBarang: '3.10.01.02.002', status: 'aktif', kondisi: 'B', statusPenggunaan: 'idle' },
    { kodeBarang: '3.10.01.02.002', status: 'aktif', kondisi: 'RB' },
    { kodeBarang: '3.10.01.02.002', status: 'dihapus', kondisi: 'B' },
    { kodeBarang: '4.01.01.01.001', status: 'aktif', kondisi: 'B', kib: { luasBangunan: 300 } },
    { kodeBarang: '3.02.01.01.001', status: 'aktif', kondisi: 'B' },
  ]
  const h = sbskEksisting(REFERENSI_DEFAULT.sbsk, aset, { 'laptop-pegawai': 6, 'ruang-pegawai': 50, 'aadb-jabatan': 1, 'aadb-operasional': 1 })
  const laptop = h.find((x) => x.sbskId === 'laptop-pegawai')
  assert.deepEqual([laptop.kebutuhan, laptop.eksisting, laptop.idle, laptop.rusakBerat, laptop.selisih, laptop.status], [6, 2, 1, 1, 4, 'kurang'])
  const ruang = h.find((x) => x.sbskId === 'ruang-pegawai')
  assert.deepEqual([ruang.kebutuhan, ruang.eksisting, ruang.status], [225, 300, 'lebih'])
  assert.equal(h.find((x) => x.sbskId === 'aadb-jabatan').status, 'sesuai')
  const baris = barisDariSbsk(h, (k) => `${k}.002`, () => 'id')
  assert.equal(baris.length, 2) // laptop (4 − 1 idle = 3) & kendaraan operasional (2 − 0)
  assert.equal(baris.find((b) => b.sbskId === 'laptop-pegawai').usulan, 3)
  assert.equal(sbskEksisting([{ id: 'x', jenis: 'Meja', standar: 1 }], aset, { x: 2 })[0].status, 'tanpa_pemetaan')
})

test('RP3BMN: cek usulan pengelolaan tercantum dalam RP3BMN yang ditetapkan', () => {
  const rk = [{ jenis: 'pemanfaatan', status: 'disetujui', baris: [{ asetId: 'a1', bentuk: 'sewa', keputusan: { status: 'setuju' } }, { asetId: 'a2', bentuk: 'sewa', keputusan: { status: 'tolak' } }] }]
  assert.deepEqual(cekRP3Usulan(rk, 'sewa', ['a1', 'a2']), { relevan: true, jenis: 'pemanfaatan', tercantum: ['a1'], belum: ['a2'] })
  assert.deepEqual(cekRP3Usulan(rk, 'pinjam_pakai', ['a1']).belum, ['a1'])
  assert.equal(cekRP3Usulan(rk, 'jenis_lain', ['a1']).relevan, false)
})
