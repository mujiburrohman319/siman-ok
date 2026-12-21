// Laporan Wasdal periodik (R4c): laporan satker, penertiban, pemantauan insidentil, dan konsolidasi Pengguna Barang.
import { useEffect, useMemo, useState } from 'react'
import { doc, getDoc, orderBy, where } from 'firebase/firestore'
import { CalendarClock, ClipboardCheck, FileDown, Layers, Plus, Search, Send, ShieldCheck, Sparkles, Trash2, Undo2, Users } from 'lucide-react'
import { db } from '../lib/firebase.js'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useCollection, useDoc } from '../lib/hooks.js'
import { tanggalID } from '../lib/bmn.js'
import { labelFormulir,
  BENTUK_PENERTIBAN, JENIS_KETIDAKSESUAIAN, JENIS_MANUAL, JENIS_PERIODE, LABEL_KETEPATAN, RENCANA_TL, STATUS_ADMINISTRASI,
  STATUS_LAPANGAN, STATUS_LAPORAN, STATUS_PENERTIBAN, barisLaporan, cekSelesaiPenertiban, isianLengkap, konsolidasi,
  TINGKAT_KONSOLIDASI, rekapKetidaksesuaian, snapshotKonsolidasi, syaratKirim, syaratKonsolidasi, tahapPeriode,
} from '../lib/wasdalPeriodik.js'
import {
  buatLaporanWasdal, generateLaporanWasdal, hapusManualWasdal, kirimKonsolidasiWasdal, kirimLaporanWasdal, putuskanLaporanWasdal, selesaikanPemantauan,
  simpanIsianWasdal, simpanPemantauan, simpanPenertiban, simpanPeriodeWasdal, tambahManualWasdal,
} from '../lib/db.js'
import { Alert, Badge, Button, Card, Field, Input, Kosong, Modal, Select, Table, Td, Textarea, TombolEkspor } from '../components/ui.jsx'
import { useKonfirmasi, useToast } from '../components/umpan.jsx'
import { labelAset } from './Aset.jsx'
import { useWasdal } from './Wasdal.jsx'

const opsi = (m) => Object.entries(m).map(([value, label]) => ({ value, label: Array.isArray(label) ? label[0] : label }))
const LABEL_TAHAP = { sebelum_generate: ['Sebelum tanggal generate', 'blue'], pengisian: ['Masa pengisian', 'teal'], lewat_batas: ['Lewat batas kirim', 'rose'] }
const waktuStr = (t) => (t?.toDate ? t.toDate().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '—')
const aktorDari = (user, profil) => ({ uid: user?.uid, nama: profil?.nama || '' })

async function unduhPDF(nama, laporan, tandaTangan) {
  const m = await import('../lib/ekspor.js')
  await m.unduhPDF(nama, laporan, { tandaTangan })
}

/** Daftar periode untuk satu kelas, terbaru dulu. */
function usePeriode(kelasId) {
  return useCollection(kelasId ? ['kelas', kelasId, 'periodeWasdal'] : null, [orderBy('tglGenerate', 'desc')], [kelasId]).data
}

function PilihPeriode({ daftar, value, onChange }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} placeholder={daftar.length ? 'Pilih periode' : 'Belum ada periode'}
      options={daftar.map((p) => ({ value: p.id, label: `${p.nama} ${p.tahun} · generate ${tanggalID(p.tglGenerate)} · batas ${tanggalID(p.batasKirim)}` }))} />
  )
}

