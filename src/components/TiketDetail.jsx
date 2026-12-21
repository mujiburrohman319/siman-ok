import { useEffect, useMemo, useState } from 'react'
import { orderBy } from 'firebase/firestore'
import { Clock, History } from 'lucide-react'
import { useAuth } from '../lib/auth.jsx'
import { useCollection, useDoc } from '../lib/hooks.js'
import { jalankanAksiTiket, setujuiTiketPengelolaan } from '../lib/db.js'
import { PERAN_TIKET, STATUS_TIKET, aksiTersedia, lamaTiket, peranDi } from '../lib/tiket.js'
import { JENIS_USULAN, rupiah } from '../lib/bmn.js'
import { Alert, Badge, Button, Field, Input, Modal, Select, Table, Td, Textarea } from './ui.jsx'
import { useKonfirmasi, useToast } from './umpan.jsx'
import Lampiran from './Lampiran.jsx'

export const BadgeStatusTiket = ({ s }) => <Badge tone={STATUS_TIKET[s]?.tone || 'slate'}>{s} {STATUS_TIKET[s]?.label || ''}</Badge>
const waktuID = (ts) => (ts?.toDate ? ts.toDate().toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '…')
const ms = (ts) => (ts?.toMillis ? ts.toMillis() : Date.now())

/** Detail satu tiket: informasi, aset, dokumen, aksi sesuai peran pengguna, dan log status. */
export default function TiketDetail({ satkerId, tiketId }) {
  const { user, profil, isStaff, ref } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const { data: t } = useDoc(['satker', satkerId, 'tiket', tiketId])
  const { data: satker } = useDoc(['satker', satkerId])
  const { data: penugasan } = useDoc(satker?.kelasId ? ['kelas', satker.kelasId, 'penugasan', user.uid] : null)
  const log = useCollection(['satker', satkerId, 'tiket', tiketId, 'log'], [orderBy('waktu', 'asc')]).data
  const analisKelas = useCollection(isStaff && satker?.kelasId ? ['kelas', satker.kelasId, 'penugasan'] : null).data
  const [aksi, setAksi] = useState(null)
  const [, setDetak] = useState(0)
  useEffect(() => { const i = setInterval(() => setDetak((x) => x + 1), 60000); return () => clearInterval(i) }, [])

  const peran = useMemo(() => (satker ? peranDi(user.uid, { ...satker, id: satkerId }, { isStaff, penugasan }) : []), [satker, satkerId, user.uid, isStaff, penugasan])
  if (!t) return <p className="py-8 text-center text-sm text-slate-500">Memuat tiket…</p>
  const st = STATUS_TIKET[t.status]
  const tersedia = aksiTersedia(t, peran, user.uid)
  const d = t.data || {}
  const pegang = st.posisi && peran.includes(st.posisi) && (st.posisi !== 'analis' || t.analisUid === user.uid)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-slate-500">{t.nomor}</p>
          <p className="mt-0.5 text-base font-semibold text-slate-900">{t.judul}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <BadgeStatusTiket s={t.status} />
            {st.posisi && <span>Posisi: <b className="text-slate-700">{PERAN_TIKET[st.posisi]}</b>{t.analisNama && st.posisi === 'analis' ? ` (${t.analisNama})` : ''}</span>}
          </div>
        </div>
        <div className="text-right text-xs text-slate-500">
          <p className="flex items-center justify-end gap-1"><Clock size={13} /> {st.akhir ? 'Selesai' : `Di status ini ${lamaTiket(ms(t.statusSejak))}`}</p>
          <p className="mt-0.5">Umur tiket {lamaTiket(ms(t.createdAt), st.akhir ? ms(t.statusSejak) : Date.now())}</p>
        </div>
      </div>

      {pegang && <Alert tone="teal">Tiket ini sedang menunggu tindakan Anda sebagai {PERAN_TIKET[st.posisi]}.</Alert>}
      {t.keputusan?.nomorSK && <Alert tone={t.status === '9.1' ? 'teal' : 'slate'}>Surat Keputusan {t.keputusan.nomorSK} tanggal {t.keputusan.tanggal}</Alert>}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-slate-500">Jenis usulan</dt><dd className="font-medium">{JENIS_USULAN[t.jenis]?.nama || t.jenis}</dd></div>
        <div><dt className="text-xs text-slate-500">Satker</dt><dd>{satker ? `${satker.kode} · ${satker.nama}` : '…'}</dd></div>
        <div><dt className="text-xs text-slate-500">Dibuat oleh</dt><dd>{t.dibuatNama || '—'}</dd></div>
        {d.mitra && <div><dt className="text-xs text-slate-500">Mitra / penerima</dt><dd>{d.mitra}</dd></div>}
        {d.durasiBulan && <div><dt className="text-xs text-slate-500">Jangka waktu</dt><dd>{d.durasiBulan} bulan</dd></div>}
        {d.nilaiSewa && <div><dt className="text-xs text-slate-500">Nilai sewa</dt><dd>{rupiah(d.nilaiSewa)}</dd></div>}
        {d.nilaiBuku !== undefined && <div><dt className="text-xs text-slate-500">Nilai buku aset</dt><dd>{rupiah(d.nilaiBuku)}</dd></div>}
      </dl>
      <div className="text-sm"><p className="text-xs text-slate-500">Aset ({t.asetIds?.length || 0})</p>{(d.ringkasAset || []).map((a) => <p key={a} className="font-mono text-xs">{a}</p>)}</div>
      {d.alasan && <div className="text-sm"><p className="text-xs text-slate-500">Alasan / pertimbangan</p><p>{d.alasan}</p></div>}

      <Lampiran induk={{ tipe: 'tiket', id: t.id }} bolehUnggah={!st.akhir && pegang} judul="Dokumen tiket" satkerIdOverride={satkerId} />

      {tersedia.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {tersedia.map((a) => <Button key={a.kode} variant={a.bahaya ? 'danger' : a.kembali ? 'secondary' : 'primary'} onClick={() => setAksi(a)}>{a.label}</Button>)}
        </div>
      )}
      {!peran.length && <p className="text-xs text-slate-400">Anda hanya dapat melihat tiket ini.</p>}

      <div>
        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-700"><History size={15} /> Log status</h4>
        <Table head={['Waktu', 'Pelaku', 'Peran', 'Status', 'Catatan']}>
          {log.map((l) => (
            <tr key={l.id}>
              <Td className="whitespace-nowrap text-xs">{waktuID(l.waktu)}</Td>
              <Td>{l.nama}</Td>
              <Td className="text-xs">{PERAN_TIKET[l.peran] || l.peran}</Td>
              <Td className="whitespace-nowrap text-xs">{l.dari ? `${l.dari} → ` : ''}{l.ke} {STATUS_TIKET[l.ke]?.label}</Td>
              <Td className="text-xs">{l.catatan}</Td>
            </tr>
          ))}
        </Table>
      </div>

      <Modal open={!!aksi} onClose={() => setAksi(null)} title={aksi ? `${aksi.label} — ${t.nomor}` : ''}>
        {aksi && <FormAksi t={t} aksi={aksi} satkerId={satkerId} satker={satker} peran={peran} analisKelas={analisKelas} selesai={() => setAksi(null)}
          jalankan={async ({ catatan, analis, nomorSK }) => {
            const aktor = { uid: user.uid, nama: profil?.nama || user.email, peran }
            if (aksi.kode === 'setujui') {
              if (!(await konfirmasi({ judul: `Setujui ${t.nomor}?`, pesan: <>SK <b>{nomorSK}</b> terbit dan konsekuensinya langsung dibukukan pada {t.asetIds?.length || 0} aset. Transaksi tidak dapat dibatalkan.</>, ya: 'Setujui & bukukan' }))) return false
              await setujuiTiketPengelolaan({ satkerId, tiket: t, aktor, nomorSK, catatan, ref })
            } else {
              await jalankanAksiTiket({ satkerId, tiket: t, kodeAksi: aksi.kode, aktor, opsi: { catatan, analisUid: analis?.id, analisNama: analis?.nama }, keputusan: aksi.kode === 'tolak' ? { catatan, tanggal: new Date().toISOString().slice(0, 10) } : null })
            }
            toast.sukses(`${aksi.label}: ${t.nomor} → ${STATUS_TIKET[aksi.ke].label}.`)
            return true
          }} />}
      </Modal>
    </div>
  )
}

