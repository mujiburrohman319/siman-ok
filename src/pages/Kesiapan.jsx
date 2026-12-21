// Cek kesiapan proyek Firebase sungguhan: konfigurasi, rules terbaru, dan indeks collection group.
// Logika & daftar cek: src/lib/kesiapan.js. Panduan uji coba kelas kecil: docs/UJI-COBA.md.
import { useState } from 'react'
import { collection, collectionGroup, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore'
import { CheckCircle2, CircleAlert, ExternalLink, Play, TriangleAlert } from 'lucide-react'
import { db } from '../lib/firebase.js'
import { useAuth } from '../lib/auth.jsx'
import { useCollection } from '../lib/hooks.js'
import { DAFTAR_CEK, KELOMPOK_CEK, cekKonfigurasi, klasifikasiGalat, ringkasKesiapan } from '../lib/kesiapan.js'
import { useGalatKueri } from '../lib/galatKueri.js'
import { Alert, Badge, Button, Card, PageHeader, Table, Td } from '../components/ui.jsx'

const env = import.meta.env
const BATAS_MS = 15000

function bangun(c, ctx) {
  const ref = c.tipe === 'group' ? collectionGroup(db, c.koleksi) : collection(db, ...c.path(ctx))
  return query(ref, ...(c.filter ? [where(...c.filter)] : []), limit(1))
}

async function jalankan(c, ctx) {
  if (c.butuhKelas && !ctx.kelasId) return { ...c, lewati: true, ok: false, info: 'Belum ada kelas — buat kelas dulu, lalu ulangi' }
  const kerja = c.tipe === 'doc' ? getDoc(doc(db, ...c.path(ctx))) : getDocs(bangun(c, ctx))
  const habis = new Promise((_, tolak) => setTimeout(() => tolak(Object.assign(new Error('Waktu habis menunggu Firestore'), { code: 'deadline-exceeded' })), BATAS_MS))
  try { await Promise.race([kerja, habis]); return { ...c, ok: true } } catch (e) { return { ...c, ok: false, galat: klasifikasiGalat(e), mentah: e?.message } }
}

export default function Kesiapan() {
  const { profil } = useAuth()
  const kelas = useCollection(['kelas']).data
  const galatHidup = useGalatKueri()
  const [hasil, setHasil] = useState(null)
  const [jalan, setJalan] = useState(false)
  const konfig = cekKonfigurasi({ projectId: env.VITE_FIREBASE_PROJECT_ID, database: env.VITE_FIRESTORE_DB || '(default)', emulator: String(env.VITE_USE_EMULATOR) === 'true', role: profil?.role })

  const mulai = async () => {
    setJalan(true)
    // Daftar kelas bisa belum termuat saat tombol ditekan: ambil langsung agar cek R5c tidak terlewati.
    const kelasId = kelas[0]?.id || (await getDocs(query(collection(db, 'kelas'), limit(1))).catch(() => null))?.docs[0]?.id
    const ctx = { kelasId }
    const r = await Promise.all(DAFTAR_CEK.map((c) => jalankan(c, ctx)))
    setHasil([...konfig, ...r]); setJalan(false)
  }
  const rk = hasil && ringkasKesiapan(hasil)

  return (
    <>
      <PageHeader title="Cek kesiapan Firebase" desc="Memastikan proyek Firebase sungguhan siap dipakai kelas: rules terbaru sudah dipublikasikan dan indeks kueri lintas satker tersedia. Emulator tidak menegakkan indeks, jadi cek ini wajib dijalankan di proyek asli setelah setiap deploy." />
      <div className="space-y-5">
        <Card title="Jalankan pemeriksaan" desc="Hanya membaca (limit 1); tidak ada data yang diubah."
          actions={<Button onClick={mulai} disabled={jalan}><Play size={14} /> {jalan ? 'Memeriksa…' : hasil ? 'Periksa ulang' : 'Mulai periksa'}</Button>}>
          {!rk ? <p className="text-sm text-slate-500">Tekan <b>Mulai periksa</b>. Proyek: <span className="font-mono">{env.VITE_FIREBASE_PROJECT_ID || '—'}</span> · database <span className="font-mono">{env.VITE_FIRESTORE_DB || '(default)'}</span></p> : (
            <div className="space-y-3">
              {rk.siap ? <Alert tone="teal">Siap dipakai: {rk.lulus}/{rk.jumlah} cek lulus{rk.peringatan ? `, ${rk.peringatan} peringatan` : ''}. Lanjutkan ke uji coba kelas kecil (docs/UJI-COBA.md).</Alert>
                : <Alert tone="rose">{rk.gagal} cek gagal. Perbaiki sesuai langkah di bawah, lalu periksa ulang.</Alert>}
              {rk.rulesLama && (
                <Alert tone="amber">
                  <b>Rules belum terbaru.</b> Buka Firebase Console → Firestore Database → pilih database <b>siman</b> → tab <b>Rules</b> → ganti seluruh isi dengan berkas <span className="font-mono">firestore.rules</span> dari repositori → <b>Publish</b>. Tunggu ±1 menit, lalu periksa ulang.
                </Alert>
              )}
              {rk.indeksKurang > 0 && (
                <Alert tone="amber">
                  <b>{rk.indeksKurang} indeks belum tersedia.</b> Pilih salah satu: (1) dari terminal <span className="font-mono">firebase deploy --only firestore:indexes</span>, atau (2) klik setiap tautan berikut lalu tekan <b>Save/Create</b> di Console. Pembuatan indeks butuh beberapa menit.
                  {rk.tautanIndeks.length > 0 && <ul className="mt-2 space-y-1">{rk.tautanIndeks.map((t, i) => <li key={t}><a href={t} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline">Buat indeks {i + 1} <ExternalLink size={12} /></a></li>)}</ul>}
                </Alert>
              )}
              {rk.jaringan && <Alert tone="amber">Firestore tidak terjangkau atau database salah. Pastikan database <b>siman</b> sudah dibuat dan <span className="font-mono">VITE_FIRESTORE_DB=siman</span> terpasang saat build.</Alert>}
            </div>
          )}
        </Card>

        {hasil && Object.entries(KELOMPOK_CEK).map(([k, judul]) => (
          <Card key={k} title={judul}>
            <Table head={['', 'Pemeriksaan', 'Fitur', 'Hasil']}>
              {hasil.filter((h) => h.kelompok === k).map((h) => (
                <tr key={h.id}>
                  <Td>{h.ok ? <CheckCircle2 size={16} className="text-brand-600" /> : h.peringatan || h.lewati ? <TriangleAlert size={16} className="text-amber-500" /> : <CircleAlert size={16} className="text-rose-600" />}</Td>
                  <Td>{h.label}</Td>
                  <Td className="text-xs text-slate-500">{h.fitur || '—'}</Td>
                  <Td className="text-sm">
                    {h.info || (h.ok ? 'OK' : h.galat?.pesan)}
                    {h.galat?.tautan && <a href={h.galat.tautan} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-brand-700 underline">Buat indeks <ExternalLink size={11} /></a>}
                    {h.mentah && <span className="line-clamp-2 block max-w-md break-all text-[11px] text-slate-400" title={h.mentah}>{h.mentah}</span>}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        ))}

        <Card title="Galat kueri selama sesi ini" desc="Kueri realtime (Telaah, Tugas Saya, antrean verifikator, inventarisasi payung) yang gagal sejak halaman dimuat.">
          <Table head={['Kueri', 'Jenis', 'Keterangan']} empty={galatHidup.length ? null : 'Tidak ada galat.'}>
            {galatHidup.map((g) => (
              <tr key={g.label}><Td>{g.label}</Td><Td><Badge tone={g.jenis === 'indeks' ? 'amber' : 'rose'}>{g.jenis}</Badge></Td>
                <Td className="text-sm">{g.pesan}{g.tautan && <a href={g.tautan} target="_blank" rel="noreferrer" className="ml-2 text-xs font-medium text-brand-700 underline">Buat indeks</a>}</Td></tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  )
}
