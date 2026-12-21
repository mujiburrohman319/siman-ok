import { catatGalatKueri } from '../lib/galatKueri.js'
import { useEffect, useMemo, useState } from 'react'
import { collectionGroup, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { Plus, Trash2, Users } from 'lucide-react'
import { db } from '../lib/firebase.js'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useCollection } from '../lib/hooks.js'
import { buatInventarisasi, catatTransaksi, simpanInventarisasi, simpanPayung, turunkanPayung, tutupPayung } from '../lib/db.js'
import { JENIS_PAYUNG, PERAN_TIM, STATUS_PAYUNG, rekapPayung, syaratTurunkan, syaratTutup } from '../lib/inventarisasiPayung.js'
import { golonganDari } from '../data/kodeBarang.js'
import { KONDISI, tanggalID } from '../lib/bmn.js'
import PerluSatker from '../components/PerluSatker.jsx'
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table, Tabs, Td, Textarea, TombolEkspor } from '../components/ui.jsx'
import { useKonfirmasi, useToast } from '../components/umpan.jsx'
import { labelAset } from './Aset.jsx'

const JENIS = {
  sensus: 'Sensus barang (BMN selain persediaan & KDP, min. 1× dalam 5 tahun)',
  opname_kdp: 'Opname fisik KDP (min. 1× setahun)',
}

export default function Inventarisasi() {
  const { isStaff } = useAuth()
  const [tab, setTab] = useState('satker')
  return (
    <>
      <PageHeader title="Inventarisasi BMN" desc="Pendataan, pencatatan, dan pelaporan hasil pendataan BMN. Hasil yang berbeda dengan catatan dibukukan sebagai transaksi koreksi. Inventarisasi tingkat Pengguna Barang diturunkan ke satker dan dilaporkan per tingkat." />
      {isStaff && <Tabs items={[['satker', 'Lembar kerja satker'], ['payung', 'Inventarisasi tingkat Pengguna Barang']]} value={tab} onChange={setTab} />}
      {tab === 'payung' && isStaff ? <Payung /> : <PerluSatker><Isi /></PerluSatker>}
    </>
  )
}

