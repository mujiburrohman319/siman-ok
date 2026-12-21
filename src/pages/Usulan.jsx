import { cekRP3Usulan } from '../lib/perencanaan.js'
import { useState } from 'react'
import { orderBy, where } from 'firebase/firestore'
import { lamaTiket, PERAN_TIKET, STATUS_TIKET } from '../lib/tiket.js'
import TiketDetail, { BadgeStatusTiket, BadgeTenggat } from '../components/TiketDetail.jsx'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useCollection } from '../lib/hooks.js'
import { buatTiket, rekamSKLama } from '../lib/db.js'
import { JENIS_USULAN, hitungPenyusutan, rupiah, tarifSewaSederhana, tanggalID } from '../lib/bmn.js'
import { JENIS_BERJANGKA, dokumenWajib, pemutusUsulan, statusJangkaWaktu } from '../lib/pengelolaan.js'
import PerluSatker from '../components/PerluSatker.jsx'
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table, Td, Textarea, inputCls } from '../components/ui.jsx'
import { useKonfirmasi, useToast } from '../components/umpan.jsx'
import { FilePlus2, Scale } from 'lucide-react'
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
        desc="Tiga tahap seperti SIMAN: permohonan (operator menyusun, KPB memeriksa), penetapan (KPKNL menganalisis dan menerbitkan SK), tindak lanjut (satker melaksanakan SK, KPB menutup tiket)."
      />
      <PerluSatker>
        <div className="grid gap-5 xl:grid-cols-5">
          <FormUsulan />
          <DaftarTiket />
        </div>
        <DaftarSK />
      </PerluSatker>
    </>
  )
}

