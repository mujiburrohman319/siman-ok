import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useDoc } from '../lib/hooks.js'
import { rkbmnId, simpanPerubahanRKBMN, simpanRKBMN, simpanSbskEksisting } from '../lib/db.js'
import { daftarKode } from '../data/kodeBarang.js'
import { JENIS_RKBMN, STATUS_SBSK, barisDariSbsk, bentukAwal, cekObjekRP3, jenisRP3, pihakRKBMN, sbskEksisting } from '../lib/perencanaan.js'
import { JejakVerifikasi, PanelVerifikasi, TahapanRKBMN, TombolCetakHP } from '../components/RKBMNBerjenjang.jsx'
import PilihKode from '../components/PilihKode.jsx'
import { KONDISI, bandingkanBarisRKBMN, bolehUsulPerubahan, cekObjekPemeliharaan, rupiah, validasiBarisPengadaan } from '../lib/bmn.js'
import PerluSatker from '../components/PerluSatker.jsx'
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Table, Td, Textarea } from '../components/ui.jsx'
import { useToast } from '../components/umpan.jsx'
import { StatusRKBMN } from './Dashboard.jsx'
import { labelAset } from './Aset.jsx'

const uid = () => Math.random().toString(36).slice(2, 9)

export default function RKBMN() {
  const tahunIni = new Date().getFullYear()
  const [tahun, setTahun] = useState(tahunIni + 1)
  const [jenis, setJenis] = useState('pengadaan')
  return (
    <>
      <PageHeader
        title="Rencana Kebutuhan BMN"
        desc="RKBMN pengadaan & pemeliharaan serta RP3BMN (rencana penggunaan, pemanfaatan, pemindahtanganan, penghapusan) untuk satu tahun anggaran. Disusun KPB, direviu APIP, diverifikasi Eselon I dan Pengguna Barang, lalu diteliti dan ditelaah Pengelola Barang."
        actions={
          <>
            <Select value={tahun} onChange={(e) => setTahun(Number(e.target.value))} options={[tahunIni, tahunIni + 1, tahunIni + 2].map((t) => ({ value: t, label: `TA ${t}` }))} className="w-32" />
            <Select value={jenis} onChange={(e) => setJenis(e.target.value)} options={Object.entries(JENIS_RKBMN).map(([k, v]) => ({ value: k, label: `${v.grup === 'RP3BMN' ? 'RP3BMN · ' : ''}${v.label}` }))} className="w-56" />
          </>
        }
      />
      <PerluSatker><Dokumen key={`${tahun}-${jenis}`} tahun={tahun} jenis={jenis} /></PerluSatker>
    </>
  )
}