// ================================================================ laporan satker
export function LaporanPeriodik() {
  const { satker, satkerId, aset } = useSatker()
  const { user, profil } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const temuan = useWasdal()
  const periodeList = usePeriode(satker?.kelasId)
  const [pid, setPid] = useState('')
  useEffect(() => { if (!pid && periodeList[0]) setPid(periodeList[0].id) }, [periodeList, pid])
  const periode = periodeList.find((p) => p.id === pid)
  const { data: laporan, loading } = useDoc(satkerId && pid ? ['satker', satkerId, 'laporanWasdal', pid] : null)
  const [cari, setCari] = useState('')
  const [filter, setFilter] = useState('')
  const [manual, setManual] = useState(false)
  const [proses, setProses] = useState(false)

  const baris = useMemo(() => (laporan ? barisLaporan(laporan) : []), [laporan])
  const rekap = useMemo(() => rekapKetidaksesuaian(baris), [baris])
  const asetMap = useMemo(() => Object.fromEntries(aset.map((a) => [a.id, a])), [aset])
  const tampil = baris.filter((b) => {
    const a = asetMap[b.asetId]
    if (filter === 'belum' && isianLengkap(b.isian)) return false
    if (filter && filter !== 'belum' && !b.jenis.includes(filter)) return false
    if (!cari) return true
    return (a ? labelAset(a) : b.asetId).toLowerCase().includes(cari.toLowerCase())
  })

  if (!periodeList.length) return <Kosong icon={CalendarClock}>Pengguna Barang (dosen) belum membuka periode laporan wasdal untuk kelas ini.</Kosong>
  const tahap = periode ? tahapPeriode(periode) : null
  const bisaUbah = laporan && ['draft', 'dikembalikan'].includes(laporan.status)
  const kurang = laporan ? syaratKirim(laporan) : []
  const aktor = aktorDari(user, profil)

  const jalan = async (fn, pesan) => {
    setProses(true)
    try { await fn(); if (pesan) toast.sukses(pesan) } catch (e) { toast.galat(e.message) } finally { setProses(false) }
  }
  const generate = () => jalan(() => generateLaporanWasdal({ satkerId, periode, laporan, temuan, aktor }), 'Ketidaksesuaian digenerate dari Pemantauan oleh Sistem')
  const kirim = async () => {
    if (!(await konfirmasi({ judul: 'Kirim laporan wasdal?', pesan: 'Waktu kirim dicatat menurut waktu server. Laporan terkunci sampai dikembalikan Pengguna Barang. Penertiban BMN dibentuk otomatis untuk setiap aset.', ya: 'Kirim' }))) return
    jalan(async () => { const r = await kirimLaporanWasdal({ satker, periode, laporan, aktor }); toast.sukses(`Laporan terkirim · ${r.penertiban} penertiban baru`) })
  }
  const ba = () => unduhPDF(`BA Wasdal ${satker?.kode} ${periode.nama} ${periode.tahun}`, {
    judul: 'Berita Acara Laporan Pengawasan dan Pengendalian BMN',
    subjudul: [labelFormulir('laporan'), `${satker?.kode || ''} · ${satker?.nama || ''}`, `Periode ${periode.nama} ${periode.tahun} · Status ${STATUS_LAPORAN[laporan.status]?.label || laporan.status}${laporan.dikirimPada ? ` · dikirim ${waktuStr(laporan.dikirimPada)} (${laporan.tepatWaktu ? 'tepat waktu' : 'terlambat'})` : ''}`,
      baris.length ? `Jumlah aset tidak sesuai: ${baris.length}` : 'Satker bebas ketidaksesuaian pada periode ini.'],
    kolom: [{ label: 'No', tipe: 'angka' }, { label: 'Aset' }, { label: 'Ketidaksesuaian' }, { label: 'Status administrasi' }, { label: 'Status lapangan' }, { label: 'Rencana TL' }],
    baris: baris.map((b, i) => [i + 1, asetMap[b.asetId] ? labelAset(asetMap[b.asetId]) : b.asetId, b.jenis.map((j) => JENIS_KETIDAKSESUAIAN[j] || j).join('; '),
      STATUS_ADMINISTRASI[b.isian.administrasi] || '-', STATUS_LAPANGAN[b.isian.lapangan] || '-', RENCANA_TL[b.isian.rencana] || '-']),
  }, ['Operator', 'Kuasa Pengguna Barang'])

  return (
    <div className="space-y-5">
      <Card icon={CalendarClock} title="Laporan wasdal periodik" desc="Formulir PL-1 (latihan). Ketidaksesuaian otomatis (kuning) dibentuk saat generate; aset manual hanya dapat ditambah sebelum tanggal generate.">
        <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
          <Field label="Periode"><PilihPeriode daftar={periodeList} value={pid} onChange={setPid} /></Field>
          {tahap && <div className="flex flex-wrap gap-2"><Badge tone={LABEL_TAHAP[tahap][1]}>{LABEL_TAHAP[tahap][0]}</Badge>{laporan && <Badge tone={STATUS_LAPORAN[laporan.status]?.tone}>{STATUS_LAPORAN[laporan.status]?.label}</Badge>}</div>}
        </div>
        {periode && !loading && !laporan && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
            <p className="text-sm text-slate-600">Laporan satker untuk periode ini belum dibuat.</p>
            <Button disabled={proses} onClick={() => jalan(() => buatLaporanWasdal({ satkerId, periode, kelasId: satker.kelasId, aktor }), 'Laporan dibuat')}><Plus size={15} /> Mulai laporan</Button>
          </div>
        )}
        {laporan && (
          <div className="mt-4 space-y-3">
            {laporan.status === 'dikembalikan' && <Alert tone="rose">Dikembalikan Pengguna Barang: {laporan.catatanPB}</Alert>}
            {laporan.dikirimPada && <p className="text-sm text-slate-600">Dikirim {waktuStr(laporan.dikirimPada)} · <Badge tone={laporan.tepatWaktu ? 'teal' : 'rose'}>{laporan.tepatWaktu ? 'Tepat waktu' : 'Terlambat'}</Badge></p>}
            <div className="flex flex-wrap gap-2">
              {tahap === 'sebelum_generate' && bisaUbah && <Button variant="secondary" onClick={() => setManual(true)}><Plus size={15} /> Tambah aset manual</Button>}
              {tahap !== 'sebelum_generate' && bisaUbah && !laporan.otomatis && <Button disabled={proses} onClick={generate}><Sparkles size={15} /> Generate ketidaksesuaian</Button>}
              {bisaUbah && laporan.otomatis && <Button disabled={proses || kurang.length > 0} onClick={kirim}><Send size={15} /> Kirim ke Pengguna Barang</Button>}
              {laporan.otomatis && <Button variant="secondary" onClick={ba}><FileDown size={15} /> Berita acara (PDF)</Button>}
            </div>
            {bisaUbah && laporan.otomatis && kurang.length > 0 && <Alert>{kurang.join('; ')}</Alert>}
          </div>
        )}
      </Card>

      {laporan && laporan.otomatis && !baris.length && (
        <Card><div className="flex flex-col items-center gap-2 py-8 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600"><ShieldCheck size={24} /></span>
          <p className="font-medium text-slate-800">Satker bebas ketidaksesuaian</p>
          <p className="max-w-md text-sm text-slate-500">Tidak ada ketidaksesuaian pada periode ini. Laporan tetap dapat dikirim dan berita acaranya diunduh.</p>
        </div></Card>
      )}

      {laporan && baris.length > 0 && (
        <>
          <Card title="Rekapan ketidaksesuaian" desc="Per jenis ketidaksesuaian">
            <Table head={['Jenis', 'Jumlah aset', 'Dari sistem', 'Sudah dikoreksi']}>
              {rekap.map((r) => <tr key={r.jenis}><Td>{r.label}</Td><Td right>{r.jumlah}</Td><Td right>{r.otomatis}</Td><Td right>{r.sudah}</Td></tr>)}
            </Table>
          </Card>
          <Card title={`Daftar ketidaksesuaian (${baris.length})`} desc="Isi status administrasi, status lapangan, dan rencana tindak lanjut untuk setiap aset.">
            <div className="mb-3 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input className="w-full pl-9" placeholder="Cari kode, NUP, nama…" value={cari} onChange={(e) => setCari(e.target.value)} /></div>
              <Select className="sm:w-64" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Semua jenis"
                options={[{ value: 'belum', label: 'Belum diisi lengkap' }, ...rekap.map((r) => ({ value: r.jenis, label: r.label }))]} />
            </div>
            <Table head={['Aset', 'Ketidaksesuaian', 'Status administrasi', 'Status lapangan', 'Rencana TL']} empty={tampil.length ? null : 'Tidak ada baris sesuai filter.'}>
              {tampil.map((b) => (
                <BarisLaporan key={b.asetId} b={b} a={asetMap[b.asetId]} ubah={bisaUbah} satkerId={satkerId} periode={periode} toast={toast} />
              ))}
            </Table>
          </Card>
        </>
      )}

      <Modal open={manual} onClose={() => setManual(false)} title="Tambah aset manual">
        {periode && <FormManual aset={aset} onSimpan={async (f) => { await tambahManualWasdal({ satkerId, periode, ...f }); toast.sukses('Aset ditambahkan'); setManual(false) }} />}
      </Modal>
    </div>
  )
}

