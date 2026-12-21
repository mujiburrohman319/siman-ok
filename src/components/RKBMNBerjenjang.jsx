// RKBMN berjenjang (R5b): tahapan, verifikasi Eselon I / Pengguna Barang, penelitian analis KPKNL,
// dan antrean verifikator di Tugas Saya. Logika murni ada di src/lib/perencanaan.js.
import { catatGalatKueri } from '../lib/galatKueri.js'
import { useEffect, useMemo, useState } from 'react'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { Check, ClipboardCheck, FileDown } from 'lucide-react'
import { db } from '../lib/firebase.js'
import { useAuth } from '../lib/auth.jsx'
import { useDoc } from '../lib/hooks.js'
import { aksiRKBMN, simpanPenelitianRKBMN } from '../lib/db.js'
import { rupiah, tanggalID } from '../lib/bmn.js'
import {
  JENIS_RKBMN, STATUS_RKBMN, TAHAP_RKBMN, aksiRKBMN as daftarAksi, barisHasilPenelaahan, daftarPenelitian, kekuranganPenelitian, pihakRKBMN,
} from '../lib/perencanaan.js'
import { unduhHasilPenelaahan } from '../lib/cetakHP.js'
import { Alert, Badge, Button, Card, Field, Input, Kosong, Modal, Select, Table, Td, Textarea } from './ui.jsx'
import { useKonfirmasi, useToast } from './umpan.jsx'

export function BadgeStatusRKBMN({ status }) {
  const s = STATUS_RKBMN[status] || { label: status, tone: 'slate' }
  return <Badge tone={s.tone}>{s.label}</Badge>
}

