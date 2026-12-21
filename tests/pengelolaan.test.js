import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  KEWENANGAN_DEFAULT, PengelolaanError, cekLangkahAktif, dokumenKurang, dokumenWajib, jadwalPembayaran, jangkaWaktu, kodeBilling,
  langkahTindakLanjut, nilaiTagihan, pemutusUsulan, ringkasTindakLanjut, statusJangkaWaktu, syaratAksi, tambahBulan, validasiLelang,
  validasiMatriks, validasiNTPN, validasiRalat, validasiSK,
} from '../src/lib/pengelolaan.js'
import { JENIS_USULAN } from '../src/lib/bmn.js'

test('matriks kewenangan: jenis spesifik didahulukan, lalu grup menurut rentang nilai', () => {
  assert.equal(pemutusUsulan('sewa', 4_200_000_000).kode, 'kpknl')
  assert.equal(pemutusUsulan('sewa', 12_000_000_000).kode, 'kanwil')
  assert.equal(pemutusUsulan('ksp', 1).kode, 'direktur')
  assert.equal(pemutusUsulan('pemusnahan', 850_000).kode, 'pengguna_barang')
  assert.equal(pemutusUsulan('penjualan', 1_000_000_000).kode, 'kanwil') // batas bawah inklusif
  assert.equal(pemutusUsulan('hibah', 200_000_000_000).label, 'Menteri Keuangan')
  const kustom = [{ jenis: 'Penghapusan', nilaiMin: 0, nilaiMaks: null, pemutus: 'menteri' }]
  assert.equal(pemutusUsulan('penghapusan', 5, kustom).kode, 'menteri')
  assert.equal(pemutusUsulan('psp', 5, kustom).kode, 'kpknl') // tidak ada baris cocok → bawaan KPKNL
})

test('matriks bawaan sah dan setiap jenis × nilai punya pemutus', () => {
  assert.deepEqual(validasiMatriks(KEWENANGAN_DEFAULT), [])
  for (const j of Object.keys(JENIS_USULAN)) for (const n of [0, 5e7, 5e8, 5e9, 5e10, 5e11]) assert.ok(pemutusUsulan(j, n).baris, `${j} ${n}`)
  assert.equal(validasiMatriks([{ jenis: 'x', nilaiMin: 5, nilaiMaks: 1, pemutus: 'raja' }]).length, 3)
})

test('dokumen wajib per tahap dan kekurangannya', () => {
  assert.deepEqual(dokumenWajib('sewa', 'permohonan'), ['Surat Permohonan', 'Surat Pernyataan Calon Penyewa', 'Perhitungan Nilai Sewa'])
  assert.deepEqual(dokumenWajib('sewa', 'penetapan'), ['Nota Analisis'])
  assert.deepEqual(dokumenWajib('hibah', 'tindak_lanjut'), ['Naskah Hibah dan BAST'])
  assert.deepEqual(dokumenKurang(['A', 'B'], [{ jenisDokumen: 'B' }, { jenisDokumen: 'C' }]), ['A'])
  for (const j of Object.keys(JENIS_USULAN)) assert.ok(langkahTindakLanjut(j).length, `${j} punya tindak lanjut`)
})

test('syarat aksi: permohonan, analisis, dan tindak lanjut', () => {
  const t = { jenis: 'pemusnahan', tindakLanjut: {} }
  assert.equal(syaratAksi(t, 'kirim', []).length, 3)
  assert.deepEqual(syaratAksi(t, 'kirim', ['Surat Permohonan', 'Berita Acara Penelitian', 'Foto Barang'].map((jenisDokumen) => ({ jenisDokumen }))), [])
  assert.deepEqual(syaratAksi(t, 'selesai_analisis', []), ['Dokumen "Nota Analisis" belum diunggah'])
  assert.deepEqual(syaratAksi(t, 'ambil_alih', []), ['Dokumen "Nota Analisis" belum diunggah'])
  assert.equal(syaratAksi(t, 'lapor_tl').length, 2)
  assert.deepEqual(syaratAksi({ ...t, tindakLanjut: { ba: { selesai: true }, bukukan: { selesai: true } } }, 'lapor_tl'), [])
  assert.deepEqual(syaratAksi(t, 'disposisi'), [])
})