function BarisLaporan({ b, a, ubah, satkerId, periode, toast }) {
  const simpan = async (k, v) => {
    try { await simpanIsianWasdal({ satkerId, periodeId: periode.id, asetId: b.asetId, isian: { ...b.isian, [k]: v } }) } catch (e) { toast.galat(e.message) }
  }
  const sel = (k, m) => (ubah
    ? <Select className="w-44" value={b.isian[k] || ''} onChange={(e) => simpan(k, e.target.value)} placeholder="—" options={opsi(m)} />
    : <span className="text-sm">{m[b.isian[k]] || '—'}</span>)
  return (
    <tr className={b.otomatis ? 'bg-amber-50/70' : ''}>
      <Td className="max-w-64 whitespace-normal"><span className="font-mono text-xs">{a ? labelAset(a) : b.asetId}</span>{b.keterangan && <span className="block text-xs text-slate-500">{b.keterangan}</span>}</Td>
      <Td className="max-w-56 whitespace-normal">
        <div className="flex flex-wrap gap-1">{b.jenis.map((j) => <Badge key={j} tone={JENIS_MANUAL.includes(j) ? 'violet' : 'amber'}>{JENIS_KETIDAKSESUAIAN[j] || j}</Badge>)}</div>
        {b.manual && ubah && tahapPeriode(periode) === 'sebelum_generate' && (
          <button className="mt-1 inline-flex items-center gap-1 text-xs text-rose-600" onClick={() => hapusManualWasdal({ satkerId, periode, asetId: b.asetId }).catch((e) => toast.galat(e.message))}><Trash2 size={12} /> hapus</button>
        )}
      </Td>
      <Td>{sel('administrasi', STATUS_ADMINISTRASI)}</Td>
      <Td>{sel('lapangan', STATUS_LAPANGAN)}</Td>
      <Td>{sel('rencana', RENCANA_TL)}</Td>
    </tr>
  )
}

function FormManual({ aset, onSimpan, jenisList = JENIS_MANUAL, uraian = false }) {
  const [f, setF] = useState({ asetId: '', jenis: jenisList[0], keterangan: '' })
  const [proses, setProses] = useState(false)
  const toast = useToast()
  return (
    <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setProses(true); try { await onSimpan(f) } catch (er) { toast.galat(er.message) } finally { setProses(false) } }}>
      <Field label="Aset"><Select required value={f.asetId} onChange={(e) => setF({ ...f, asetId: e.target.value })} placeholder="Pilih aset" options={aset.map((a) => ({ value: a.id, label: labelAset(a) }))} /></Field>
      <Field label="Jenis ketidaksesuaian"><Select value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value })} options={jenisList.map((j) => ({ value: j, label: JENIS_KETIDAKSESUAIAN[j] }))} /></Field>
      <Field label={uraian ? 'Uraian temuan' : 'Keterangan'}><Textarea value={f.keterangan} onChange={(e) => setF({ ...f, keterangan: e.target.value })} /></Field>
      <div className="flex justify-end"><Button disabled={proses}>Tambah</Button></div>
    </form>
  )
}

// ================================================================ penertiban
export function Penertiban() {
  const { satkerId, aset } = useSatker()
  const { user, profil } = useAuth()
  const temuan = useWasdal()
  const toast = useToast()
  const daftar = useCollection(satkerId ? ['satker', satkerId, 'penertiban'] : null, [], [satkerId]).data
  const [buka, setBuka] = useState(null)
  const asetMap = useMemo(() => Object.fromEntries(aset.map((a) => [a.id, a])), [aset])
  const urut = [...daftar].sort((a, b) => (a.status === 'selesai') - (b.status === 'selesai') || String(a.nomor).localeCompare(String(b.nomor)))

  return (
    <Card icon={ClipboardCheck} title={`Penertiban BMN satker (${daftar.length})`} desc="Dibentuk otomatis dari laporan wasdal dan pemantauan. Selesai bila bentuk & surat penertiban tercatat dan temuan hilang dari Pemantauan oleh Sistem."
      actions={<TombolEkspor nama="Penertiban BMN" laporan={() => ({ judul: 'Daftar Penertiban BMN', subjudul: [labelFormulir('penertiban')], kolom: [{ label: 'Nomor' }, { label: 'Aset' }, { label: 'Temuan' }, { label: 'Bentuk' }, { label: 'Surat' }, { label: 'Status' }],
        baris: urut.map((p) => [p.nomor, asetMap[p.asetId] ? labelAset(asetMap[p.asetId]) : p.asetId, p.jenisTemuan.map((j) => JENIS_KETIDAKSESUAIAN[j] || j).join('; '), BENTUK_PENERTIBAN[p.bentuk] || '-', p.surat?.nomor || '-', STATUS_PENERTIBAN[p.status][0]]) })} />}>
      <Table head={['Nomor', 'Aset', 'Temuan', 'Bentuk / surat', 'Status', '']} empty={daftar.length ? null : 'Belum ada penertiban. Penertiban dibentuk saat laporan wasdal dikirim.'}>
        {urut.map((p) => (
          <tr key={p.id}>
            <Td className="font-mono text-xs">{p.nomor}</Td>
            <Td className="max-w-64 whitespace-normal font-mono text-xs">{asetMap[p.asetId] ? labelAset(asetMap[p.asetId]) : p.asetId}</Td>
            <Td className="max-w-56 whitespace-normal"><div className="flex flex-wrap gap-1">{p.jenisTemuan.map((j) => <Badge key={j} tone="amber">{JENIS_KETIDAKSESUAIAN[j] || j}</Badge>)}</div></Td>
            <Td className="text-sm">{BENTUK_PENERTIBAN[p.bentuk] || '—'}{p.surat?.nomor && <span className="block text-xs text-slate-500">{p.surat.nomor} · {tanggalID(p.surat.tanggal)}</span>}</Td>
            <Td><Badge tone={STATUS_PENERTIBAN[p.status][1]}>{STATUS_PENERTIBAN[p.status][0]}</Badge></Td>
            <Td>{p.status !== 'selesai' && <Button size="sm" variant="secondary" onClick={() => setBuka(p)}>Tindak lanjuti</Button>}</Td>
          </tr>
        ))}
      </Table>
      <Modal open={!!buka} onClose={() => setBuka(null)} title={`Penertiban ${buka?.nomor || ''}`}>
        {buka && <FormPenertiban p={buka} temuan={temuan} onSimpan={async (patch, selesai) => {
          await simpanPenertiban({ satkerId, penertiban: buka, patch, selesai, temuan, aktor: aktorDari(user, profil) })
          toast.sukses(selesai ? 'Penertiban selesai' : 'Penertiban disimpan'); setBuka(null)
        }} />}
      </Modal>
    </Card>
  )
}