function FormUsulan() {
  const { user, isStaff, profil, ref } = useAuth()
  const { satkerId, satker, aset } = useSatker()
  const kunci = useCollection(['satker', satkerId, 'asetKunci']).data
  const terkunci = Object.fromEntries(kunci.map((k) => [k.id, k.nomor]))
  const kosong = { jenis: 'penghapusan', asetIds: [], alasan: '', mitra: '', durasiBulan: '', nilaiSewa: '', nilaiKontribusi: '' }
  const [f, setF] = useState(kosong)
  const [pesan, setPesan] = useState(null)
  const toast = useToast()
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))

  const grupPenghapusan = ['Pemindahtanganan', 'Penghapusan'].includes(JENIS_USULAN[f.jenis].grup)
  const pilihan = aset.filter((a) => (grupPenghapusan ? ['aktif', 'rusak_berat', 'hilang', 'dihentikan'] : ['aktif']).includes(a.status))
  const toggle = (id) => !terkunci[id] && set('asetIds', f.asetIds.includes(id) ? f.asetIds.filter((x) => x !== id) : [...f.asetIds, id])
  const terpilih = aset.filter((a) => f.asetIds.includes(a.id))
  const nilaiBuku = terpilih.reduce((s, a) => s + hitungPenyusutan(a, new Date()).nilaiBuku, 0)
  const nilaiPerolehan = terpilih.reduce((s, a) => s + (Number(a.nilai) || 0), 0)
  const pemutus = pemutusUsulan(f.jenis, nilaiPerolehan, ref.kewenangan)
  const rkbmn = useCollection(['satker', satkerId, 'rkbmn']).data
  const rp3 = cekRP3Usulan(rkbmn, f.jenis, f.asetIds)

  async function kirim(e) {
    e.preventDefault()
    setPesan(null)
    if (!f.asetIds.length) return setPesan({ tone: 'rose', teks: 'Pilih minimal satu aset.' })
    try {
      const { jenis, asetIds, ...isi } = f
      const r = await buatTiket({
        satker: { id: satkerId, kode: satker.kode }, modul: 'pengelolaan', jenis, asetIds,
        judul: `${JENIS_USULAN[jenis].nama}: ${terpilih.length === 1 ? `${terpilih[0].namaBarang} NUP ${terpilih[0].nup}` : `${terpilih.length} aset`}`,
        data: {
          ...isi, nilaiBuku, nilaiPerolehan, pemutus: { kode: pemutus.kode, label: pemutus.label }, ringkasAset: terpilih.map(labelAset),
          rincianAset: terpilih.map((a) => ({ id: a.id, kodeBarang: a.kodeBarang, nup: a.nup, namaBarang: a.namaBarang, nilai: a.nilai })),
        },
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
          {terpilih.length > 0 && <p className="mt-1 text-xs text-slate-500">{terpilih.length} aset · nilai perolehan {rupiah(nilaiPerolehan)} · nilai buku {rupiah(nilaiBuku)}</p>}
        </div>
        {terpilih.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <Scale size={16} className="mt-0.5 shrink-0 text-brand-600" />
            <p>Kesimpulan batasan kewenangan: diputus oleh <b>{pemutus.label}</b> <span className="text-xs text-slate-500">(matriks latihan; nilai perolehan {rupiah(nilaiPerolehan)})</span></p>
          </div>
        )}
        {rp3.relevan && terpilih.length > 0 && (rp3.belum.length
          ? <Alert>Belum tercantum dalam RP3BMN {rp3.jenis} yang ditetapkan: {aset.filter((a) => rp3.belum.includes(a.id)).map((a) => `${a.namaBarang} NUP ${a.nup}`).join(', ')}. Usulan tetap dapat diajukan, tetapi penelaah akan mempertanyakan perencanaannya.</Alert>
          : <Alert tone="teal">Seluruh aset tercantum dalam RP3BMN {rp3.jenis} yang telah ditetapkan.</Alert>)}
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
        {['ksp', 'bgs_bsg'].includes(f.jenis) && (
          <Field label="Kontribusi tetap ke kas negara (Rp)"><Input type="number" min="0" required value={f.nilaiKontribusi} onChange={(e) => set('nilaiKontribusi', e.target.value)} /></Field>
        )}
        {['alih_status', 'hibah', 'tukar_menukar', 'penjualan', 'pmpp'].includes(f.jenis) && (
          <Field label="Pihak penerima / pembeli"><Input value={f.mitra} onChange={(e) => set('mitra', e.target.value)} /></Field>
        )}
        <Field label="Alasan / pertimbangan"><Textarea required value={f.alasan} onChange={(e) => set('alasan', e.target.value)} /></Field>
        <div className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600">
          <p className="font-medium text-slate-700">Dokumen wajib (PDF), diunggah di detail tiket sebelum dikirim ke KPB:</p>
          <p className="mt-1">{dokumenWajib(f.jenis, 'permohonan').join(' · ')}</p>
        </div>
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
              <Td className="whitespace-nowrap text-xs">{STATUS_TIKET[t.status]?.akhir ? '—' : t.statusSejak ? lamaTiket(t.statusSejak.toMillis()) : '…'} <BadgeTenggat t={t} ringkas /></Td>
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

/** Daftar Surat Keputusan satker (hasil tiket maupun SK lama) dengan pengingat akhir jangka waktu. */
function DaftarSK() {
  const { satkerId } = useSatker()
  const { isStaff } = useAuth()
  const sk = useCollection(['satker', satkerId, 'sk']).data
  const [rekam, setRekam] = useState(false)
  const urut = [...sk].sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)))
  const perhatian = sk.filter((x) => ['segera', 'berakhir'].includes(statusJangkaWaktu(x.jangkaWaktu)?.kode)).length
  return (
    <Card
      title="Surat Keputusan & jangka waktu"
      desc={`${sk.length} SK${perhatian ? ` · ${perhatian} perlu perhatian` : ''} · jangka waktu sewa, pinjam pakai, KSP, BGS/BSG, dan penggunaan sementara dipantau di sini`}
      className="mt-5"
      actions={!isStaff && <Button variant="secondary" onClick={() => setRekam(true)}><FilePlus2 size={15} /> Rekam SK lama</Button>}
    >
      <Table head={['Nomor / tanggal', 'Jenis', 'Aset', 'Jangka waktu', 'Asal']} empty={urut.length ? null : 'Belum ada SK.'}>
        {urut.map((x) => {
          const jw = statusJangkaWaktu(x.jangkaWaktu)
          return (
            <tr key={x.id}>
              <Td><span className="block font-medium">{x.nomor}</span><span className="text-xs text-slate-500">{tanggalID(x.tanggal)}{x.ralat?.length ? ` · diralat ${x.ralat.length}×` : ''}</span></Td>
              <Td>{x.namaJenis}{x.mitra && <span className="block text-xs text-slate-500">{x.mitra}</span>}</Td>
              <Td className="text-xs">{(x.ringkasAset || []).map((r) => <div key={r}>{r}</div>)}</Td>
              <Td className="text-xs">{x.jangkaWaktu ? <>{tanggalID(x.jangkaWaktu.mulai)} – {tanggalID(x.jangkaWaktu.selesai)}<span className="mt-1 block"><Badge tone={jw.tone}>{jw.label}</Badge></span></> : '—'}</Td>
              <Td className="text-xs">{x.lama ? <Badge>SK lama</Badge> : <span className="font-mono">{x.nomorTiket}</span>}</Td>
            </tr>
          )
        })}
      </Table>
      <Modal open={rekam} onClose={() => setRekam(false)} title="Rekam SK lama">
        {rekam && <FormSKLama selesai={() => setRekam(false)} />}
      </Modal>
    </Card>
  )
}