test('tindak lanjut berurutan dengan status belum/proses/selesai', () => {
  assert.equal(ringkasTindakLanjut('sewa', {}).status, 'belum')
  const tl = { catat: { selesai: true } }
  const r = ringkasTindakLanjut('sewa', tl)
  assert.equal(r.status, 'proses')
  assert.equal(r.aktif.kode, 'perjanjian')
  assert.throws(() => cekLangkahAktif('sewa', tl, 'setoran'), /Selesaikan dulu langkah "Perjanjian Sewa ditandatangani"|Selesaikan dulu/)
  assert.equal(cekLangkahAktif('sewa', tl, 'perjanjian').kode, 'perjanjian')
  const penuh = Object.fromEntries(langkahTindakLanjut('sewa').map((l) => [l.kode, { selesai: true }]))
  assert.equal(ringkasTindakLanjut('sewa', penuh).status, 'selesai')
  assert.throws(() => cekLangkahAktif('sewa', penuh, 'setoran'), PengelolaanError)
})

test('billing, NTPN, jadwal pembayaran, lelang', () => {
  const k = kodeBilling('PGL-023.SIM.01-2027-0001')
  assert.match(k, /^8\d{14}$/)
  assert.equal(k, kodeBilling('PGL-023.SIM.01-2027-0001'))
  assert.notEqual(k, kodeBilling('PGL-023.SIM.01-2027-0002'))
  assert.equal(validasiNTPN(' abcd1234efgh5678 '), 'ABCD1234EFGH5678')
  assert.throws(() => validasiNTPN('123'), /16 karakter/)
  const j = jadwalPembayaran(35_000_000, 12, 'semesteran', '2027-01-31')
  assert.deepEqual(j.map((x) => x.jatuhTempo), ['2027-01-31', '2027-07-31'])
  assert.equal(j.reduce((s, x) => s + x.nilai, 0), 35_000_000)
  assert.equal(jadwalPembayaran(100, 7, 'tahunan', '2027-01-01').length, 1)
  assert.equal(jadwalPembayaran(100, 12, 'bulanan', '2027-01-01').at(-1).nilai, 100 - 8 * 11)
  assert.throws(() => validasiLelang({ nilaiLimit: 100, hargaLaku: 90, nomorRisalah: 'R-1' }), /di bawah nilai limit/)
  validasiLelang({ nilaiLimit: 100, hargaLaku: 100, nomorRisalah: 'R-1' })
  assert.equal(nilaiTagihan({ jenis: 'penjualan', tindakLanjut: { lelang: { hargaLaku: 120 } } }), 120)
  assert.equal(nilaiTagihan({ jenis: 'sewa', data: { nilaiSewa: '35000000' } }), 35_000_000)
})

test('jangka waktu dan pengingat akhir', () => {
  assert.equal(tambahBulan('2027-01-31', 1), '2027-02-28')
  const jw = jangkaWaktu('2027-01-15', 12)
  assert.equal(jw.selesai, '2028-01-15')
  assert.equal(jangkaWaktu('2027-01-15', 0), null)
  assert.equal(statusJangkaWaktu(jw, '2027-06-01').kode, 'berjalan')
  assert.equal(statusJangkaWaktu(jw, '2027-12-01').kode, 'segera')
  assert.equal(statusJangkaWaktu(jw, '2028-02-01').kode, 'berakhir')
})

test('SK dan ralat persetujuan', () => {
  assert.throws(() => validasiSK({ nomor: '', tanggal: '2027-01-01' }), /Nomor SK/)
  assert.throws(() => validasiSK({ nomor: 'S-1', tanggal: '2099-01-01' }, '2027-01-01'), /melewati hari ini/)
  const t = { status: '3.1', keputusan: { nomorSK: 'S-1', tanggal: '2027-01-02' }, tindakLanjut: { catat: { selesai: true } } }
  validasiRalat(t, { nomor: 'S-1A', tanggal: '2027-01-02' }, '2027-01-05')
  assert.throws(() => validasiRalat(t, { nomor: 'S-1', tanggal: '2027-01-02' }, '2027-01-05'), /tidak berubah/)
  assert.throws(() => validasiRalat({ ...t, status: '3.2' }, { nomor: 'S-2', tanggal: '2027-01-02' }, '2027-01-05'), /tahap tindak lanjut/)
  assert.throws(() => validasiRalat({ ...t, tindakLanjut: { setoran: { selesai: true } } }, { nomor: 'S-2', tanggal: '2027-01-02' }, '2027-01-05'), /tidak dapat diralat/)
})