function FormPenertiban({ p, temuan, onSimpan }) {
  const [f, setF] = useState({ bentuk: p.bentuk || '', nomor: p.surat?.nomor || '', tanggal: p.surat?.tanggal || '', catatan: p.catatan || '' })
  const toast = useToast()
  const patch = { bentuk: f.bentuk || null, surat: f.nomor ? { nomor: f.nomor, tanggal: f.tanggal } : null, catatan: f.catatan }
  const kurang = cekSelesaiPenertiban({ ...p, ...patch }, temuan)
  const kirim = (selesai) => onSimpan(patch, selesai).catch((e) => toast.galat(e.message))
  return (
    <div className="space-y-3">
      <Field label="Bentuk penertiban"><Select value={f.bentuk} onChange={(e) => setF({ ...f, bentuk: e.target.value })} placeholder="Pilih bentuk" options={opsi(BENTUK_PENERTIBAN)} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nomor surat penertiban"><Input value={f.nomor} onChange={(e) => setF({ ...f, nomor: e.target.value })} /></Field>
        <Field label="Tanggal surat"><Input type="date" value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
      </div>
      <Field label="Catatan" hint="Mis. nomor transaksi koreksi atau tiket usulan yang dibuat"><Textarea value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} /></Field>
      {kurang.length > 0 && <Alert>Belum dapat diselesaikan: {kurang.join('; ')}</Alert>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => kirim(false)}>Simpan</Button>
        <Button disabled={kurang.length > 0} onClick={() => kirim(true)}>Selesaikan</Button>
      </div>
    </div>
  )
}

// ================================================================ pemantauan insidentil
export function Pemantauan() {
  const { satker, satkerId, aset } = useSatker()
  const { user, profil, isStaff } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const daftar = useCollection(satkerId ? ['satker', satkerId, 'pemantauan'] : null, [], [satkerId]).data
  const [baru, setBaru] = useState(false)
  const [tambahTemuan, setTambahTemuan] = useState(null)
  const asetMap = useMemo(() => Object.fromEntries(aset.map((a) => [a.id, a])), [aset])

  const selesai = async (pm) => {
    const ba = window.prompt('Nomor berita acara pemantauan')
    if (!ba) return
    if (!(await konfirmasi({ judul: 'Selesaikan pemantauan?', pesan: 'Temuan pemantauan membentuk penertiban BMN satker.', ya: 'Selesaikan' }))) return
    try { const r = await selesaikanPemantauan({ satker, pemantauan: pm, baNomor: ba, aktor: aktorDari(user, profil) }); toast.sukses(`Pemantauan selesai · ${r.penertiban} penertiban baru`) } catch (e) { toast.galat(e.message) }
  }
  const unduhBA = (pm) => unduhPDF(`BA Pemantauan ${pm.nomor}`, {
    judul: 'Berita Acara Pemantauan BMN', subjudul: [labelFormulir('pemantauan'), `${satker?.kode || ''} · ${satker?.nama || ''}`, `${pm.nomor} · ${pm.judul} · ${tanggalID(pm.tanggal)}`, `Tim: ${(pm.tim || []).join(', ')}${pm.baNomor ? ` · BA ${pm.baNomor}` : ''}`],
    kolom: [{ label: 'No', tipe: 'angka' }, { label: 'Aset' }, { label: 'Temuan' }, { label: 'Uraian' }],
    baris: Object.entries(pm.temuan || {}).map(([id, t], i) => [i + 1, asetMap[id] ? labelAset(asetMap[id]) : id, JENIS_KETIDAKSESUAIAN[t.jenis] || t.jenis, t.uraian || '']),
  }, ['Ketua Tim Pemantauan', 'Kuasa Pengguna Barang'])

  return (
    <Card icon={Users} title="Pemantauan insidentil" desc="Dilakukan Pengguna Barang (dosen) atas satker; temuan dituangkan dalam berita acara dan ditindaklanjuti melalui penertiban."
      actions={isStaff && <Button size="sm" onClick={() => setBaru(true)}><Plus size={14} /> Pemantauan baru</Button>}>
      {daftar.length ? (
        <ul className="space-y-3">
          {daftar.map((pm) => (
            <li key={pm.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">{pm.nomor} · {pm.judul}</p>
                  <p className="text-xs text-slate-500">{tanggalID(pm.tanggal)} · Tim: {(pm.tim || []).join(', ') || '—'}{pm.baNomor && ` · BA ${pm.baNomor}`}</p>
                </div>
                <div className="flex gap-2">
                  <Badge tone={pm.status === 'selesai' ? 'teal' : 'blue'}>{pm.status === 'selesai' ? 'Selesai' : 'Berjalan'}</Badge>
                  <Button size="sm" variant="secondary" onClick={() => unduhBA(pm)}><FileDown size={14} /> BA</Button>
                  {isStaff && pm.status !== 'selesai' && <Button size="sm" variant="secondary" onClick={() => setTambahTemuan(pm)}><Plus size={14} /> Temuan</Button>}
                  {isStaff && pm.status !== 'selesai' && <Button size="sm" onClick={() => selesai(pm)}>Selesaikan</Button>}
                </div>
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {Object.entries(pm.temuan || {}).map(([id, t]) => <li key={id}><Badge tone="violet">{JENIS_KETIDAKSESUAIAN[t.jenis]}</Badge> <span className="font-mono text-xs">{asetMap[id] ? labelAset(asetMap[id]) : id}</span> — {t.uraian}</li>)}
                {!Object.keys(pm.temuan || {}).length && <li className="text-slate-500">Belum ada temuan.</li>}
              </ul>
            </li>
          ))}
        </ul>
      ) : <Kosong>Belum ada pemantauan insidentil untuk satker ini.</Kosong>}

      <Modal open={baru} onClose={() => setBaru(false)} title="Pemantauan baru">
        <FormPemantauan onSimpan={async (f) => {
          await simpanPemantauan({ satker, id: null, data: { nomor: `PMT-${satker.kode}-${String(daftar.length + 1).padStart(3, '0')}`, judul: f.judul, tanggal: f.tanggal, tim: f.tim.split(',').map((s) => s.trim()).filter(Boolean), temuan: {} } })
          toast.sukses('Pemantauan dibuat'); setBaru(false)
        }} />
      </Modal>
      <Modal open={!!tambahTemuan} onClose={() => setTambahTemuan(null)} title="Tambah temuan pemantauan">
        {tambahTemuan && <FormManual aset={aset} uraian jenisList={Object.keys(JENIS_KETIDAKSESUAIAN)} onSimpan={async (f) => {
          await simpanPemantauan({ satker, id: tambahTemuan.id, data: { temuan: { ...(tambahTemuan.temuan || {}), [f.asetId]: { jenis: f.jenis, uraian: f.keterangan } } } })
          toast.sukses('Temuan ditambahkan'); setTambahTemuan(null)
        }} />}
      </Modal>
    </Card>
  )
}

function FormPemantauan({ onSimpan }) {
  const [f, setF] = useState({ judul: '', tanggal: new Date().toISOString().slice(0, 10), tim: '' })
  const toast = useToast()
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSimpan(f).catch((er) => toast.galat(er.message)) }}>
      <Field label="Judul"><Input required value={f.judul} onChange={(e) => setF({ ...f, judul: e.target.value })} placeholder="Pemantauan penggunaan kendaraan dinas" /></Field>
      <Field label="Tanggal"><Input type="date" required value={f.tanggal} onChange={(e) => setF({ ...f, tanggal: e.target.value })} /></Field>
      <Field label="Tim (pisahkan dengan koma)"><Input value={f.tim} onChange={(e) => setF({ ...f, tim: e.target.value })} /></Field>
      <div className="flex justify-end"><Button>Buat</Button></div>
    </form>
  )
}