function Dokumen({ tahun, jenis }) {
  const { user, profil, isStaff } = useAuth()
  const { satkerId, satker } = useSatker()
  const id = rkbmnId(tahun, jenis)
  const { data: dok, loading } = useDoc(['satker', satkerId, 'rkbmn', id])
  const [baris, setBaris] = useState([])
  const [pesan, setPesan] = useState(null)
  const toast = useToast()

  useEffect(() => { if (!loading) setBaris(dok?.baris || []) }, [loading, dok?.updatedAt?.seconds]) // eslint-disable-line react-hooks/exhaustive-deps

  const status = dok?.status || 'draft'
  const dapatEdit = !isStaff && ['draft', 'dikembalikan'].includes(status)
  const isApip = satker?.apipUids?.includes(user.uid)
  const pihak = pihakRKBMN(satkerId, { isStaff, apip: isApip })
  const catatanKembali = status === 'dikembalikan' && [dok?.verifikasi?.es1, dok?.verifikasi?.pb, dok?.telaah].filter((v) => v?.catatan && v.hasil !== 'lolos').at(-1)

  const riwayat = (s, catatan = '') => [...(dok?.riwayat || []), { status: s, oleh: profil.nama, waktu: new Date().toISOString(), catatan }]

  async function simpan(statusBaru = 'draft', extra = {}) {
    setPesan(null)
    try {
      // Dokumen baru selalu lahir sebagai draf (aturan keamanan), baru kemudian berpindah status
      if (!dok && statusBaru !== 'draft') await simpanRKBMN(satkerId, id, { tahun, jenis, baris, status: 'draft' })
      await simpanRKBMN(satkerId, id, {
        tahun, jenis, baris, status: statusBaru,
        ...(statusBaru !== status ? { riwayat: riwayat(statusBaru, extra.catatanRiwayat) } : {}),
        ...extra.patch,
      })
      toast.sukses({ draft: 'Draf tersimpan.', reviu_apip: 'RKBMN dikirim untuk reviu APIP.' }[statusBaru] || 'Tersimpan.')
    } catch (e) {
      setPesan({ tone: 'rose', teks: e.message })
    }
  }

  if (loading) return null

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusRKBMN status={status} />
          {status === 'disetujui' && <TombolCetakHP dok={{ ...dok, id }} satker={satker} />}
        </div>
        <TahapanRKBMN status={status} />
        {catatanKembali && <Alert tone="rose">Dikembalikan ({catatanKembali.oleh}): {catatanKembali.catatan}</Alert>}
        {status === 'disetujui' && <Alert tone="teal">Hasil Penelaahan telah ditandatangani Pengguna Barang dan Pengelola Barang. Dokumen ini menjadi dasar usulan anggaran{jenisRP3(jenis) ? ' dan acuan usulan pengelolaan BMN' : ''}.</Alert>}
      </div>

      {jenis === 'pengadaan' && <SbskEksisting tahun={tahun} baris={baris} setBaris={setBaris} edit={dapatEdit} />}
      <TabelJenis jenis={jenis} baris={baris} setBaris={setBaris} edit={dapatEdit} />

      {pesan && <Alert tone={pesan.tone}>{pesan.teks}</Alert>}

      {dapatEdit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => simpan('draft')}>Simpan draf</Button>
          <Button disabled={!baris.length} onClick={() => simpan('reviu_apip')}>Kirim untuk reviu APIP</Button>
        </div>
      )}

      {dok && <PanelVerifikasi satkerId={satkerId} dok={{ ...dok, id }} pihak={pihak} />}
      {status === 'reviu_apip' && !pihak.includes('apip') && <Alert tone="slate">Menunggu reviu oleh anggota yang ditunjuk sebagai APIP satker.</Alert>}
      {['verif_es1', 'verif_pb'].includes(status) && !isStaff && <Alert tone="slate">Menunggu verifikasi {status === 'verif_es1' ? 'Eselon I' : 'Pengguna Barang'} (mahasiswa yang ditugaskan dosen, atau dosen).</Alert>}
      {status === 'diajukan' && <Alert tone="slate">{dok?.penelitian?.tanggal ? 'Telah diteliti analis KPKNL; menunggu penelaahan Pengelola Barang.' : 'Menunggu penelitian analis KPKNL dan penelaahan Pengelola Barang.'}{isStaff ? ' Telaah melalui menu Penelaahan & Persetujuan.' : ''}</Alert>}

      {status === 'disetujui' && <Perubahan dok={dok} />}

      {(dok?.reviuApip || dok?.riwayat?.length) && (
        <Card title="Jejak dokumen">
          <div className="mb-3"><JejakVerifikasi dok={dok} /></div>
          <ul className="space-y-1 text-xs text-slate-600">
            {(dok?.riwayat || []).map((r, i) => <li key={i}>{new Date(r.waktu).toLocaleString('id-ID')} — {r.oleh}: <b>{r.status}</b>{r.catatan ? ` (${r.catatan})` : ''}</li>)}
          </ul>
          {dok?.tandaTangan?.length > 0 && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {dok.tandaTangan.map((t, i) => (
                <div key={i} className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm">
                  <p className="text-xs text-slate-500">{t.peran}</p><p className="font-medium">{t.nama}</p><p className="text-xs text-slate-500">{new Date(t.tanggal).toLocaleDateString('id-ID')}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}

function TabelJenis({ jenis, ...p }) {
  if (jenis === 'pengadaan') return <TabelPengadaan {...p} />
  if (jenis === 'pemeliharaan') return <TabelPemeliharaan {...p} />
  return <TabelRP3 jenis={jenis} {...p} />
}

/** RP3BMN: rencana penggunaan, pemanfaatan, pemindahtanganan, atau penghapusan per aset. */
function TabelRP3({ jenis, baris, setBaris, edit }) {
  const { aset } = useSatker()
  const [lihatTidak, setLihatTidak] = useState(false)
  const J = JENIS_RKBMN[jenis]
  const bentukOpt = Object.entries(J.bentuk).map(([value, label]) => ({ value, label }))
  const kandidat = aset.filter((a) => a.status !== 'dihapus').map((a) => ({ a, bisa: Object.keys(J.bentuk).some((b) => cekObjekRP3(a, jenis, b).boleh) }))
  const dipilih = (id) => baris.find((b) => b.asetId === id)
  const toggle = (a) => (dipilih(a.id)
    ? setBaris(baris.filter((b) => b.asetId !== a.id))
    : setBaris([...baris, { asetId: a.id, label: labelAset(a), kondisi: a.kondisi, bentuk: bentukAwal(a, jenis), biaya: a.nilai || '', uraian: '' }]))
  const ubah = (id, k, v) => setBaris(baris.map((b) => (b.asetId === id ? { ...b, [k]: v } : b)))
  const tampil = edit ? kandidat.filter((k) => k.bisa || dipilih(k.a.id) || lihatTidak) : kandidat.filter((k) => dipilih(k.a.id))
  return (
    <Card title={`RP3BMN — Rencana ${J.label}`} desc="Pilih BMN yang direncanakan, tentukan bentuk, dan uraikan pertimbangannya. Usulan pengelolaan berikutnya diperiksa terhadap RP3BMN yang ditetapkan."
      actions={edit && <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={lihatTidak} onChange={(e) => setLihatTidak(e.target.checked)} /> Tampilkan aset yang tidak memenuhi syarat</label>}>
      <Table head={['', 'Aset', 'Kondisi', 'Status penggunaan', 'Bentuk', 'Rencana / pertimbangan', { label: J.kolomNilai, right: true }, 'Validasi', 'Keputusan']}
        empty={tampil.length ? null : edit ? 'Tidak ada BMN yang memenuhi syarat untuk rencana ini.' : 'Belum ada BMN yang direncanakan.'}
        footer={baris.length ? <tr><Td colSpan={6}>{baris.length} BMN direncanakan</Td><Td right>{rupiah(baris.reduce((t, b) => t + (Number(b.biaya) || 0), 0))}</Td><Td colSpan={2} /></tr> : null}>
        {tampil.map(({ a }) => {
          const b = dipilih(a.id)
          const cek = cekObjekRP3(a, jenis, b?.bentuk || bentukAwal(a, jenis))
          return (
            <tr key={a.id} className={b ? 'bg-brand-50/50' : ''}>
              <Td><input type="checkbox" disabled={!edit || (!b && !cek.boleh)} checked={!!b} onChange={() => toggle(a)} aria-label="Pilih aset" /></Td>
              <Td>{labelAset(a)}</Td>
              <Td>{KONDISI[a.kondisi]}</Td>
              <Td className="text-xs">{a.status !== 'aktif' ? a.status.replace('_', ' ') : (a.statusPenggunaan || '—').replaceAll('_', ' ')}</Td>
              <Td>{b && <Select disabled={!edit} value={b.bentuk} onChange={(e) => ubah(a.id, 'bentuk', e.target.value)} options={bentukOpt} className="w-48" />}</Td>
              <Td>{b && <Input disabled={!edit} value={b.uraian} onChange={(e) => ubah(a.id, 'uraian', e.target.value)} placeholder="mis. idle sejak relokasi; disewakan untuk kantin" className="w-60" />}</Td>
              <Td>{b && <Input disabled={!edit} type="number" min="0" value={b.biaya} onChange={(e) => ubah(a.id, 'biaya', e.target.value)} className="w-36 text-right" />}</Td>
              <Td>
                {!cek.boleh ? <ul className="max-w-56 list-disc pl-4 text-xs text-rose-700">{cek.alasan.map((c) => <li key={c}>{c}</li>)}</ul>
                  : cek.peringatan.length ? <ul className="max-w-56 list-disc pl-4 text-xs text-amber-700">{cek.peringatan.map((c) => <li key={c}>{c}</li>)}</ul>
                  : <Badge tone="teal">Memenuhi</Badge>}
              </Td>
              <Td><Keputusan k={b?.keputusan} /></Td>
            </tr>
          )
        })}
      </Table>
    </Card>
  )
}

/** SBSK eksisting: jumlah dasar diisi satker, kebutuhan dibandingkan dengan BMN yang dikuasai (Daftar Barang). */
function SbskEksisting({ tahun, baris, setBaris, edit }) {
  const { ref, isStaff } = useAuth()
  const { satkerId, aset } = useSatker()
  const toast = useToast()
  const { data: dok, loading } = useDoc(['satker', satkerId, 'sbskEksisting', String(tahun)])
  const [dasar, setDasar] = useState({})
  useEffect(() => { if (!loading) setDasar(dok?.dasar || {}) }, [loading, dok?.updatedAt?.seconds]) // eslint-disable-line react-hooks/exhaustive-deps
  const hasil = useMemo(() => sbskEksisting(ref.sbsk, aset, dasar), [ref.sbsk, aset, dasar])
  const kodeUntuk = (awalan) => daftarKode().find((k) => k.kode.startsWith(awalan))?.kode || ''
  async function simpan() {
    try {
      await simpanSbskEksisting(satkerId, tahun, { dasar, hasil, digenerate: new Date().toISOString() })
      toast.sukses('SBSK eksisting digenerate dari Daftar Barang dan disimpan.')
    } catch (e) {
      toast.galat(e)
    }
  }
  function isiBaris() {
    const ada = new Set(baris.map((b) => b.sbskId).filter(Boolean))
    const baru = barisDariSbsk(hasil, kodeUntuk, uid).filter((b) => !ada.has(b.sbskId))
    if (!baru.length) return toast.info('Tidak ada kekurangan SBSK berbasis unit yang belum masuk RKBMN.')
    setBaris([...baris, ...baru])
    toast.sukses(`${baru.length} baris RKBMN ditambahkan dari kekurangan SBSK. Lengkapi harga satuan & kode program.`)
  }
  return (
    <Card title="SBSK eksisting" desc={`Kebutuhan menurut standar dibandingkan BMN yang dikuasai (aktif, tidak rusak berat; idle dihitung terpisah).${dok?.digenerate ? ` Digenerate ${new Date(dok.digenerate).toLocaleString('id-ID')}.` : ''}`}
      actions={!isStaff && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={simpan}>Generate & simpan</Button>
          {edit && <Button variant="secondary" onClick={isiBaris}><Plus size={16} /> Isi baris dari kekurangan</Button>}
        </div>
      )}>
      <Table head={['Standar', 'Dasar', { label: 'Jumlah dasar', right: true }, { label: 'Kebutuhan', right: true }, { label: 'Eksisting', right: true }, { label: 'Idle', right: true }, { label: 'Rusak berat', right: true }, { label: 'Selisih', right: true }, 'Status']}>
        {hasil.map((h) => (
          <tr key={h.sbskId}>
            <Td>{h.jenis}<span className="block text-xs text-slate-500">{h.standar} {h.satuan} {h.dasar}{h.kodeAwalan ? ` · kode ${h.kodeAwalan}*` : ''}</span></Td>
            <Td className="text-xs">{h.ukur === 'luas' ? 'Σ luas bangunan' : 'jumlah NUP'}</Td>
            <Td><Input disabled={isStaff} type="number" min="0" value={dasar[h.sbskId] ?? ''} onChange={(e) => setDasar({ ...dasar, [h.sbskId]: e.target.value })} className="w-24 text-right" /></Td>
            <Td right>{h.kebutuhan.toLocaleString('id-ID')}</Td>
            <Td right>{h.eksisting.toLocaleString('id-ID')}</Td>
            <Td right>{h.idle ? <span className="text-amber-700">{h.idle.toLocaleString('id-ID')}</span> : 0}</Td>
            <Td right>{h.rusakBerat.toLocaleString('id-ID')}</Td>
            <Td right className={h.selisih > 0 ? 'text-amber-700' : h.selisih < 0 ? 'text-rose-700' : ''}>{h.selisih > 0 ? '+' : ''}{h.selisih.toLocaleString('id-ID')}</Td>
            <Td><Badge tone={STATUS_SBSK[h.status][1]}>{STATUS_SBSK[h.status][0]}</Badge></Td>
          </tr>
        ))}
      </Table>
    </Card>
  )
}

export function Keputusan({ k }) {
  if (!k?.status) return <span className="text-xs text-slate-400">—</span>
  const m = { setuju: ['teal', 'Disetujui'], tolak: ['rose', 'Ditolak'], ubah: ['amber', `Diubah: ${k.jumlah}`] }[k.status]
  return <div><Badge tone={m[0]}>{m[1]}</Badge>{k.catatan && <p className="mt-0.5 max-w-48 text-xs text-slate-500">{k.catatan}</p>}</div>
}

function TabelPengadaan({ baris, setBaris, edit }) {
  const { ref } = useAuth()
  const { aset } = useSatker()
  const sbskOpt = ref.sbsk.map((s) => ({ value: s.id, label: `${s.jenis} (${s.standar} ${s.satuan} ${s.dasar})` }))

  const hitung = (b) => {
    const s = ref.sbsk.find((x) => x.id === b.sbskId)
    const kebutuhanSBSK = s ? Math.ceil((Number(b.dasarJumlah) || 0) * s.standar) : Number(b.kebutuhanSBSK) || 0
    const pembanding = aset.filter((a) => a.status === 'aktif' && b.kodeBarang && a.kodeBarang === b.kodeBarang)
    const tersedia = pembanding.filter((a) => a.kondisi !== 'RB' && a.statusPenggunaan !== 'idle').length
    const idle = pembanding.filter((a) => a.statusPenggunaan === 'idle').length
    return { ...b, kebutuhanSBSK, tersedia, idle }
  }
  const rows = useMemo(() => baris.map(hitung), [baris, aset, ref]) // eslint-disable-line react-hooks/exhaustive-deps
  const ubah = (i, k, v) => setBaris(baris.map((b, j) => (j === i ? hitung({ ...b, [k]: v }) : b)))
  const total = rows.reduce((s, b) => s + (Number(b.usulan) || 0) * (Number(b.hargaSatuan) || 0), 0)

  return (
    <Card
      title="RKBMN Pengadaan"
      actions={edit && <Button variant="secondary" onClick={() => setBaris([...baris, { id: uid(), uraian: '', sbskId: '', dasarJumlah: '', kodeBarang: '', usulan: '', hargaSatuan: '', kodeProgram: '' }])}><Plus size={16} /> Tambah baris</Button>}
    >
      <p className="mb-3 text-xs text-slate-500">
        Objek: tanah/bangunan dan BMN selain tanah/bangunan yang sudah memiliki SBSK. Usulan maksimal = kebutuhan SBSK − BMN tersedia. Angka SBSK adalah angka latihan yang ditetapkan dosen.
      </p>
      <Table head={['Uraian kebutuhan', 'SBSK & dasar', 'Barang pembanding', { label: 'Kebutuhan', right: true }, { label: 'Tersedia', right: true }, { label: 'Usulan', right: true }, { label: 'Harga satuan', right: true }, 'Program/Kegiatan/Output', 'Validasi', 'Keputusan', '']} empty={rows.length ? null : 'Belum ada baris. Tambahkan kebutuhan.'}
        footer={rows.length ? <tr><Td colSpan={6}>Perkiraan total</Td><Td right>{rupiah(total)}</Td><Td colSpan={4} /></tr> : null}>
        {rows.map((b, i) => {
          const v = validasiBarisPengadaan(b)
          return (
            <tr key={b.id}>
              <Td><Input disabled={!edit} value={b.uraian} onChange={(e) => ubah(i, 'uraian', e.target.value)} className="w-44" /></Td>
              <Td>
                <Select disabled={!edit} value={b.sbskId} onChange={(e) => ubah(i, 'sbskId', e.target.value)} placeholder="— SBSK —" options={sbskOpt} className="w-52" />
                <Input disabled={!edit} type="number" min="0" placeholder="jumlah dasar (pegawai/pejabat)" value={b.dasarJumlah} onChange={(e) => ubah(i, 'dasarJumlah', e.target.value)} className="mt-1 w-52" />
              </Td>
              <Td><PilihKode disabled={!edit} value={b.kodeBarang} onChange={(v) => ubah(i, 'kodeBarang', v)} className="w-56" /></Td>
              <Td right>{b.kebutuhanSBSK}</Td>
              <Td right>{b.tersedia}{b.idle ? <span className="block text-xs text-amber-700">idle {b.idle}</span> : null}</Td>
              <Td><Input disabled={!edit} type="number" min="0" value={b.usulan} onChange={(e) => ubah(i, 'usulan', e.target.value)} className="w-20 text-right" /></Td>
              <Td><Input disabled={!edit} type="number" min="0" value={b.hargaSatuan} onChange={(e) => ubah(i, 'hargaSatuan', e.target.value)} className="w-32 text-right" /></Td>
              <Td><Input disabled={!edit} value={b.kodeProgram} placeholder="mis. 023.12.DL.4471.EBA" onChange={(e) => ubah(i, 'kodeProgram', e.target.value)} className="w-44" /></Td>
              <Td>{v.sesuai ? <Badge tone="teal">Sesuai</Badge> : <ul className="max-w-56 list-disc pl-4 text-xs text-rose-700">{v.catatan.map((c) => <li key={c}>{c}</li>)}</ul>}</Td>
              <Td><Keputusan k={b.keputusan} /></Td>
              <Td>{edit && <button onClick={() => setBaris(baris.filter((_, j) => j !== i))} className="text-slate-400 hover:text-rose-600" aria-label="Hapus baris"><Trash2 size={16} /></button>}</Td>
            </tr>
          )
        })}
      </Table>
    </Card>
  )
}

function TabelPemeliharaan({ baris, setBaris, edit }) {
  const { ref } = useAuth()
  const { aset } = useSatker()
  const [lihatTidak, setLihatTidak] = useState(false)
  const kandidat = aset.filter((a) => a.status !== 'dihapus').map((a) => ({ a, cek: cekObjekPemeliharaan(a, ref) }))
  const boleh = kandidat.filter((k) => k.cek.boleh)
  const tidak = kandidat.filter((k) => !k.cek.boleh)
  const dipilih = (id) => baris.find((b) => b.asetId === id)
  const toggle = (a) => (dipilih(a.id) ? setBaris(baris.filter((b) => b.asetId !== a.id)) : setBaris([...baris, { asetId: a.id, label: labelAset(a), kondisi: a.kondisi, biaya: '', uraian: '' }]))
  const ubah = (id, k, v) => setBaris(baris.map((b) => (b.asetId === id ? { ...b, [k]: v } : b)))

  return (
    <Card title="RKBMN Pemeliharaan" actions={<label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={lihatTidak} onChange={(e) => setLihatTidak(e.target.checked)} /> Tampilkan aset yang tidak dapat diusulkan</label>}>
      <p className="mb-3 text-xs text-slate-500">
        Disusun dari Daftar Barang. Objek: tanah dan/atau bangunan, alat angkutan bermotor, dan BMN lain bernilai ≥ {rupiah(ref.batasPemeliharaan)} per unit.
        Tidak dapat diusulkan untuk BMN rusak berat, dalam penggunaan sementara, dioperasikan pihak lain, atau sedang dimanfaatkan (kecuali pinjam pakai &lt; 6 bulan).
      </p>
      <Table head={['', 'Aset', 'Kondisi', { label: 'Nilai', right: true }, 'Uraian pemeliharaan', { label: 'Perkiraan biaya', right: true }, 'Keputusan']} empty={boleh.length ? null : 'Tidak ada aset yang memenuhi syarat objek pemeliharaan.'}>
        {boleh.map(({ a }) => {
          const b = dipilih(a.id)
          return (
            <tr key={a.id} className={b ? 'bg-brand-50/50' : ''}>
              <Td><input type="checkbox" disabled={!edit} checked={!!b} onChange={() => toggle(a)} aria-label="Pilih aset" /></Td>
              <Td>{labelAset(a)}</Td>
              <Td>{KONDISI[a.kondisi]}</Td>
              <Td right>{rupiah(a.nilai)}</Td>
              <Td>{b && <Input disabled={!edit} value={b.uraian} onChange={(e) => ubah(a.id, 'uraian', e.target.value)} placeholder="mis. servis berkala, cat ulang" className="w-56" />}</Td>
              <Td>{b && <Input disabled={!edit} type="number" min="0" value={b.biaya} onChange={(e) => ubah(a.id, 'biaya', e.target.value)} className="w-36 text-right" />}</Td>
              <Td><Keputusan k={b?.keputusan} /></Td>
            </tr>
          )
        })}
      </Table>
      {lihatTidak && (
        <div className="mt-5">
          <h4 className="mb-2 text-sm font-semibold text-slate-700">Tidak dapat diusulkan ({tidak.length})</h4>
          <Table head={['Aset', 'Alasan']}>
            {tidak.map(({ a, cek }) => <tr key={a.id}><Td>{labelAset(a)}</Td><Td className="text-xs text-rose-700">{cek.alasan.join('; ')}</Td></tr>)}
          </Table>
        </div>
      )}
      <Field label="" className="mt-3">
        <p className="text-sm text-slate-600">Total perkiraan biaya: <b>{rupiah(baris.reduce((s, b) => s + (Number(b.biaya) || 0), 0))}</b></p>
      </Field>
    </Card>
  )
}

/** Usulan Perubahan Hasil Penelaahan RKBMN (dalam tahun pelaksanaan anggaran). */
function Perubahan({ dok }) {
  const { isStaff, profil, ref } = useAuth()
  const { satkerId } = useSatker()
  const toast = useToast()
  const p = dok.perubahan
  const cek = bolehUsulPerubahan(dok, ref)
  const [edit, setEdit] = useState(false)
  const [baris, setBaris] = useState(p?.status === 'draft' ? p.baris : dok.baris || [])
  const [alasan, setAlasan] = useState(p?.status === 'draft' ? p.alasan || '' : '')
  const beda = bandingkanBarisRKBMN(dok.baris, baris, dok.jenis)

  async function simpan(status) {
    if (status === 'diajukan' && !alasan.trim()) return toast.galat('Tuliskan alasan perubahan.')
    if (status === 'diajukan' && !beda.length) return toast.galat('Belum ada baris yang diubah.')
    try {
      await simpanPerubahanRKBMN(satkerId, dok.id, { status, alasan, baris: baris.map(({ keputusan: _k, ...b }) => b), oleh: profil.nama, tanggal: new Date().toISOString() })
      toast.sukses(status === 'diajukan' ? 'Usulan perubahan diajukan ke Pengelola Barang.' : 'Draf usulan perubahan tersimpan.')
      if (status === 'diajukan') setEdit(false)
    } catch (e) {
      toast.galat(e)
    }
  }

  return (
    <Card title="Usulan Perubahan Hasil Penelaahan" desc={dok.revisi ? `Berlaku: revisi ke-${dok.revisi}` : 'Belum pernah direvisi'}
      actions={!isStaff && cek.boleh && !edit ? <Button variant="secondary" onClick={() => { setBaris(p?.status === 'draft' ? p.baris : dok.baris || []); setEdit(true) }}>{p?.status === 'draft' ? 'Lanjutkan draf' : 'Susun usulan perubahan'}</Button> : null}>
      {p?.status === 'diajukan' && <Alert tone="slate">Usulan perubahan ({p.alasan}) sedang ditelaah Pengelola Barang.</Alert>}
      {p?.status === 'ditolak' && !edit && <Alert tone="rose">Usulan perubahan terakhir ditolak: {p.telaah?.catatan}</Alert>}
      {p?.status === 'disetujui' && !edit && <Alert tone="teal">Perubahan terakhir disetujui ({p.telaah?.oleh}): {p.telaah?.catatan || 'tanpa catatan'}</Alert>}
      {!cek.boleh && p?.status !== 'diajukan' && <p className="text-sm text-slate-500">{cek.alasan.join('. ')}.</p>}
      {edit && (
        <div className="mt-2 space-y-4">
          <TabelJenis jenis={dok.jenis} baris={baris} setBaris={setBaris} edit />
          {beda.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
              {beda.map((d, i) => <li key={i}><Badge tone={{ tambah: 'teal', ubah: 'amber', hapus: 'rose' }[d.jenis]}>{d.jenis}</Badge> {d.teks}</li>)}
            </ul>
          )}
          <Field label="Alasan perubahan"><Textarea value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="mis. perubahan organisasi, kebijakan, atau kebutuhan mendesak" /></Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => simpan('draft')}>Simpan draf</Button>
            <Button onClick={() => simpan('diajukan')}>Ajukan ke Pengelola Barang</Button>
            <Button variant="ghost" onClick={() => setEdit(false)}>Batal</Button>
          </div>
        </div>
      )}
      {dok.riwayatRevisi?.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">Riwayat revisi: {dok.riwayatRevisi.map((x) => `ke-${x.ke} (${new Date(x.tanggal).toLocaleDateString('id-ID')})`).join(', ')}</p>
      )}
    </Card>
  )
}
