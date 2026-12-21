import { useState } from 'react'
import { orderBy, where } from 'firebase/firestore'
import { lamaTiket, PERAN_TIKET, STATUS_TIKET } from '../lib/tiket.js'
import TiketDetail, { BadgeStatusTiket } from '../components/TiketDetail.jsx'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useCollection } from '../lib/hooks.js'
import { buatTiket } from '../lib/db.js'
import { JENIS_USULAN, hitungPenyusutan, rupiah, tarifSewaSederhana, tanggalID } from '../lib/bmn.js'
import PerluSatker from '../components/PerluSatker.jsx'
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table, Td, Textarea, inputCls } from '../components/ui.jsx'
import { useToast } from '../components/umpan.jsx'
import { labelAset } from './Aset.jsx'

const PEMANFAATAN = ['sewa', 'pinjam_pakai', 'ksp', 'bgs_bsg']

export const StatusUsulan = ({ s }) => {
  const m = { diajukan: ['blue', 'Menunggu keputusan'], disetujui: ['teal', 'Disetujui'], ditolak: ['rose', 'Ditolak'] }[s] || ['slate', s]
  return <Badge tone={m[0]}>{m[1]}</Badge>
}

export default function Usulan() {
  return (
    <>
      <PageHeader
        title="Usulan Pengelolaan BMN"
        desc="Setiap usulan menjadi tiket bernomor: operator menyusun, KPB memeriksa, KPKNL (koordinator dan analis) menelaah lalu memutus. Persetujuan otomatis membukukan transaksi terkait."
      />
      <PerluSatker>
        <div className="grid gap-5 xl:grid-cols-5">
          <FormUsulan />
          <DaftarTiket />
        </div>
      </PerluSatker>
    </>
  )
}