function Isi() {
  const { satkerId } = useSatker()
  const { data } = useCollection(['satker', satkerId, 'inventarisasi'], [orderBy('createdAt', 'desc')])
  const [aktif, setAktif] = useState(null)
  const [baru, setBaru] = useState({ jenis: 'sensus', tanggal: new Date().toISOString().slice(0, 10) })
  const sesi = data.find((d) => d.id === aktif)

  async function mulai() {
    const r = await buatInventarisasi(satkerId, { ...baru, hasil: {} })
    setAktif(r.id)
  }

  return (
    <div className="space-y-5">
      <Card title="Mulai inventarisasi">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Jenis" className="w-full sm:w-auto"><Select value={baru.jenis} onChange={(e) => setBaru({ ...baru, jenis: e.target.value })} options={Object.entries(JENIS).map(([value, label]) => ({ value, label }))} className="w-full sm:w-96" /></Field>
          <Field label="Tanggal"><Input type="date" value={baru.tanggal} onChange={(e) => setBaru({ ...baru, tanggal: e.target.value })} /></Field>
          <Button onClick={mulai}>Mulai</Button>
        </div>
      </Card>

      <Card title="Sesi inventarisasi">
        <Table head={['Tanggal', 'Jenis', 'Status', '']} empty={data.length ? null : 'Belum ada sesi.'}>
          {data.map((d) => (
            <tr key={d.id}>
              <Td>{tanggalID(d.tanggal)}{d.batas && <span className="block text-xs text-slate-500">batas {tanggalID(d.batas)}</span>}</Td>
              <Td>{JENIS[d.jenis]}{d.payungId && <span className="mt-0.5 block"><Badge tone="violet">Payung {d.payungNomor} · ST {d.nomorST}</Badge></span>}</Td>
              <Td><Badge tone={d.status === 'selesai' ? 'teal' : 'amber'}>{d.status}</Badge></Td>
              <Td><Button variant="ghost" onClick={() => setAktif(d.id)}>Buka</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>

      {sesi && <Lembar key={sesi.id} sesi={sesi} />}
    </div>
  )
}

function Lembar({ sesi }) {
  const { user, ref } = useAuth()
  const { satkerId, aset } = useSatker()
  const [hasil, setHasil] = useState(sesi.hasil || {})
  const [nomorBA, setNomorBA] = useState(sesi.nomorBA || '')
  const [pesan, setPesan] = useState(null)
  const [proses, setProses] = useState(false)
  const selesai = sesi.status === 'selesai'
  const toast = useToast()
  const konfirmasi = useKonfirmasi()

  const objek = aset
    .filter((a) => a.status === 'aktif')
    .filter((a) => (sesi.jenis === 'opname_kdp' ? golonganDari(a.kodeBarang) === '7' : golonganDari(a.kodeBarang) !== '7'))
    .sort((a, b) => (a.lokasiRuang || '').localeCompare(b.lokasiRuang || '') || a.kodeBarang.localeCompare(b.kodeBarang))

  const h = (a) => hasil[a.id] || { ditemukan: true, kondisi: a.kondisi }
  const set = (a, patch) => setHasil({ ...hasil, [a.id]: { ...h(a), ...patch } })

  const berubah = objek.filter((a) => h(a).ditemukan && h(a).kondisi !== a.kondisi)
  const hilang = objek.filter((a) => !h(a).ditemukan)

  async function simpanDraf() {
    await simpanInventarisasi(satkerId, sesi.id, { hasil, nomorBA })
    toast.sukses('Lembar kerja tersimpan.')
  }

  async function finalisasi() {
    if (!nomorBA) return setPesan({ tone: 'rose', teks: 'Isi nomor Berita Acara Inventarisasi terlebih dahulu.' })
    if (!(await konfirmasi({
      judul: 'Selesaikan inventarisasi?',
      pesan: <>Akan dibukukan <b>{berubah.length} koreksi kondisi</b> dan <b>{hilang.length} reklasifikasi barang hilang</b> dengan dasar BA {nomorBA}. Transaksi tidak dapat dibatalkan dan lembar kerja dikunci.</>,
      ya: 'Selesaikan & bukukan',
    }))) return
    setProses(true)
    setPesan(null)
    const dokumen = { jenis: 'Berita Acara Inventarisasi', nomor: nomorBA, tanggal: sesi.tanggal }
    try {
      for (const a of berubah) {
        await catatTransaksi({ satkerId, asetId: a.id, uid: user.uid, ref, sumber: { inventarisasiId: sesi.id }, input: { jenis: 'koreksi_kondisi', tanggal: sesi.tanggal, kondisiBaru: h(a).kondisi, dokumen, keterangan: 'Hasil inventarisasi' } })
      }
      for (const a of hilang) {
        await catatTransaksi({ satkerId, asetId: a.id, uid: user.uid, ref, sumber: { inventarisasiId: sesi.id }, input: { jenis: 'reklasifikasi_hilang', tanggal: sesi.tanggal, dokumen, keterangan: 'Tidak ditemukan saat inventarisasi' } })
      }
      await simpanInventarisasi(satkerId, sesi.id, {
        hasil, nomorBA, status: 'selesai', selesaiPada: new Date().toISOString(),
        ringkasan: { diperiksa: objek.length, ditemukan: objek.length - hilang.length, kondisiBerubah: berubah.length, tidakDitemukan: hilang.length },
      })
      toast.sukses('Inventarisasi selesai dan hasilnya telah dibukukan.')
    } catch (e) {
      setPesan({ tone: 'rose', teks: e.message })
    } finally {
      setProses(false)
    }
  }

  return (
    <Card title={`Lembar kerja — ${JENIS[sesi.jenis]} · ${tanggalID(sesi.tanggal)}`}
      desc={sesi.payungId ? `Bagian dari inventarisasi ${sesi.payungNomor}; batas penyelesaian ${tanggalID(sesi.batas)}. Tim: ${(sesi.tim || []).map((t) => `${t.nama} (${PERAN_TIM[t.peran] || t.peran})`).join(', ')}` : undefined}
      actions={<TombolEkspor nama={`Laporan inventarisasi ${tanggalID(sesi.tanggal)}`} tandaTangan={['Ketua Tim Inventarisasi', 'Kuasa Pengguna Barang']} laporan={() => ({
        judul: 'Laporan Hasil Inventarisasi BMN — tingkat satker', sheet: 'Inventarisasi',
        subjudul: [`${JENIS[sesi.jenis]} · ${tanggalID(sesi.tanggal)}${sesi.payungNomor ? ` · ${sesi.payungNomor}` : ''}`, `BA ${nomorBA || '-'} · diperiksa ${objek.length}, tidak ditemukan ${hilang.length}, kondisi berubah ${berubah.length}`],
        kolom: [{ label: 'Lokasi' }, { label: 'Aset' }, { label: 'Kondisi tercatat' }, { label: 'Ditemukan' }, { label: 'Kondisi fisik' }],
        baris: objek.map((a) => [a.lokasiRuang || '-', labelAset(a), KONDISI[a.kondisi], h(a).ditemukan ? 'Ya' : 'Tidak', h(a).ditemukan ? KONDISI[h(a).kondisi] : '-']),
      })} />}>
      {selesai && sesi.ringkasan && (
        <Alert tone="teal">Selesai. Diperiksa {sesi.ringkasan.diperiksa} NUP, ditemukan {sesi.ringkasan.ditemukan}, kondisi berubah {sesi.ringkasan.kondisiBerubah}, tidak ditemukan {sesi.ringkasan.tidakDitemukan}. BA: {sesi.nomorBA}</Alert>
      )}
      <div className="mt-3">
        <Table head={['Lokasi', 'Aset', 'Kondisi tercatat', 'Ditemukan?', 'Kondisi fisik']} empty={objek.length ? null : 'Tidak ada objek inventarisasi.'}>
          {objek.map((a) => (
            <tr key={a.id} className={!h(a).ditemukan ? 'bg-rose-50' : h(a).kondisi !== a.kondisi ? 'bg-amber-50' : ''}>
              <Td>{a.lokasiRuang || '—'}</Td>
              <Td>{labelAset(a)}</Td>
              <Td>{KONDISI[a.kondisi]}</Td>
              <Td><input type="checkbox" disabled={selesai} checked={h(a).ditemukan} onChange={(e) => set(a, { ditemukan: e.target.checked })} aria-label="Ditemukan" /></Td>
              <Td><Select disabled={selesai || !h(a).ditemukan} value={h(a).kondisi} onChange={(e) => set(a, { kondisi: e.target.value })} options={Object.entries(KONDISI).map(([value, label]) => ({ value, label }))} className="w-36" /></Td>
            </tr>
          ))}
        </Table>
      </div>
      {!selesai && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Field label="Nomor Berita Acara Inventarisasi"><Input value={nomorBA} onChange={(e) => setNomorBA(e.target.value)} className="w-64" /></Field>
          <Button variant="secondary" onClick={simpanDraf}>Simpan lembar kerja</Button>
          <Button onClick={finalisasi} disabled={proses}>{proses ? 'Membukukan…' : `Selesaikan & bukukan (${berubah.length + hilang.length} koreksi)`}</Button>
        </div>
      )}
      {pesan && <div className="mt-3"><Alert tone={pesan.tone}>{pesan.teks}</Alert></div>}
    </Card>
  )
}

// ---------------------------------------------------------------- tingkat Pengguna Barang (dosen)
function Payung() {
  const kelasList = useCollection(['kelas']).data
  const [kelasId, setKelasId] = useState('')
  useEffect(() => { if (!kelasId && kelasList[0]) setKelasId(kelasList[0].id) }, [kelasList, kelasId])
  const daftar = useCollection(kelasId ? ['kelas', kelasId, 'inventarisasiPayung'] : null, [], [kelasId]).data
  const satkerList = useCollection(['satker']).data.filter((s) => s.kelasId === kelasId)
  const [form, setForm] = useState(null)
  const [buka, setBuka] = useState(null)
  const aktif = daftar.find((d) => d.id === buka)
  return (
    <div className="space-y-5">
      <Card icon={Users} title="Inventarisasi payung" desc="Rencana inventarisasi tingkat Pengguna Barang (kelas): tim ber-surat tugas, satker sasaran, dan batas penyelesaian. Setelah diturunkan, setiap satker mendapat lembar kerja."
        actions={kelasId && <Button size="sm" onClick={() => setForm({})}><Plus size={14} /> Rencana baru</Button>}>
        <Field label="Kelas" className="mb-3 max-w-sm"><Select value={kelasId} onChange={(e) => { setKelasId(e.target.value); setBuka(null) }} options={kelasList.map((k) => ({ value: k.id, label: k.nama }))} /></Field>
        <Table head={['Nomor', 'Kegiatan', 'Jadwal', 'Satker', 'Status', '']} empty={daftar.length ? null : 'Belum ada inventarisasi payung.'}>
          {[...daftar].sort((a, b) => String(b.nomor).localeCompare(String(a.nomor))).map((d) => (
            <tr key={d.id}>
              <Td className="font-mono text-xs">{d.nomor}</Td>
              <Td>{d.judul}<span className="block text-xs text-slate-500">{JENIS_PAYUNG[d.jenis]} · ST {d.nomorST || '-'}</span></Td>
              <Td className="text-xs">{tanggalID(d.mulai)} – {tanggalID(d.batas)}</Td>
              <Td right>{d.satkerIds?.length || 0}</Td>
              <Td><Badge tone={STATUS_PAYUNG[d.status]?.tone}>{STATUS_PAYUNG[d.status]?.label}</Badge></Td>
              <Td><div className="flex gap-1">{d.status === 'draft' && <Button size="sm" variant="ghost" onClick={() => setForm(d)}>Ubah</Button>}<Button size="sm" variant="secondary" onClick={() => setBuka(d.id)}>Buka</Button></div></Td>
            </tr>
          ))}
        </Table>
      </Card>
      {aktif && <DetailPayung key={aktif.id} kelasId={kelasId} p={aktif} satkerList={satkerList} kelas={kelasList.find((k) => k.id === kelasId)} />}
      <Modal open={!!form} onClose={() => setForm(null)} wide title={form?.id ? `Ubah ${form.nomor}` : 'Rencana inventarisasi payung'}>
        {form && <FormPayung kelasId={kelasId} awal={form} satkerList={satkerList} selesai={(id) => { setForm(null); if (id) setBuka(id) }} />}
      </Modal>
    </div>
  )
}

function FormPayung({ kelasId, awal, satkerList, selesai }) {
  const toast = useToast()
  const th = new Date().getFullYear()
  const [f, setF] = useState({
    judul: awal.judul || `Sensus BMN ${th}`, jenis: awal.jenis || 'sensus', tahun: awal.tahun || th, nomorST: awal.nomorST || '',
    mulai: awal.mulai || '', batas: awal.batas || '', tim: awal.tim || [{ nama: '', peran: 'ketua' }, { nama: '', peran: 'anggota' }],
    satkerIds: awal.satkerIds || satkerList.map((s) => s.id),
  })
  const set = (k, v) => setF({ ...f, [k]: v })
  const ubahTim = (i, k, v) => set('tim', f.tim.map((t, j) => (j === i ? { ...t, [k]: v } : t)))
  const toggle = (id) => set('satkerIds', f.satkerIds.includes(id) ? f.satkerIds.filter((x) => x !== id) : [...f.satkerIds, id])
  async function simpan() {
    try {
      const id = await simpanPayung(kelasId, awal.id || null, { ...f, tahun: Number(f.tahun) })
      toast.sukses('Rencana inventarisasi tersimpan.')
      selesai(awal.id || id)
    } catch (e) {
      toast.galat(e)
    }
  }
  const kurang = syaratTurunkan(f)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Judul kegiatan" className="sm:col-span-2"><Input value={f.judul} onChange={(e) => set('judul', e.target.value)} /></Field>
        <Field label="Jenis"><Select value={f.jenis} onChange={(e) => set('jenis', e.target.value)} options={Object.entries(JENIS_PAYUNG).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Tahun"><Input type="number" value={f.tahun} onChange={(e) => set('tahun', e.target.value)} /></Field>
        <Field label="Tanggal mulai"><Input type="date" value={f.mulai} onChange={(e) => set('mulai', e.target.value)} /></Field>
        <Field label="Batas penyelesaian"><Input type="date" value={f.batas} onChange={(e) => set('batas', e.target.value)} /></Field>
        <Field label="Nomor surat tugas tim" className="sm:col-span-2"><Input value={f.nomorST} onChange={(e) => set('nomorST', e.target.value)} placeholder="mis. ST-12/KL/2026" /></Field>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-slate-700">Tim inventarisasi</p>
        <div className="space-y-2">
          {f.tim.map((t, i) => (
            <div key={i} className="flex gap-2">
              <Input value={t.nama} onChange={(e) => ubahTim(i, 'nama', e.target.value)} placeholder="Nama" className="flex-1" />
              <Select value={t.peran} onChange={(e) => ubahTim(i, 'peran', e.target.value)} options={Object.entries(PERAN_TIM).map(([value, label]) => ({ value, label }))} className="w-40" />
              <button onClick={() => set('tim', f.tim.filter((_, j) => j !== i))} className="text-slate-400 hover:text-rose-600" aria-label="Hapus anggota"><Trash2 size={16} /></button>
            </div>
          ))}
          <Button size="sm" variant="ghost" onClick={() => set('tim', [...f.tim, { nama: '', peran: 'anggota' }])}><Plus size={14} /> Tambah anggota</Button>
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-slate-700">Satker sasaran</p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {satkerList.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.satkerIds.includes(s.id)} onChange={() => toggle(s.id)} /> {s.kode} · {s.nama}</label>)}
        </div>
      </div>
      {kurang.length > 0 && <Alert>Sebelum diturunkan: {kurang.join('; ')}.</Alert>}
      <div className="flex gap-2"><Button onClick={simpan}>Simpan rencana</Button><Button variant="ghost" onClick={() => selesai(null)}>Batal</Button></div>
    </div>
  )
}

function DetailPayung({ kelasId, p, satkerList, kelas }) {
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const [sesi, setSesi] = useState([])
  useEffect(() => onSnapshot(query(collectionGroup(db, 'inventarisasi'), where('payungId', '==', p.id)),
    (snap) => setSesi(snap.docs.map((d) => ({ id: d.id, satkerId: d.ref.parent.parent.id, ...d.data() }))), (e) => { setSesi([]); catatGalatKueri('Lembar kerja inventarisasi payung', e) }), [p.id])
  const rk = useMemo(() => rekapPayung(p, sesi), [p, sesi])
  const [lap, setLap] = useState({ nomor: p.laporan?.nomor || '', tanggal: p.laporan?.tanggal || new Date().toISOString().slice(0, 10), catatan: p.laporan?.catatan || '' })
  const nama = (id) => { const s = satkerList.find((x) => x.id === id); return s ? `${s.kode} · ${s.nama}` : id }
  const kurangTurun = syaratTurunkan(p)
  const kurangTutup = syaratTutup(p, rk, lap)
  const LABEL = { belum_diturunkan: ['Belum diturunkan', 'slate'], berjalan: ['Berjalan', 'amber'], selesai: ['Selesai', 'teal'] }

  async function turunkan() {
    if (kurangTurun.length) return toast.galat(kurangTurun.join('; '))
    if (!(await konfirmasi({ judul: `Turunkan ${p.nomor} ke ${p.satkerIds.length} satker?`, pesan: 'Setiap satker sasaran mendapat lembar kerja inventarisasi dengan tim dan batas waktu ini. Rencana tidak dapat diubah lagi.', ya: 'Turunkan' }))) return
    try { await turunkanPayung(kelasId, p); toast.sukses('Inventarisasi diturunkan ke satker.') } catch (e) { toast.galat(e) }
  }
  async function tutup() {
    if (!(await konfirmasi({ judul: 'Terbitkan laporan tingkat Pengguna Barang?', pesan: 'Rekap seluruh satker dibekukan dan inventarisasi payung dinyatakan selesai.', ya: 'Terbitkan' }))) return
    try { await tutupPayung(kelasId, p, lap, rk); toast.sukses('Laporan hasil inventarisasi tingkat Pengguna Barang terbit.') } catch (e) { toast.galat(e) }
  }
  const ekspor = () => ({
    judul: 'Laporan Hasil Inventarisasi BMN — tingkat Pengguna Barang', sheet: 'Rekap',
    subjudul: [`${kelas?.nama || ''} · ${p.nomor} · ${p.judul}`, `ST ${p.nomorST} · ${tanggalID(p.mulai)} – ${tanggalID(p.batas)} · selesai ${rk.selesai}/${rk.rows.length} satker (${rk.tepatWaktu} tepat waktu)`, ...(p.laporan?.nomor ? [`Laporan ${p.laporan.nomor} tanggal ${tanggalID(p.laporan.tanggal)}`] : [])],
    kolom: [{ label: 'Satker' }, { label: 'Status' }, { label: 'BA' }, { label: 'Diperiksa', tipe: 'angka' }, { label: 'Ditemukan', tipe: 'angka' }, { label: 'Kondisi berubah', tipe: 'angka' }, { label: 'Tidak ditemukan', tipe: 'angka' }, { label: 'Ketepatan' }],
    baris: [...rk.rows.map((r) => [nama(r.satkerId), LABEL[r.status][0], r.nomorBA || '-', r.diperiksa, r.ditemukan, r.kondisiBerubah, r.tidakDitemukan, r.tepatWaktu == null ? '-' : r.tepatWaktu ? 'Tepat' : 'Terlambat']),
      ['Jumlah', '', '', rk.total.diperiksa, rk.total.ditemukan, rk.total.kondisiBerubah, rk.total.tidakDitemukan, '']],
  })

  return (
    <Card title={`${p.nomor} — ${p.judul}`} desc={`Tim (ST ${p.nomorST || '-'}): ${(p.tim || []).filter((t) => t.nama).map((t) => `${t.nama} (${PERAN_TIM[t.peran]})`).join(', ') || '-'}`}
      actions={<div className="flex flex-wrap gap-2">{p.status === 'draft' && <Button onClick={turunkan}>Turunkan ke satker</Button>}<TombolEkspor nama={`Inventarisasi ${p.nomor}`} laporan={ekspor} tandaTangan={['Ketua Tim Inventarisasi', 'Pengguna Barang']} /></div>}>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Satker selesai', `${rk.selesai}/${rk.rows.length}`], ['Progres', `${rk.persenSelesai}%`], ['NUP diperiksa', rk.total.diperiksa], ['Ditemukan', `${rk.persenDitemukan}%`]].map(([l, v]) => (
          <div key={l} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{l}</p><p className="text-xl font-semibold tabular-nums">{v}</p></div>
        ))}
      </div>
      <Table head={['Satker', 'Status', 'BA', { label: 'Diperiksa', right: true }, { label: 'Ditemukan', right: true }, { label: 'Kondisi berubah', right: true }, { label: 'Tidak ditemukan', right: true }, 'Ketepatan']}
        footer={<tr><Td colSpan={3}>Jumlah tingkat Pengguna Barang</Td><Td right>{rk.total.diperiksa}</Td><Td right>{rk.total.ditemukan}</Td><Td right>{rk.total.kondisiBerubah}</Td><Td right>{rk.total.tidakDitemukan}</Td><Td>{rk.tepatWaktu} tepat</Td></tr>}>
        {rk.rows.map((r) => (
          <tr key={r.satkerId}>
            <Td>{nama(r.satkerId)}</Td>
            <Td><Badge tone={LABEL[r.status][1]}>{LABEL[r.status][0]}</Badge></Td>
            <Td className="text-xs">{r.nomorBA || '—'}</Td>
            <Td right>{r.diperiksa}</Td><Td right>{r.ditemukan}</Td><Td right>{r.kondisiBerubah}</Td><Td right>{r.tidakDitemukan}</Td>
            <Td>{r.tepatWaktu == null ? '—' : <Badge tone={r.tepatWaktu ? 'teal' : 'rose'}>{r.tepatWaktu ? 'Tepat waktu' : 'Terlambat'}</Badge>}</Td>
          </tr>
        ))}
      </Table>
      {p.status === 'draft' && kurangTurun.length > 0 && <div className="mt-3"><Alert>Belum dapat diturunkan: {kurangTurun.join('; ')}.</Alert></div>}
      {p.status === 'berjalan' && (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-200 p-4">
          <p className="text-sm font-semibold text-slate-700">Laporan hasil inventarisasi tingkat Pengguna Barang</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nomor laporan"><Input value={lap.nomor} onChange={(e) => setLap({ ...lap, nomor: e.target.value })} /></Field>
            <Field label="Tanggal"><Input type="date" value={lap.tanggal} onChange={(e) => setLap({ ...lap, tanggal: e.target.value })} /></Field>
          </div>
          <Field label="Catatan / tindak lanjut"><Textarea value={lap.catatan} onChange={(e) => setLap({ ...lap, catatan: e.target.value })} placeholder="mis. 1 NUP tidak ditemukan pada satker 02; tindak lanjuti dengan TGR" /></Field>
          {kurangTutup.length > 0 && <Alert>Belum dapat diterbitkan: {kurangTutup.join('; ')}.</Alert>}
          <Button disabled={kurangTutup.length > 0} onClick={tutup}>Terbitkan laporan</Button>
        </div>
      )}
      {p.status === 'selesai' && <div className="mt-3"><Alert tone="teal">Laporan {p.laporan?.nomor} tanggal {tanggalID(p.laporan?.tanggal)} terbit.{p.laporan?.catatan ? ` ${p.laporan.catatan}` : ''}</Alert></div>}
    </Card>
  )
}