function FormSKLama({ selesai }) {
  const { user, profil } = useAuth()
  const { satkerId, aset } = useSatker()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const [f, setF] = useState({ nomor: '', tanggal: '', jenis: 'sewa', asetIds: [], mitra: '', durasiBulan: '', mulai: '', pemutus: '' })
  const [proses, setProses] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const pilihan = aset.filter((a) => a.status === 'aktif')
  const berjangka = JENIS_BERJANGKA.includes(f.jenis)
  const perluTransaksi = ['Pemindahtanganan', 'Penghapusan'].includes(JENIS_USULAN[f.jenis].grup) || f.jenis === 'alih_status'
  async function kirim(e) {
    e.preventDefault()
    if (!(await konfirmasi({ judul: `Rekam SK ${f.nomor}?`, pesan: 'SK yang direkam tidak dapat diubah atau dihapus satker.', ya: 'Rekam' }))) return
    setProses(true)
    try {
      const terpilih = aset.filter((a) => f.asetIds.includes(a.id))
      await rekamSKLama({ satkerId, aktor: { uid: user.uid, nama: profil?.nama || user.email }, data: { ...f, ringkasAset: terpilih.map(labelAset) } })
      toast.sukses(`SK ${f.nomor} terekam.`)
      selesai()
    } catch (err) {
      toast.galat(err)
    } finally {
      setProses(false)
    }
  }
  return (
    <form onSubmit={kirim} className="space-y-3">
      <p className="text-sm text-slate-600">Untuk SK yang terbit di luar aplikasi (sebelum simulasi dimulai), agar tindak lanjut dan jangka waktunya tetap dipantau.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nomor SK"><Input required value={f.nomor} onChange={set('nomor')} /></Field>
        <Field label="Tanggal SK"><Input type="date" required max={new Date().toISOString().slice(0, 10)} value={f.tanggal} onChange={set('tanggal')} /></Field>
        <Field label="Jenis"><Select value={f.jenis} onChange={set('jenis')} options={Object.entries(JENIS_USULAN).map(([value, j]) => ({ value, label: j.nama }))} /></Field>
        <Field label="Pejabat penanda tangan"><Input value={f.pemutus} onChange={set('pemutus')} placeholder="mis. Kepala KPKNL" /></Field>
        {berjangka && <Field label="Mitra / pihak lain"><Input value={f.mitra} onChange={set('mitra')} /></Field>}
        {berjangka && <Field label="Jangka waktu (bulan)"><Input type="number" min="1" required value={f.durasiBulan} onChange={set('durasiBulan')} /></Field>}
        {berjangka && <Field label="Mulai berlaku" hint="Kosong = tanggal SK"><Input type="date" value={f.mulai} onChange={set('mulai')} /></Field>}
      </div>
      <div>
        <p className="mb-1 text-sm font-medium text-slate-700">Aset</p>
        <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
          {pilihan.map((a) => (
            <label key={a.id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={f.asetIds.includes(a.id)} onChange={() => setF((x) => ({ ...x, asetIds: x.asetIds.includes(a.id) ? x.asetIds.filter((i) => i !== a.id) : [...x.asetIds, a.id] }))} />
              <span>{labelAset(a)}</span>
            </label>
          ))}
        </div>
      </div>
      {perluTransaksi && <Alert tone="amber">Untuk jenis ini, transaksi pengurangan tetap dibukukan manual di menu Transaksi BMN dengan nomor SK ini.</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={proses || !f.asetIds.length}>{proses ? 'Menyimpan…' : 'Rekam SK'}</Button>
        <Button type="button" variant="ghost" onClick={selesai}>Batal</Button>
      </div>
    </form>
  )
}