function FormUsulan() {
  const { user, isStaff, profil } = useAuth()
  const { satkerId, satker, aset } = useSatker()
  const kunci = useCollection(['satker', satkerId, 'asetKunci']).data
  const terkunci = Object.fromEntries(kunci.map((k) => [k.id, k.nomor]))
  const kosong = { jenis: 'penghapusan', asetIds: [], alasan: '', mitra: '', durasiBulan: '', nilaiSewa: '', dokumenPendukung: '' }
  const [f, setF] = useState(kosong)
  const [pesan, setPesan] = useState(null)
  const toast = useToast()
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))

  const grupPenghapusan = ['Pemindahtanganan', 'Penghapusan'].includes(JENIS_USULAN[f.jenis].grup)
  const pilihan = aset.filter((a) => (grupPenghapusan ? ['aktif', 'rusak_berat', 'hilang', 'dihentikan'] : ['aktif']).includes(a.status))
  const toggle = (id) => !terkunci[id] && set('asetIds', f.asetIds.includes(id) ? f.asetIds.filter((x) => x !== id) : [...f.asetIds, id])
  const terpilih = aset.filter((a) => f.asetIds.includes(a.id))
  const nilaiBuku = terpilih.reduce((s, a) => s + hitungPenyusutan(a, new Date()).nilaiBuku, 0)

  async function kirim(e) {
    e.preventDefault()
    setPesan(null)
    if (!f.asetIds.length) return setPesan({ tone: 'rose', teks: 'Pilih minimal satu aset.' })
    try {
      const { jenis, asetIds, ...isi } = f
      const r = await buatTiket({
        satker: { id: satkerId, kode: satker.kode }, modul: 'pengelolaan', jenis, asetIds,
        judul: `${JENIS_USULAN[jenis].nama}: ${terpilih.length === 1 ? `${terpilih[0].namaBarang} NUP ${terpilih[0].nup}` : `${terpilih.length} aset`}`,
        data: { ...isi, nilaiBuku, ringkasAset: terpilih.map(labelAset) },
        aktor: { uid: user.uid, nama: profil?.nama || user.email },
      })
      setF(kosong)
      toast.sukses(`Tiket ${r.nomor} dibuat sebagai draf. Buka tiketnya, lalu kirim ke KPB.`)
    } catch (err) {
      setPesan({ tone: 'rose', teks: err.message })
    }
  }

  if (isStaff) return <Card title="Buat tiket usulan" className="xl:col-span-2"><p className="text-sm text-slate-500">Tiket dibuat oleh operator satker (mahasiswa). Sebagai Koordinator KPKNL, tindak lanjuti tiket di menu Tugas Saya.</p></Card>

  return (
    <Card title="Buat tiket usulan" desc="Tersimpan sebagai draf; kirim ke KPB dari detail tiket" className="xl:col-span-2">
      <form onSubmit={kirim} className="space-y-4">
        <Field label="Jenis usulan">
          <select value={f.jenis} onChange={(e) => setF({ ...kosong, jenis: e.target.value })} className={`${inputCls} w-full cursor-pointer`}>
            {['Penggunaan', 'Pemanfaatan', 'Pemindahtanganan', 'Penghapusan'].map((g) => (
              <optgroup key={g} label={g}>
                {Object.entries(JENIS_USULAN).filter(([, v]) => v.grup === g).map(([k, v]) => <option key={k} value={k}>{v.nama}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <div>
          <p className="mb-1 text-sm font-medium text-slate-700">Aset yang diusulkan</p>
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
            {pilihan.length ? pilihan.map((a) => (
              <label key={a.id} className={`flex items-start gap-2 text-sm ${terkunci[a.id] ? 'opacity-50' : ''}`}>
                <input type="checkbox" className="mt-1" disabled={!!terkunci[a.id]} checked={f.asetIds.includes(a.id)} onChange={() => toggle(a.id)} />
                <span>{labelAset(a)} <span className="text-xs text-slate-500">· {a.kondisi} · {a.status}{terkunci[a.id] ? ` · dipakai ${terkunci[a.id]}` : ''}</span></span>
              </label>
            )) : <p className="text-sm text-slate-500">Tidak ada aset yang dapat diusulkan.</p>}
          </div>
          {terpilih.length > 0 && <p className="mt-1 text-xs text-slate-500">{terpilih.length} aset · nilai buku {rupiah(nilaiBuku)}</p>}
        </div>
        {PEMANFAATAN.includes(f.jenis) && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Mitra / pihak lain"><Input required value={f.mitra} onChange={(e) => set('mitra', e.target.value)} /></Field>
            <Field label="Jangka waktu (bulan)"><Input type="number" min="1" required value={f.durasiBulan} onChange={(e) => set('durasiBulan', e.target.value)} /></Field>
            {f.jenis === 'sewa' && (
              <Field label="Usulan nilai sewa (Rp)" hint={f.durasiBulan ? `Pembanding sederhana: ${rupiah(tarifSewaSederhana(nilaiBuku, f.durasiBulan))}` : 'Isi jangka waktu untuk melihat pembanding'} className="col-span-2">
                <Input type="number" min="0" required value={f.nilaiSewa} onChange={(e) => set('nilaiSewa', e.target.value)} />
              </Field>
            )}
          </div>
        )}
        {['alih_status', 'hibah', 'tukar_menukar', 'penjualan', 'pmpp'].includes(f.jenis) && (
          <Field label="Pihak penerima / pembeli"><Input value={f.mitra} onChange={(e) => set('mitra', e.target.value)} /></Field>
        )}
        <Field label="Alasan / pertimbangan"><Textarea required value={f.alasan} onChange={(e) => set('alasan', e.target.value)} /></Field>
        <Field label="Dokumen pendukung" hint="mis. Berita Acara penelitian kondisi, foto, surat permohonan mitra"><Input value={f.dokumenPendukung} onChange={(e) => set('dokumenPendukung', e.target.value)} /></Field>
        {pesan && <Alert tone={pesan.tone}>{pesan.teks}</Alert>}
        <Button type="submit">Buat tiket</Button>
      </form>
    </Card>
  )
}

function DaftarTiket() {
  const { satkerId, satker } = useSatker()
  const tiket = useCollection(['satker', satkerId, 'tiket'], [where('modul', '==', 'pengelolaan')]).data
  const lama = useCollection(['satker', satkerId, 'usulan'], [orderBy('createdAt', 'desc')]).data
  const [buka, setBuka] = useState(null)
  const urut = [...tiket].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
  return (
    <div className="space-y-5 xl:col-span-3">
      <Card title="Tiket usulan pengelolaan" desc={`${tiket.length} tiket`}>
        <Table head={['Nomor / usulan', 'Status', 'Di status ini']} empty={urut.length ? null : 'Belum ada tiket.'}>
          {urut.map((t) => (
            <tr key={t.id} className="cursor-pointer" onClick={() => setBuka(t.id)}>
              <Td><span className="block font-mono text-xs text-slate-500">{t.nomor}</span>{t.judul}</Td>
              <Td><BadgeStatusTiket s={t.status} /><span className="mt-1 block text-xs text-slate-500">{PERAN_TIKET[STATUS_TIKET[t.status]?.posisi] || ''}</span></Td>
              <Td className="whitespace-nowrap text-xs">{STATUS_TIKET[t.status]?.akhir ? '—' : t.statusSejak ? lamaTiket(t.statusSejak.toMillis()) : '…'}</Td>
            </tr>
          ))}
        </Table>
      </Card>
      {lama.length > 0 && (
        <Card title="Usulan lama (sebelum tiket)" desc="Hanya dapat dibaca">
          <Table head={['Diajukan', 'Jenis', 'Aset', 'Status', 'Nomor SK / catatan']}>
            {lama.map((u) => (
              <tr key={u.id}>
                <Td className="whitespace-nowrap">{u.createdAt ? tanggalID(u.createdAt.toDate()) : '…'}</Td>
                <Td>{u.namaJenis}{u.mitra && <span className="block text-xs text-slate-500">{u.mitra}</span>}</Td>
                <Td className="text-xs">{(u.ringkasAset || []).map((r) => <div key={r}>{r}</div>)}</Td>
                <Td><StatusUsulan s={u.status} /></Td>
                <Td className="text-xs">{u.nomorSK}{u.catatanPengelola && <span className="block text-slate-500">{u.catatanPengelola}</span>}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <Modal open={!!buka} onClose={() => setBuka(null)} wide title={`Tiket usulan pengelolaan — ${satker?.kode || ''}`}>
        {buka && <TiketDetail satkerId={satkerId} tiketId={buka} />}
      </Modal>
    </div>
  )
}
