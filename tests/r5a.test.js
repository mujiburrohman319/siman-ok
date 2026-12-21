import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AKSI_IDLE, IdleError, kandidatIdle, lewatBatasJawab, nomorIdle, terapkanAksiIdle, transisiIdleRules } from '../src/lib/idle.js'
import { hargaPertanggungan, hitungBarisAsuransi, jenisObjek, profilRisiko, ringkasAsuransi, sinkronRKBMN } from '../src/lib/asuransi.js'
import { scorecard, skorFinansial, syaratLaporan, syaratSelesai } from '../src/lib/evaluasi.js'

test('BMN idle: alur klarifikasi → jawab → tetapkan → serahkan, dengan validasi pihak', () => {
  let d = { status: 'identifikasi' }
  assert.throws(() => terapkanAksiIdle(d, 'klarifikasi', 'satker', {}), IdleError)
  assert.throws(() => terapkanAksiIdle(d, 'klarifikasi', 'pengelola', { nomor: 'S-1', tanggal: '2026-03-10', batasJawab: '2026-03-01' }), /Batas jawaban/)
  d = { ...d, ...terapkanAksiIdle(d, 'klarifikasi', 'pengelola', { nomor: 'S-1', tanggal: '2026-03-01', batasJawab: '2026-03-15' }) }
  assert.equal(d.status, 'klarifikasi')
  assert.equal(lewatBatasJawab(d, '2026-03-16'), true)
  assert.throws(() => terapkanAksiIdle(d, 'jawab', 'satker', { pilihan: 'digunakan', alasan: 'x' }), /Rencana/)
  d = { ...d, ...terapkanAksiIdle(d, 'jawab', 'satker', { pilihan: 'tidak_digunakan', alasan: 'Gedung kosong' }) }
  assert.throws(() => terapkanAksiIdle(d, 'batalkan', 'pengelola', { catatan: 'x' }), /masih digunakan/)
  d = { ...d, ...terapkanAksiIdle(d, 'tetapkan', 'pengelola', { nomor: 'KEP-9', tanggal: '2026-03-20' }) }
  assert.throws(() => terapkanAksiIdle(d, 'serahkan', 'pengelola', { nomor: 'B', tanggal: '2026-04-01' }), IdleError)
  d = { ...d, ...terapkanAksiIdle(d, 'serahkan', 'satker', { nomor: 'BAST-1', tanggal: '2026-04-01' }) }
  assert.equal(d.status, 'diserahkan')
  assert.equal(nomorIdle('023.SIM.01', 2026, 4), 'IDL-023.SIM.01-2026-004')
  assert.deepEqual(kandidatIdle([{ id: 'a', status: 'aktif', statusPenggunaan: 'idle' }, { id: 'b', status: 'aktif', statusPenggunaan: 'idle' }], [{ asetId: 'a', status: 'klarifikasi' }]).map((a) => a.id), ['b'])
})

test('BMN idle: transisi sama dengan firestore.rules', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  const m = rules.match(/function TRANSISI_IDLE\(\) \{\s*return \[([^\]]*)\]/)
  assert.ok(m, 'TRANSISI_IDLE() ada di rules')
  assert.deepEqual(m[1].split(',').map((x) => x.trim().replace(/'/g, '')).filter(Boolean), transisiIdleRules())
  assert.equal(AKSI_IDLE.length, 5)
})

test('asuransi: objek, profil risiko, harga pertanggungan, premi, sinkron RKBMN', () => {
  const gedung = { id: 'g', kodeBarang: '4.01.01.01.001', nilai: 2_000_000_000, tglPerolehan: '2025-01-01', status: 'aktif', kondisi: 'B', masaManfaat: 50, intrakomptabel: true }
  const meja = { id: 'm', kodeBarang: '3.05.01.05.010', nilai: 2_000_000, status: 'aktif', kondisi: 'B' }
  assert.equal(jenisObjek(gedung), 'gedung')
  assert.equal(jenisObjek(meja), null)
  assert.equal(jenisObjek({ ...gedung, kondisi: 'RB' }), null)
  assert.deepEqual(profilRisiko({ banjir: 2, gempa: 1 }), { skor: 3, kategori: 'sedang' })
  assert.equal(profilRisiko({ banjir: 2, gempa: 2, kebakaran: 1 }).kategori, 'tinggi')
  assert.equal(hargaPertanggungan(gedung, new Date('2025-12-31'), 1_500_000_000), 1_500_000_000)
  assert.ok(hargaPertanggungan(gedung, new Date('2026-12-31')) < 2_000_000_000)
  const b = hitungBarisAsuransi({ asetId: 'g', faktor: { banjir: 2, gempa: 1 }, taksiran: 1_000_000_000 }, gedung)
  assert.equal(b.premi, 1_000_000)
  assert.deepEqual(ringkasAsuransi([b]), { jumlah: 1, hp: 1_000_000_000, premi: 1_000_000, tidakLayak: 0 })
  assert.deepEqual(sinkronRKBMN([b], null), { adaRKBMN: false, belum: ['g'], sinkron: false })
  assert.equal(sinkronRKBMN([b], { baris: [{ asetId: 'g' }] }).sinkron, true)
})

test('evaluasi kinerja: scorecard, kategori, syarat laporan & selesai', () => {
  assert.equal(skorFinansial('komersial', { pendapatan: 150, biaya: 100 }).skor, 100)
  assert.equal(skorFinansial('komersial', { pendapatan: 50, biaya: 100 }).skor, 0)
  assert.equal(skorFinansial('nonkomersial', { biaya: 1500, penerima: 10, standarBiaya: 100 }).skor, 50)
  const ev = { sifat: 'nonkomersial', teknis: { kondisi: 5, kesesuaian: 4, keamanan: 3 }, utilisasi: { terpakai: 4, kapasitas: 8 }, finansial: { biaya: 1000, penerima: 10, standarBiaya: 100 } }
  const s = scorecard(ev)
  assert.equal(s.teknis, 75)
  assert.equal(s.utilisasi, 50)
  assert.equal(s.finansial, 100)
  assert.equal(s.total, 75) // (40×75 + 30×50 + 30×100)/100
  assert.equal(s.kategori, 'cukup')
  assert.equal(scorecard({ teknis: { kondisi: 1, kesesuaian: 1, keamanan: 1 } }).kategori, 'tidak')
  assert.equal(syaratLaporan(ev).length, 3)
  assert.deepEqual(syaratLaporan({ ...ev, tim: { nomorST: 'ST-1', anggota: ['A'] }, simpulan: 'ok' }), [])
  assert.match(syaratSelesai({ monitoring: [{ triwulan: 'I' }, { triwulan: 'III' }] })[0], /II, IV/)
})