/** Penanda tahapan: satker → APIP → Eselon I → Pengguna Barang → Pengelola → Hasil Penelaahan. */
export function TahapanRKBMN({ status }) {
  const aktif = STATUS_RKBMN[status]?.tahap ?? 0
  const kembali = status === 'dikembalikan'
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-xs">
      {TAHAP_RKBMN.map((t, i) => {
        const selesai = i < aktif || status === 'disetujui'
        const kini = i === aktif && status !== 'disetujui'
        return (
          <li key={t} className="flex items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${selesai ? 'bg-brand-100 text-brand-800' : kini ? (kembali ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900') : 'bg-slate-100 text-slate-500'}`}>
              {selesai ? <Check size={12} /> : <span className="tabular-nums">{i + 1}</span>} {t}
            </span>
            {i < TAHAP_RKBMN.length - 1 && <span className="text-slate-300">›</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** Catatan setiap jenjang (APIP, Eselon I, Pengguna Barang, penelitian KPKNL, penelaahan). */
export function JejakVerifikasi({ dok }) {
  const baris = [
    ['CHR APIP', dok?.reviuApip],
    ['Verifikasi Eselon I', dok?.verifikasi?.es1],
    ['Verifikasi Pengguna Barang', dok?.verifikasi?.pb],
    ['Penelitian KPKNL', dok?.penelitian?.tanggal && { ...dok.penelitian, catatan: dok.penelitian.simpulan }],
    ['Penelaahan Pengelola', dok?.telaah],
  ].filter(([, v]) => v)
  if (!baris.length) return null
  return (
    <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[12rem_1fr]">
      {baris.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-slate-500">{k}</dt>
          <dd>
            {v.hasil && <Badge tone={v.hasil === 'lolos' ? 'teal' : 'rose'}>{v.hasil === 'lolos' ? 'Lolos' : 'Dikembalikan'}</Badge>}{' '}
            {v.catatan || '—'} <span className="text-xs text-slate-400">· {v.oleh}{v.tanggal ? `, ${tanggalID(v.tanggal)}` : ''}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Tabel ringkas baris dokumen (usulan, keputusan bila ada, rekomendasi analis bila ada). */
export function RingkasBaris({ dok }) {
  const hp = barisHasilPenelaahan(dok)
  const rek = dok.penelitian?.rekomendasi || {}
  const adaRek = Object.keys(rek).length > 0
  return (
    <Table head={['Uraian', { label: 'Jumlah', right: true }, { label: 'Nilai usulan', right: true }, ...(adaRek ? ['Rekomendasi analis'] : []), 'Keputusan']}
      empty={hp.rows.length ? null : 'Belum ada baris.'}
      footer={hp.rows.length ? <tr><Td colSpan={2}>Jumlah</Td><Td right>{rupiah(hp.total.usulan)}</Td><Td colSpan={adaRek ? 2 : 1} /></tr> : null}>
      {hp.rows.map((r, i) => {
        const b = dok.baris[i]
        const k = rek[b.id || b.asetId]
        return (
          <tr key={b.id || b.asetId || i}>
            <Td className="max-w-md whitespace-normal">{r.uraian}</Td>
            <Td right>{r.jumlahUsulan}</Td>
            <Td right>{rupiah(r.nilaiUsulan)}</Td>
            {adaRek && <Td className="text-xs">{k ? `${{ setuju: 'Setuju', ubah: `Ubah: ${k.jumlah}`, tolak: 'Tolak' }[k.status]}${k.catatan ? ` — ${k.catatan}` : ''}` : '—'}</Td>}
            <Td className="text-xs">{b.keputusan?.status ? r.keputusan : '—'}</Td>
          </tr>
        )
      })}
    </Table>
  )
}

/** Aksi verifikasi untuk pihak yang dipegang pengguna pada status dokumen saat ini. */
export function PanelVerifikasi({ satkerId, dok, pihak }) {
  const { profil } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const [catatan, setCatatan] = useState('')
  const aksi = daftarAksi(dok, pihak)
  if (!aksi.length) return null
  const apip = aksi[0].pihak === 'apip'
  async function jalankan(a) {
    if (!(await konfirmasi({ judul: `${a.label}?`, pesan: `RKBMN ${JENIS_RKBMN[dok.jenis]?.label} TA ${dok.tahun} berpindah ke tahap "${STATUS_RKBMN[a.ke].label}".`, ya: 'Lanjutkan' }))) return
    try {
      await aksiRKBMN({ satkerId, dok, kode: a.kode, catatan, nama: profil.nama })
      toast.sukses(`Tercatat: ${a.label}`)
      setCatatan('')
    } catch (e) {
      toast.galat(e)
    }
  }
  return (
    <Card icon={ClipboardCheck} title={apip ? 'Reviu APIP — Catatan Hasil Reviu (CHR)' : aksi[0].pihak === 'eselon1' ? 'Verifikasi Eselon I' : 'Verifikasi Pengguna Barang'}
      desc={apip ? 'Reviu kebenaran, kelengkapan, dan kepatuhan RKBMN terhadap kaidah perencanaan.' : 'Periksa kesesuaian dengan rencana strategis, SBSK, dan ketersediaan BMN sebelum diteruskan ke jenjang berikutnya.'}>
      <Field label={apip ? 'Catatan hasil reviu (wajib)' : 'Catatan verifikasi (wajib bila dikembalikan)'}>
        <Textarea value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Temuan, rekomendasi, atau alasan pengembalian…" />
      </Field>
      <div className="mt-3 flex flex-wrap gap-2">
        {aksi.map((a, i) => <Button key={a.kode} variant={i === 0 ? 'primary' : 'secondary'} onClick={() => jalankan(a)}>{a.label}</Button>)}
      </div>
    </Card>
  )
}

/** Kertas kerja penelitian analis KPKNL: daftar periksa + rekomendasi per baris + simpulan. */
export function PanelPenelitian({ satkerId, dok, ubah }) {
  const { profil } = useAuth()
  const toast = useToast()
  const p = dok.penelitian || {}
  const [centang, setCentang] = useState(p.centang || {})
  const [rek, setRek] = useState(p.rekomendasi || {})
  const [simpulan, setSimpulan] = useState(p.simpulan || '')
  const kurang = kekuranganPenelitian(dok, centang)
  const setR = (k, v) => setRek({ ...rek, [k]: { ...(rek[k] || {}), ...v } })
  async function simpan() {
    if (!simpulan.trim()) return toast.galat('Tuliskan simpulan penelitian.')
    try {
      await simpanPenelitianRKBMN(satkerId, dok.id, { centang, rekomendasi: rek, simpulan: simpulan.trim(), kekurangan: kurang, oleh: profil.nama, tanggal: new Date().toISOString() })
      toast.sukses('Kertas kerja penelitian tersimpan. Koordinator dapat menelaah.')
    } catch (e) {
      toast.galat(e)
    }
  }
  return (
    <Card icon={ClipboardCheck} title="Penelitian KPKNL" desc="Teliti kelengkapan dan kewajaran usulan, lalu beri rekomendasi per baris untuk penelaahan Pengelola Barang.">
      <ul className="space-y-1.5 text-sm">
        {daftarPenelitian(dok.jenis).map((d) => {
          const nilai = d.otomatis ? d.otomatis(dok) : !!centang[d.id]
          return (
            <li key={d.id}>
              <label className="flex items-center gap-2">
                <input type="checkbox" disabled={!ubah || !!d.otomatis} checked={nilai} onChange={(e) => setCentang({ ...centang, [d.id]: e.target.checked })} />
                <span className={nilai ? '' : 'text-rose-700'}>{d.label}</span>
                {d.otomatis && <span className="text-xs text-slate-400">(otomatis)</span>}
              </label>
            </li>
          )
        })}
      </ul>
      <div className="mt-4">
        <Table head={['Baris', 'Rekomendasi', 'Catatan']}>
          {(dok.baris || []).map((b) => {
            const k = b.id || b.asetId
            return (
              <tr key={k}>
                <Td className="max-w-xs whitespace-normal text-xs">{b.uraian || b.label}{b.bentuk ? ` — ${JENIS_RKBMN[dok.jenis]?.bentuk?.[b.bentuk] || b.bentuk}` : ''}</Td>
                <Td>
                  <div className="flex gap-1">
                    <Select disabled={!ubah} value={rek[k]?.status || ''} onChange={(e) => setR(k, { status: e.target.value })} placeholder="—" options={[{ value: 'setuju', label: 'Setuju' }, { value: 'ubah', label: 'Ubah' }, { value: 'tolak', label: 'Tolak' }]} className="w-28" />
                    {rek[k]?.status === 'ubah' && <Input disabled={!ubah} type="number" min="0" value={rek[k]?.jumlah || ''} onChange={(e) => setR(k, { jumlah: e.target.value })} placeholder={dok.jenis === 'pengadaan' ? 'jumlah' : 'nilai'} className="w-28" />}
                  </div>
                </Td>
                <Td><Input disabled={!ubah} value={rek[k]?.catatan || ''} onChange={(e) => setR(k, { catatan: e.target.value })} className="w-56" /></Td>
              </tr>
            )
          })}
        </Table>
      </div>
      <Field label="Simpulan penelitian" className="mt-3"><Textarea disabled={!ubah} value={simpulan} onChange={(e) => setSimpulan(e.target.value)} placeholder="mis. Usulan layak ditelaah; baris 2 melebihi SBSK…" /></Field>
      {kurang.length > 0 && <div className="mt-3"><Alert>Belum terpenuhi: {kurang.join('; ')}.</Alert></div>}
      {p.tanggal && <p className="mt-2 text-xs text-slate-500">Terakhir disimpan {p.oleh}, {new Date(p.tanggal).toLocaleString('id-ID')}</p>}
      {ubah && <div className="mt-3"><Button onClick={simpan}>Simpan kertas kerja</Button></div>}
    </Card>
  )
}

/** Tombol cetak Hasil Penelaahan satu dokumen. */
export function TombolCetakHP({ dok, satker, label = 'Cetak Hasil Penelaahan' }) {
  const toast = useToast()
  return (
    <Button variant="secondary" onClick={() => unduhHasilPenelaahan([{ satker, dok }], { tahun: dok.tahun, jenis: dok.jenis }).catch((e) => toast.galat(e))}>
      <FileDown size={16} /> {label}
    </Button>
  )
}

// ---------------------------------------------------------------- antrean verifikator (Tugas Saya)
function NamaSatker({ id }) {
  const { data } = useDoc(['satker', id])
  return data ? `${data.kode} · ${data.nama}` : id
}

const STATUS_PIHAK = { eselon1: 'verif_es1', pengguna_barang: 'verif_pb', analis: 'diajukan' }
const LABEL_PIHAK = { eselon1: 'Eselon I', pengguna_barang: 'Pengguna Barang', analis: 'Analis KPKNL' }

/** RKBMN satker lain yang menunggu verifikasi/penelitian pengguna (mahasiswa yang ditugaskan dosen). */
export function useAntreanRKBMN() {
  const { user, profil, isStaff } = useAuth()
  const { data: penugasan } = useDoc(!isStaff && profil?.kelasId ? ['kelas', profil.kelasId, 'penugasan', user.uid] : null)
  const satkerIds = useMemo(() => [...new Set([...(penugasan?.eselon1 || []), ...(penugasan?.penggunaBarang || []), ...(penugasan?.satkerTugas || [])])], [penugasan])
  const [data, setData] = useState({})
  useEffect(() => {
    setData({})
    const henti = satkerIds.map((s) =>
      onSnapshot(query(collection(db, 'satker', s, 'rkbmn'), where('status', 'in', ['verif_es1', 'verif_pb', 'diajukan'])),
        (snap) => setData((d) => ({ ...d, [s]: snap.docs.map((x) => ({ id: x.id, satkerId: s, ...x.data() })) })),
        (e) => { setData((d) => ({ ...d, [s]: [] })); catatGalatKueri('Antrean RKBMN verifikator', e) }))
    return () => henti.forEach((h) => h())
  }, [satkerIds.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => Object.values(data).flat()
    .map((d) => ({ ...d, pihak: pihakRKBMN(d.satkerId, { penugasan }).filter((p) => STATUS_PIHAK[p] === d.status) }))
    .filter((d) => d.pihak.length), [data, penugasan])
}

export function AntreanRKBMN() {
  const antre = useAntreanRKBMN()
  const [buka, setBuka] = useState(null)
  const item = buka && antre.find((d) => d.satkerId === buka.satkerId && d.id === buka.id)
  if (!antre.length) return null
  return (
    <>
      <Card icon={ClipboardCheck} title={`${antre.length} RKBMN menunggu verifikasi/penelitian Anda`} desc="Anda ditugaskan dosen sebagai verifikator jenjang atas atau analis KPKNL untuk satker lain.">
        <Table head={['Satker', 'Dokumen', 'Tahap', 'Peran Anda', '']}>
          {antre.map((d) => (
            <tr key={`${d.satkerId}-${d.id}`}>
              <Td><NamaSatker id={d.satkerId} /></Td>
              <Td>{JENIS_RKBMN[d.jenis]?.grup} {JENIS_RKBMN[d.jenis]?.label} TA {d.tahun}<span className="block text-xs text-slate-500">{d.baris?.length || 0} baris</span></Td>
              <Td><BadgeStatusRKBMN status={d.status} /></Td>
              <Td className="text-xs">{d.pihak.map((p) => LABEL_PIHAK[p]).join(', ')}{d.status === 'diajukan' && d.penelitian?.tanggal && <Badge tone="teal">sudah diteliti</Badge>}</Td>
              <Td><Button size="sm" variant="secondary" onClick={() => setBuka({ satkerId: d.satkerId, id: d.id })}>Buka</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Modal open={!!buka} onClose={() => setBuka(null)} wide title={item ? <>{JENIS_RKBMN[item.jenis]?.label} TA {item.tahun} — <NamaSatker id={item.satkerId} /></> : ''}>
        {item ? (
          <div className="space-y-4">
            <TahapanRKBMN status={item.status} />
            <RingkasBaris dok={item} />
            <JejakVerifikasi dok={item} />
            {item.pihak.includes('analis')
              ? <PanelPenelitian key={item.id} satkerId={item.satkerId} dok={item} ubah />
              : <PanelVerifikasi satkerId={item.satkerId} dok={item} pihak={item.pihak} />}
          </div>
        ) : <Kosong>Dokumen sudah berpindah tahap.</Kosong>}
      </Modal>
    </>
  )
}
