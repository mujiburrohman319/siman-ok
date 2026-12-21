import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isiKartu, isiQR } from '../src/lib/cetakKIB.js'
import { temuanWasdal } from '../src/lib/wasdal.js'

const mobil = { id: 'm1', kodeBarang: '3.02.01.01.003', nup: 2, namaBarang: 'Mini Bus', merk: 'Hiace', nilai: 400_000_000, tglPerolehan: '2024-01-10', kondisi: 'B', status: 'aktif', intrakomptabel: true, masaManfaat: 7,
  kib: { nopol: 'KB 1 S', bpkb: 'X1', stnk: 'S-9', stnkBerlaku: '2026-05-01' } }

test('isi QR label ringkas dan bertanda simulasi', () => {
  assert.equal(isiQR(mobil, { kode: '023.SIM.01' }), 'SIMANTAP-SIMULASI|023.SIM.01|3.02.01.01.003|NUP 2|Mini Bus')
})

test('kartu KIB AAB memuat STNK dan tanggal berlaku', () => {
  const k = isiKartu(mobil, new Date('2026-06-30'))
  assert.equal(k.judul, 'KIB Alat Angkutan Bermotor')
  assert.deepEqual(k.kib.find(([l]) => l === 'Nomor STNK'), ['Nomor STNK', 'S-9'])
  assert.match(k.kib.find(([l]) => l === 'STNK berlaku s.d.')[1], /2026/)
  assert.ok(k.umum.some(([l, v]) => l === 'NUP' && v === '2'))
})

test('wasdal: STNK habis berlaku menjadi temuan dokumen kendaraan', () => {
  const kode = (t) => t.find((x) => x.kode === 'AAB_DOKUMEN')?.asetIds || []
  assert.deepEqual(kode(temuanWasdal({ aset: [mobil], tanggal: new Date('2026-04-01') })), [])
  assert.deepEqual(kode(temuanWasdal({ aset: [mobil], tanggal: new Date('2026-06-01') })), ['m1'])
})
