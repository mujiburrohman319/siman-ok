import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AKSI_TIKET, STATUS_AKHIR, STATUS_TIKET, aksiTersedia, lamaTiket, nomorTiket, peranDi, terapkanAksi, transisiRules } from '../src/lib/tiket.js'

const satker = { id: 's1', anggota: ['op', 'kpb'], kpbUids: ['kpb'] }
const aktor = (uid, peran) => ({ uid, nama: uid, peran })

test('daftar transisi di firestore.rules sama dengan src/lib/tiket.js', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  const blok = rules.slice(rules.indexOf('function TRANSISI_TIKET()'), rules.indexOf('function STATUS_AKHIR_TIKET()'))
  assert.deepEqual([...blok.matchAll(/'([0-9.]+>[0-9.]+:[a-z]+)'/g)].map((m) => m[1]).sort(), transisiRules())
  const akhir = rules.slice(rules.indexOf('function STATUS_AKHIR_TIKET()'), rules.indexOf('function STATUS_AKHIR_TIKET()') + 200)
  assert.deepEqual([...akhir.matchAll(/'([0-9.]+)'/g)].map((m) => m[1]).sort(), [...STATUS_AKHIR].sort())
})

test('setiap aksi berasal dan menuju status yang terdefinisi; posisi sesuai peran pemegang', () => {
  for (const a of AKSI_TIKET) {
    assert.ok(STATUS_TIKET[a.dari] && STATUS_TIKET[a.ke], a.kode)
    if (!a.luarPosisi) assert.equal(STATUS_TIKET[a.dari].posisi, a.peran, `${a.kode}: hanya pemegang tiket yang bertindak`)
  }
})

test('peran: KPB ditunjuk, atau semua anggota bila belum ada yang ditunjuk; analis per satker tugas; koordinator = staf', () => {
  assert.deepEqual(peranDi('op', satker), ['operator'])
  assert.deepEqual(peranDi('kpb', satker), ['operator', 'kpb'])
  assert.deepEqual(peranDi('op', { ...satker, kpbUids: [] }), ['operator', 'kpb'])
  assert.deepEqual(peranDi('an', satker, { penugasan: { peran: ['analis_kpknl'], satkerTugas: ['s1'] } }), ['analis'])
  assert.deepEqual(peranDi('an', satker, { penugasan: { peran: ['analis_kpknl'], satkerTugas: ['s2'] } }), [])
  assert.deepEqual(peranDi('dosen', satker, { isStaff: true }), ['koordinator'])
})

test('alur lengkap: operator → KPB → koordinator → analis → koordinator (SK) → tindak lanjut satker → KPB → selesai', () => {
  let t = { status: '1.1' }
  const langkah = [
    ['kirim', aktor('op', ['operator'])],
    ['ajukan', aktor('kpb', ['operator', 'kpb'])],
    ['disposisi', aktor('dosen', ['koordinator']), { analisUid: 'an', analisNama: 'Analis' }],
    ['selesai_analisis', aktor('an', ['analis'])],
    ['setujui', aktor('dosen', ['koordinator'])],
    ['ralat', aktor('dosen', ['koordinator'])],
    ['lapor_tl', aktor('op', ['operator'])],
    ['kembalikan_tl', aktor('kpb', ['operator', 'kpb'])],
    ['lapor_tl', aktor('op', ['operator'])],
    ['selesai', aktor('kpb', ['operator', 'kpb'])],
  ]
  const log = []
  for (const [k, a, o = {}] of langkah) {
    const h = terapkanAksi(t, k, a, { catatan: `catatan ${k}`, ...o })
    t = { ...t, ...h.patch }
    log.push(h.log)
  }
  assert.equal(t.status, '9.1')
  assert.equal(t.posisi, null)
  assert.equal(t.analisUid, 'an')
  assert.deepEqual(log.map((l) => `${l.dari}>${l.ke}`), ['1.1>1.2', '1.2>2.1', '2.1>2.2', '2.2>2.3', '2.3>3.1', '3.1>3.1', '3.1>3.2', '3.2>3.1', '3.1>3.2', '3.2>9.1'])
})