function FormAksi({ t, aksi, satkerId, satker, analisKelas, jalankan, selesai }) {
  const toast = useToast()
  const [catatan, setCatatan] = useState('')
  const [analisId, setAnalisId] = useState('')
  const [nomorSK, setNomorSK] = useState(`S-${String(Math.floor(Date.now() / 1000) % 10000).padStart(4, '0')}/KPKNL-SIM/${new Date().getFullYear()}`)
  const [proses, setProses] = useState(false)
  const pilihanAnalis = analisKelas.filter((p) => p.satkerTugas?.includes(satkerId))
  async function kirim(e) {
    e.preventDefault()
    setProses(true)
    try {
      if (await jalankan({ catatan, nomorSK, analis: pilihanAnalis.find((p) => p.id === analisId) })) selesai()
    } catch (err) {
      toast.galat(err)
    } finally {
      setProses(false)
    }
  }
  return (
    <form onSubmit={kirim} className="space-y-4">
      <p className="text-sm text-slate-600">Status akan berpindah dari <b>{STATUS_TIKET[aksi.dari].label}</b> ke <b>{STATUS_TIKET[aksi.ke].label}</b>{STATUS_TIKET[aksi.ke].posisi ? <> dan tiket dipegang <b>{PERAN_TIKET[STATUS_TIKET[aksi.ke].posisi]}</b></> : ''}.</p>
      {aksi.butuhAnalis && (
        pilihanAnalis.length
          ? <Field label="Analis KPKNL"><Select required value={analisId} onChange={(e) => setAnalisId(e.target.value)} placeholder="— pilih analis —" options={pilihanAnalis.map((p) => ({ value: p.id, label: p.nama || p.id }))} /></Field>
          : <Alert>Belum ada analis yang ditugaskan untuk {satker?.kode}. Tugaskan di menu Pengguna.</Alert>
      )}
      {aksi.kode === 'setujui' && <Field label="Nomor Surat Keputusan (simulasi)"><Input required value={nomorSK} onChange={(e) => setNomorSK(e.target.value)} /></Field>}
      <Field label="Catatan (wajib, tercatat di log status)"><Textarea required value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder={aksi.kembali ? 'Apa yang perlu diperbaiki?' : 'Ringkasan pemeriksaan / pertimbangan'} /></Field>
      <div className="flex gap-2">
        <Button type="submit" variant={aksi.bahaya ? 'danger' : 'primary'} disabled={proses || !catatan.trim() || (aksi.butuhAnalis && !analisId)}>{proses ? 'Memproses…' : aksi.label}</Button>
        <Button type="button" variant="ghost" onClick={selesai}>Batal</Button>
      </div>
    </form>
  )
}
