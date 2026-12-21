import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DAFTAR_CEK, cekKonfigurasi, klasifikasiGalat, ringkasKesiapan } from '../src/lib/kesiapan.js'

const indeks = JSON.parse(readFileSync(new URL('../firestore.indexes.json', import.meta.url), 'utf8'))
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')

test('setiap kueri collection group berfilter punya indeks COLLECTION_GROUP di firestore.indexes.json', () => {
  for (const c of DAFTAR_CEK.filter((x) => x.tipe === 'group' && x.filter)) {
    const o = indeks.fieldOverrides.find((f) => f.collectionGroup === c.koleksi && f.fieldPath === c.filter[0])
    assert.ok(o, `fieldOverride ${c.koleksi}.${c.filter[0]} belum ada`)
    assert.ok(o.indexes.some((i) => i.queryScope === 'COLLECTION_GROUP'), `${c.koleksi}.${c.filter[0]} tanpa COLLECTION_GROUP`)
    assert.ok(o.indexes.some((i) => i.queryScope === 'COLLECTION'), `${c.koleksi}.${c.filter[0]} kehilangan indeks COLLECTION`)
  }
})

test('setiap kueri collection group diizinkan rules lewat match /{path=**}/koleksi', () => {
  for (const k of new Set(DAFTAR_CEK.filter((x) => x.tipe === 'group').map((x) => x.koleksi))) {
    assert.match(rules, new RegExp(`match /\\{path=\\*\\*\\}/${k}/\\{`), `rules collection group ${k} belum ada`)
  }
})

test('kueri collection group di kode sumber tercakup daftar cek', () => {
  const sumber = ['src/lib/tugas.js', 'src/pages/Telaah.jsx', 'src/pages/Inventarisasi.jsx'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n')
  const dipakai = [...sumber.matchAll(/collectionGroup\(db, '(\w+)'\), where\('([\w.]+)'/g)].map((m) => `${m[1]}.${m[2]}`)
  const dicek = new Set(DAFTAR_CEK.filter((x) => x.filter).map((x) => `${x.koleksi}.${x.filter[0]}`))
  assert.ok(dipakai.length >= 3)
  for (const d of dipakai) assert.ok(dicek.has(d), `kueri ${d} belum ada di DAFTAR_CEK`)
})

test('klasifikasi galat Firestore', () => {
  assert.equal(klasifikasiGalat({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }).jenis, 'rules')
  const i = klasifikasiGalat({ code: 'failed-precondition', message: 'The query requires a COLLECTION_GROUP_ASC index for collection tiket and field posisi. You can create it here: https://console.firebase.google.com/v1/r/project/demo/firestore/databases/siman/indexes?create_exemption=abc123' })
  assert.equal(i.jenis, 'indeks')
  assert.equal(i.tautan, 'https://console.firebase.google.com/v1/r/project/demo/firestore/databases/siman/indexes?create_exemption=abc123')
  assert.equal(klasifikasiGalat({ code: 'unavailable' }).jenis, 'jaringan')
  assert.equal(klasifikasiGalat({ code: 'firestore/not-found' }).jenis, 'database')
  assert.equal(klasifikasiGalat(new Error('aneh')).jenis, 'lain')
})

test('konfigurasi dan ringkasan kesiapan', () => {
  const k = cekKonfigurasi({ projectId: 'p', database: 'siman', emulator: false, role: 'pengelola' })
  assert.ok(k.every((x) => x.ok))
  const d = cekKonfigurasi({ projectId: 'p', database: '(default)', emulator: true, role: 'kpb' })
  assert.deepEqual(d.map((x) => [x.ok, !!x.peringatan]), [[true, false], [false, true], [false, true], [false, false]])

  const t = 'https://console.firebase.google.com/x'
  const r = ringkasKesiapan([...k,
    { id: 'a', ok: false, galat: { jenis: 'indeks', tautan: t } }, { id: 'b', ok: false, galat: { jenis: 'indeks', tautan: t } },
    { id: 'c', ok: false, galat: { jenis: 'rules' } }, { id: 'd', ok: false, lewati: true }, { id: 'e', ok: true }])
  assert.equal(r.gagal, 3); assert.equal(r.indeksKurang, 2); assert.deepEqual(r.tautanIndeks, [t]); assert.ok(r.rulesLama); assert.ok(!r.siap)
  assert.ok(ringkasKesiapan(k).siap)
})