test('validasi: catatan wajib, peran salah, status salah, analis lain, tiket selesai, disposisi tanpa analis', () => {
  assert.throws(() => terapkanAksi({ status: '1.1' }, 'kirim', aktor('op', ['operator']), { catatan: '  ' }), /Catatan wajib/)
  assert.throws(() => terapkanAksi({ status: '1.2' }, 'ajukan', aktor('op', ['operator']), { catatan: 'x' }), /hanya untuk KPB Satker/)
  assert.throws(() => terapkanAksi({ status: '1.1' }, 'setujui', aktor('d', ['koordinator']), { catatan: 'x' }), /tidak berlaku/)
  assert.throws(() => terapkanAksi({ status: '2.2', analisUid: 'an' }, 'selesai_analisis', aktor('an2', ['analis']), { catatan: 'x' }), /analis lain/)
  assert.throws(() => terapkanAksi({ status: '9.1' }, 'setujui', aktor('d', ['koordinator']), { catatan: 'x' }), /sudah selesai/)
  assert.throws(() => terapkanAksi({ status: '2.1' }, 'disposisi', aktor('d', ['koordinator']), { catatan: 'x' }), /Pilih analis/)
})

test('aksi tersedia hanya untuk pemegang tiket', () => {
  assert.deepEqual(aksiTersedia({ status: '1.1' }, ['operator', 'kpb']).map((a) => a.kode), ['kirim', 'batal'])
  assert.deepEqual(aksiTersedia({ status: '1.1' }, ['koordinator']), [])
  assert.deepEqual(aksiTersedia({ status: '2.2', analisUid: 'an' }, ['analis'], 'lain'), [])
  assert.equal(aksiTersedia({ status: '2.2', analisUid: 'an' }, ['analis'], 'an').length, 2)
})

test('nomor dan lama tiket', () => {
  assert.equal(nomorTiket('pengelolaan', '023.SIM.01', 2027, 7), 'PGL-023.SIM.01-2027-0007')
  assert.throws(() => nomorTiket('x', 'a', 1, 1))
  const t0 = Date.parse('2027-02-01T08:00:00Z')
  assert.equal(lamaTiket(t0, t0 + 45 * 60000), '45 menit')
  assert.equal(lamaTiket(t0, t0 + (3 * 60 + 5) * 60000), '3 jam 5 menit')
  assert.equal(lamaTiket(t0, t0 + (2 * 1440 + 5 * 60) * 60000), '2 hari 5 jam')
})

test('tenggat per status: aman → dekat → lewat; dapat diubah lewat referensi; tiket final tanpa tenggat', async () => {
  const { tenggatTiket, TENGGAT_DEFAULT } = await import('../src/lib/tiket.js')
  const J = 36e5, t0 = Date.UTC(2026, 0, 1)
  const t = { status: '2.2', statusSejak: { toMillis: () => t0 } }
  assert.equal(TENGGAT_DEFAULT['2.2'], 48)
  assert.equal(tenggatTiket(t, null, t0 + 10 * J).tingkat, 'aman')
  assert.equal(tenggatTiket(t, null, t0 + 40 * J).tingkat, 'dekat')
  const g = tenggatTiket(t, null, t0 + 50 * J)
  assert.equal(g.tingkat, 'lewat'); assert.equal(g.batasMs, t0 + 48 * J); assert.match(g.label, /^lewat/)
  assert.equal(tenggatTiket(t, { tenggatStatus: { '2.2': 72 } }, t0 + 50 * J).tingkat, 'aman')
  assert.equal(tenggatTiket({ status: '9.1', statusSejak: t0 }, null, t0), null)
  assert.equal(tenggatTiket({ status: '2.2' }, null, t0), null)
})

test('koordinator menarik tiket dari analis (melepas analis) atau mengambil alih analisis', async () => {
  const { terapkanAksi } = await import('../src/lib/tiket.js')
  const t = { status: '2.2', analisUid: 'an', analisNama: 'Analis' }
  const ko = { uid: 'dosen', nama: 'Dosen', peran: ['koordinator'] }
  assert.deepEqual(aksiTersedia(t, ['koordinator'], 'dosen').map((a) => a.kode).sort(), ['ambil_alih', 'tarik_disposisi'])
  const tarik = terapkanAksi(t, 'tarik_disposisi', ko, { catatan: 'Analis melewati tenggat' })
  assert.equal(tarik.patch.status, '2.1'); assert.equal(tarik.patch.analisUid, ''); assert.equal(tarik.patch.posisi, 'koordinator')
  const ambil = terapkanAksi(t, 'ambil_alih', ko, { catatan: 'Dianalisis koordinator' })
  assert.equal(ambil.patch.status, '2.3'); assert.equal(ambil.patch.analisUid, undefined)
  assert.throws(() => terapkanAksi(t, 'tarik_disposisi', { uid: 'an', nama: 'A', peran: ['analis'] }, { catatan: 'x' }))
})