// ================================================================ konsolidasi Pengguna Barang (dosen)
export function Konsolidasi() {
  const { user, profil } = useAuth()
  const toast = useToast()
  const kelasList = useCollection(['kelas']).data
  const [kelasId, setKelasId] = useState('')
  useEffect(() => { if (!kelasId && kelasList[0]) setKelasId(kelasList[0].id) }, [kelasList, kelasId])
  const periodeList = usePeriode(kelasId)
  const [pid, setPid] = useState('')
  useEffect(() => { setPid(periodeList[0]?.id || '') }, [periodeList])
  const periode = periodeList.find((p) => p.id === pid)
  const satkerList = useCollection(['satker']).data.filter((s) => s.kelasId === kelasId)
  const [laporan, setLaporan] = useState({})
  const [muat, setMuat] = useState(0)
  const [formPeriode, setFormPeriode] = useState(null)
  const [kembali, setKembali] = useState(null)
  const kunciSatker = satkerList.map((s) => s.id).join(',')

  useEffect(() => {
    if (!pid) { setLaporan({}); return }
    let batal = false
    Promise.all(satkerList.map(async (s) => [s.id, (await getDoc(doc(db, 'satker', s.id, 'laporanWasdal', pid))).data()]))
      .then((r) => { if (!batal) setLaporan(Object.fromEntries(r.filter(([, l]) => l))) })
      .catch((e) => toast.galat(e.message))
    return () => { batal = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, kunciSatker, muat])

  const k = periode ? konsolidasi(satkerList, laporan, periode) : null
  const aktor = aktorDari(user, profil)
  const putus = async (s, terima, catatan = '') => {
    try { await putuskanLaporanWasdal({ satkerId: s.id, periodeId: pid, terima, catatan, aktor }); toast.sukses(terima ? 'Laporan diterima' : 'Laporan dikembalikan'); setMuat((x) => x + 1) } catch (e) { toast.galat(e.message) }
  }
  const ekspor = () => ({
    judul: 'Konsolidasi Laporan Wasdal Pengguna Barang', sheet: 'Konsolidasi',
    subjudul: [labelFormulir('pengguna_barang'), `${kelasList.find((x) => x.id === kelasId)?.nama || ''} · ${periode.nama} ${periode.tahun}`, `Terkirim ${k.sudahKirim}/${k.baris.length} · tepat waktu ${k.tepat} · terlambat ${k.terlambat}`],
    kolom: [{ label: 'Satker' }, { label: 'Status' }, { label: 'Ketepatan' }, { label: 'Dikirim' }, { label: 'Aset tidak sesuai', tipe: 'angka' }, { label: 'Sudah dikoreksi', tipe: 'angka' }],
    baris: [...k.baris.map((b) => [`${b.satker.kode} · ${b.satker.nama}`, STATUS_LAPORAN[b.status]?.label || 'Belum dibuat', LABEL_KETEPATAN[b.ketepatan][0], waktuStr(b.laporan?.dikirimPada), b.jumlahAset, b.sudahDikoreksi]),
      [], ['Rekap gabungan per jenis'], ...k.gabung.map((g) => [g.label, '', '', '', g.jumlah, g.sudah])],
  })

  return (
    <div className="space-y-5">
      <Card icon={CalendarClock} title="Periode laporan wasdal" desc="Pengguna Barang membuka periode: tanggal generate (00.00 WIB) dan batas kirim (23.59 WIB)."
        actions={kelasId && <Button size="sm" onClick={() => setFormPeriode({})}><Plus size={14} /> Periode baru</Button>}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Kelas"><Select value={kelasId} onChange={(e) => setKelasId(e.target.value)} options={kelasList.map((x) => ({ value: x.id, label: x.nama }))} /></Field>
          <Field label="Periode"><div className="flex gap-2"><PilihPeriode daftar={periodeList} value={pid} onChange={setPid} />{periode && <Button variant="secondary" onClick={() => setFormPeriode(periode)}>Ubah</Button>}</div></Field>
        </div>
      </Card>

      {k && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {[['Sudah kirim', `${k.sudahKirim}/${k.baris.length}`], ['Tepat waktu', k.tepat], ['Terlambat / lewat batas', k.terlambat]].map(([l, v]) => (
              <div key={l} className="rounded-2xl bg-white p-5 shadow-card ring-1 ring-slate-900/[0.06]"><p className="text-[13px] font-medium text-slate-500">{l}</p><p className="mt-1 text-3xl font-semibold tabular-nums">{v}</p></div>
            ))}
          </div>
          <Card title="Laporan per satker" actions={<TombolEkspor nama={`Konsolidasi Wasdal ${periode.nama} ${periode.tahun}`} laporan={ekspor} tandaTangan={['Pengguna Barang']} />}>
            <Table head={['Satker', 'Status', 'Ketepatan', 'Dikirim', 'Aset tidak sesuai', '']} empty={k.baris.length ? null : 'Belum ada satker di kelas ini.'}>
              {k.baris.map((b) => (
                <tr key={b.satker.id}>
                  <Td>{b.satker.kode} · {b.satker.nama}</Td>
                  <Td><Badge tone={STATUS_LAPORAN[b.status]?.tone || 'slate'}>{STATUS_LAPORAN[b.status]?.label || 'Belum dibuat'}</Badge></Td>
                  <Td><Badge tone={LABEL_KETEPATAN[b.ketepatan][1]}>{LABEL_KETEPATAN[b.ketepatan][0]}</Badge></Td>
                  <Td className="text-xs">{waktuStr(b.laporan?.dikirimPada)}</Td>
                  <Td right>{b.jumlahAset} <span className="text-xs text-slate-400">({b.sudahDikoreksi} dikoreksi)</span></Td>
                  <Td>{b.status === 'dikirim' && <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => setKembali(b.satker)}><Undo2 size={14} /> Kembalikan</Button>
                    <Button size="sm" onClick={() => putus(b.satker, true)}>Terima</Button>
                  </div>}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Rekap gabungan ketidaksesuaian" desc="Seluruh satker pada periode ini">
            <Table head={['Jenis', 'Jumlah aset', 'Dari sistem', 'Sudah dikoreksi']} empty={k.gabung.length ? null : 'Belum ada ketidaksesuaian terlapor.'}>
              {k.gabung.map((g) => <tr key={g.jenis}><Td>{g.label}</Td><Td right>{g.jumlah}</Td><Td right>{g.otomatis}</Td><Td right>{g.sudah}</Td></tr>)}
            </Table>
          </Card>
          <KonsolidasiBerjenjang kelasId={kelasId} kelasNama={kelasList.find((x) => x.id === kelasId)?.nama || ''} periode={periode} k={k} />
        </>
      )}

      <Modal open={!!formPeriode} onClose={() => setFormPeriode(null)} title={formPeriode?.id ? 'Ubah periode' : 'Periode laporan wasdal baru'}>
        {formPeriode && <FormPeriode awal={formPeriode} onSimpan={async (f) => { const id = await simpanPeriodeWasdal(kelasId, formPeriode.id || null, f); setPid(id); toast.sukses('Periode disimpan'); setFormPeriode(null) }} />}
      </Modal>
      <Modal open={!!kembali} onClose={() => setKembali(null)} title={`Kembalikan laporan ${kembali?.kode || ''}`}>
        {kembali && <FormKembali onKirim={async (c) => { await putus(kembali, false, c); setKembali(null) }} />}
      </Modal>
    </div>
  )
}

const LABEL_TINGKAT = Object.fromEntries(TINGKAT_KONSOLIDASI.map((t) => [t.id, t]))

/** Ringkas satu dokumen konsolidasi (snapshot rekap). */
function RingkasKonsolidasi({ d }) {
  const r = d.rekap || {}
  return (
    <div className="text-xs text-slate-600">
      <p>{d.nama || '—'} · {waktuStr(d.dikirimPada)}</p>
      <p>Satker {r.sudahKirim ?? 0}/{r.jumlahSatker ?? 0} kirim · tepat {r.tepat ?? 0} · terlambat {r.terlambat ?? 0} · diterima {r.diterima ?? 0} · aset tidak sesuai {r.asetTidakSesuai ?? 0} ({r.sudahDikoreksi ?? 0} dikoreksi)</p>
      {d.catatan && <p className="mt-0.5 italic">“{d.catatan}”</p>}
    </div>
  )
}

const eksporJenjang = (judul, sub, docs) => ({
  judul, sheet: 'Berjenjang', subjudul: sub,
  kolom: [{ label: 'Jenjang' }, { label: 'Pengirim' }, { label: 'Dikirim' }, { label: 'Satker', tipe: 'angka' }, { label: 'Sudah kirim', tipe: 'angka' }, { label: 'Tepat', tipe: 'angka' }, { label: 'Terlambat', tipe: 'angka' }, { label: 'Diterima', tipe: 'angka' }, { label: 'Aset tidak sesuai', tipe: 'angka' }, { label: 'Sudah dikoreksi', tipe: 'angka' }, { label: 'Catatan' }],
  baris: docs.map((d) => { const r = d.rekap || {}; return [LABEL_TINGKAT[d.tingkat]?.label || d.tingkat, d.nama || '', waktuStr(d.dikirimPada), r.jumlahSatker ?? 0, r.sudahKirim ?? 0, r.tepat ?? 0, r.terlambat ?? 0, r.diterima ?? 0, r.asetTidakSesuai ?? 0, r.sudahDikoreksi ?? 0, d.catatan || ''] }),
})

/** Konsolidasi berjenjang (dosen): Eselon I (dikirim mahasiswa) → Pengguna Barang → Kantor Wilayah → Direktorat. */
function KonsolidasiBerjenjang({ kelasId, kelasNama, periode, k }) {
  const { user, profil } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const docs = useCollection(['kelas', kelasId, 'konsolidasiWasdal'], [where('periodeId', '==', periode.id)], [kelasId, periode.id]).data
  const [catatan, setCatatan] = useState({})
  const ada = { eselon1: docs.filter((d) => d.tingkat === 'eselon1') }
  for (const t of ['pengguna_barang', 'kanwil', 'direktorat']) ada[t] = docs.find((d) => d.tingkat === t) || null
  const kirim = async (t) => {
    if (!(await konfirmasi({ judul: `Kirim konsolidasi ${t.label}?`, pesan: 'Snapshot rekap saat ini disimpan dan tidak dapat diubah.', ya: 'Kirim' }))) return
    try {
      await kirimKonsolidasiWasdal({ kelasId, periodeId: periode.id, tingkat: t.id, uid: user.uid, nama: profil?.nama || '', satkerIds: k.baris.map((b) => b.satker.id), rekap: snapshotKonsolidasi(k), catatan: catatan[t.id] || '' })
      toast.sukses(`Konsolidasi ${t.label} dikirim`)
    } catch (e) { toast.galat(e.message) }
  }
  const urut = [...ada.eselon1, ...['pengguna_barang', 'kanwil', 'direktorat'].map((t) => ada[t]).filter(Boolean)]
  return (
    <Card icon={Layers} title="Konsolidasi berjenjang" desc="Eselon I (verifikator yang ditugaskan) → Pengguna Barang (K/L) → Kantor Wilayah → Direktorat. Tiap jenjang mengirim snapshot rekap; jenjang berikutnya baru dapat mengirim setelah jenjang sebelumnya."
      actions={urut.length > 0 && <TombolEkspor nama={`Konsolidasi berjenjang ${periode.nama} ${periode.tahun}`} laporan={() => eksporJenjang('Konsolidasi Wasdal Berjenjang', [labelFormulir('berjenjang'), `${kelasNama} · ${periode.nama} ${periode.tahun}`], urut)} tandaTangan={['Pengguna Barang', 'Pengelola Barang']} />}>
      <ol className="space-y-3">
        <li className="rounded-xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">1. Eselon I <span className="text-xs font-normal text-slate-500">· sisi Pengguna Barang</span></p><Badge tone={ada.eselon1.length ? 'teal' : 'slate'}>{ada.eselon1.length} dokumen</Badge></div>
          {ada.eselon1.length ? <div className="mt-2 space-y-2">{ada.eselon1.map((d) => <div key={d.id} className="rounded-lg bg-slate-50 p-2"><p className="text-xs font-medium">Satker binaan: {(d.satkerIds || []).length}</p><RingkasKonsolidasi d={d} /></div>)}</div>
            : <p className="mt-1 text-xs text-slate-500">Belum ada. Mahasiswa yang ditugaskan sebagai Eselon I (menu Pengguna) mengirim dari tab Wasdal → Konsolidasi Eselon I. Langkah ini tidak memblokir jenjang berikutnya.</p>}
        </li>
        {TINGKAT_KONSOLIDASI.filter((t) => t.id !== 'eselon1').map((t, i) => {
          const d = ada[t.id]
          const kurang = syaratKonsolidasi(t.id, k, ada)
          return (
            <li key={t.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{i + 2}. {t.label} <span className="text-xs font-normal text-slate-500">· sisi {t.sisi} · Formulir {t.formulir} (latihan)</span></p>
                <Badge tone={d ? 'teal' : 'slate'}>{d ? 'Dikirim' : 'Belum'}</Badge>
              </div>
              {d ? <div className="mt-2"><RingkasKonsolidasi d={d} /></div> : (
                <div className="mt-2 space-y-2">
                  {kurang.length > 0 && <Alert tone="amber">{kurang.join(' · ')}</Alert>}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input placeholder="Catatan (opsional)" value={catatan[t.id] || ''} onChange={(e) => setCatatan({ ...catatan, [t.id]: e.target.value })} />
                    <Button size="sm" disabled={kurang.length > 0} onClick={() => kirim(t)}><Send size={14} /> Kirim</Button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

/** Konsolidasi Eselon I oleh mahasiswa yang ditugaskan (penugasan.eselon1) atas satker binaannya. */
export function KonsolidasiEselon1() {
  const { user, profil } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const kelasId = profil?.kelasId
  const tugas = useDoc(kelasId && user ? ['kelas', kelasId, 'penugasan', user.uid] : null).data
  const binaan = tugas?.eselon1 || []
  const periodeList = usePeriode(kelasId)
  const [pid, setPid] = useState('')
  useEffect(() => { setPid((p) => p || periodeList[0]?.id || '') }, [periodeList])
  const periode = periodeList.find((p) => p.id === pid)
  const milik = useCollection(kelasId && user ? ['kelas', kelasId, 'konsolidasiWasdal'] : null, [where('uid', '==', user?.uid || '-')], [kelasId, user?.uid]).data
  const [data, setData] = useState(null)
  const [catatan, setCatatan] = useState('')
  const kunci = binaan.join(',')
  useEffect(() => {
    if (!pid || !binaan.length) { setData(null); return }
    let batal = false
    Promise.all(binaan.map(async (s) => {
      const [sd, ld] = await Promise.all([getDoc(doc(db, 'satker', s)), getDoc(doc(db, 'satker', s, 'laporanWasdal', pid))])
      return [{ id: s, kode: sd.data()?.kode || s, nama: sd.data()?.nama || '' }, ld.data()]
    })).then((r) => { if (!batal) setData({ satker: r.map(([x]) => x), laporan: Object.fromEntries(r.filter(([, l]) => l).map(([x, l]) => [x.id, l])) }) })
      .catch((e) => toast.galat(e.message))
    return () => { batal = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, kunci])

  if (!binaan.length) return <Card><Kosong icon={Layers}>Anda belum ditugaskan sebagai Eselon I. Dosen menetapkan verifikator Eselon I beserta satker binaannya di menu Pengguna.</Kosong></Card>
  const k = periode && data ? konsolidasi(data.satker, data.laporan, periode) : null
  const sudah = milik.find((d) => d.periodeId === pid)
  const kurang = k ? syaratKonsolidasi('eselon1', k, {}) : []
  const kirim = async () => {
    if (!(await konfirmasi({ judul: 'Kirim konsolidasi Eselon I?', pesan: 'Snapshot rekap satker binaan dikirim ke Pengguna Barang dan tidak dapat diubah.', ya: 'Kirim' }))) return
    try {
      await kirimKonsolidasiWasdal({ kelasId, periodeId: pid, tingkat: 'eselon1', uid: user.uid, nama: profil?.nama || '', satkerIds: binaan, rekap: snapshotKonsolidasi(k), catatan })
      toast.sukses('Konsolidasi Eselon I dikirim')
    } catch (e) { toast.galat(e.message) }
  }
  return (
    <div className="space-y-5">
      <Card icon={Layers} title="Konsolidasi Eselon I" desc={`Anda memverifikasi ${binaan.length} satker binaan. Kirim setelah seluruh satker binaan mengirim laporan wasdal periode ini.`}>
        <Field label="Periode" className="max-w-xl"><PilihPeriode daftar={periodeList} value={pid} onChange={setPid} /></Field>
      </Card>
      {k && (
        <Card title="Laporan satker binaan" actions={<TombolEkspor nama={`Konsolidasi Eselon I ${periode.nama} ${periode.tahun}`} tandaTangan={['Eselon I']} laporan={() => ({
          judul: 'Konsolidasi Laporan Wasdal Eselon I', sheet: 'Eselon I', subjudul: [labelFormulir('eselon1'), `${periode.nama} ${periode.tahun}`, `Terkirim ${k.sudahKirim}/${k.baris.length} · tepat ${k.tepat} · terlambat ${k.terlambat}`],
          kolom: [{ label: 'Satker' }, { label: 'Status' }, { label: 'Ketepatan' }, { label: 'Aset tidak sesuai', tipe: 'angka' }, { label: 'Sudah dikoreksi', tipe: 'angka' }],
          baris: [...k.baris.map((b) => [`${b.satker.kode} · ${b.satker.nama}`, STATUS_LAPORAN[b.status]?.label || 'Belum dibuat', LABEL_KETEPATAN[b.ketepatan][0], b.jumlahAset, b.sudahDikoreksi]), [], ['Rekap gabungan per jenis'], ...k.gabung.map((g) => [g.label, '', '', g.jumlah, g.sudah])],
        })} />}>
          <Table head={['Satker', 'Status', 'Ketepatan', 'Aset tidak sesuai']}>
            {k.baris.map((b) => (
              <tr key={b.satker.id}>
                <Td>{b.satker.kode} · {b.satker.nama}</Td>
                <Td><Badge tone={STATUS_LAPORAN[b.status]?.tone || 'slate'}>{STATUS_LAPORAN[b.status]?.label || 'Belum dibuat'}</Badge></Td>
                <Td><Badge tone={LABEL_KETEPATAN[b.ketepatan][1]}>{LABEL_KETEPATAN[b.ketepatan][0]}</Badge></Td>
                <Td right>{b.jumlahAset} <span className="text-xs text-slate-400">({b.sudahDikoreksi} dikoreksi)</span></Td>
              </tr>
            ))}
          </Table>
          <div className="mt-4 space-y-2">
            {sudah ? <Alert tone="teal">Sudah dikirim. <RingkasKonsolidasi d={sudah} /></Alert> : (
              <>
                {kurang.length > 0 && <Alert tone="amber">{kurang.join(' · ')}</Alert>}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input placeholder="Catatan untuk Pengguna Barang (opsional)" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
                  <Button disabled={kurang.length > 0} onClick={kirim}><Send size={14} /> Kirim konsolidasi</Button>
                </div>
              </>
            )}
          </div>
        </Card>
      )}
      {milik.length > 0 && (
        <Card title="Riwayat konsolidasi Anda">
          <div className="space-y-2">{milik.map((d) => <div key={d.id} className="rounded-lg bg-slate-50 p-2"><p className="text-xs font-medium">{periodeList.find((p) => p.id === d.periodeId)?.nama || d.periodeId}</p><RingkasKonsolidasi d={d} /></div>)}</div>
        </Card>
      )}
    </div>
  )
}

function FormPeriode({ awal, onSimpan }) {
  const th = new Date().getFullYear()
  const [f, setF] = useState({ nama: awal.nama || 'Semester I', jenis: awal.jenis || 'semester1', tahun: awal.tahun || th, tglGenerate: awal.tglGenerate || '', batasKirim: awal.batasKirim || '' })
  const toast = useToast()
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSimpan(f).catch((er) => toast.galat(er.message)) }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Jenis"><Select value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value, nama: JENIS_PERIODE[e.target.value] })} options={opsi(JENIS_PERIODE)} /></Field>
        <Field label="Tahun"><Input type="number" required value={f.tahun} onChange={(e) => setF({ ...f, tahun: e.target.value })} /></Field>
        <Field label="Tanggal generate"><Input type="date" required value={f.tglGenerate} onChange={(e) => setF({ ...f, tglGenerate: e.target.value })} /></Field>
        <Field label="Batas kirim"><Input type="date" required value={f.batasKirim} onChange={(e) => setF({ ...f, batasKirim: e.target.value })} /></Field>
      </div>
      <Field label="Nama periode"><Input required value={f.nama} onChange={(e) => setF({ ...f, nama: e.target.value })} /></Field>
      <div className="flex justify-end"><Button>Simpan</Button></div>
    </form>
  )
}

function FormKembali({ onKirim }) {
  const [c, setC] = useState('')
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onKirim(c) }}>
      <Field label="Alasan pengembalian"><Textarea required value={c} onChange={(e) => setC(e.target.value)} /></Field>
      <div className="flex justify-end"><Button>Kembalikan untuk revisi</Button></div>
    </form>
  )
}
