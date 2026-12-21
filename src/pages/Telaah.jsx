import { useEffect, useState } from 'react'
import { collectionGroup, onSnapshot, query, where } from 'firebase/firestore'
import { db } from '../lib/firebase.js'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useCollection } from '../lib/hooks.js'
import { putusPerubahanRKBMN, setujuiUsulan, simpanRKBMN, tolakUsulan } from '../lib/db.js'
import { bandingkanBarisRKBMN, rupiah, tanggalID, validasiBarisPengadaan } from '../lib/bmn.js'
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table, Td, Textarea } from '../components/ui.jsx'
import { useKonfirmasi, useToast } from '../components/umpan.jsx'
import { useTugasSaya } from '../lib/tugas.js'
import { STATUS_TIKET, lamaTiket } from '../lib/tiket.js'
import TiketDetail, { BadgeStatusTiket, BadgeTenggat } from '../components/TiketDetail.jsx'
import { BadgeStatusRKBMN, JejakVerifikasi, PanelPenelitian, PanelVerifikasi, RingkasBaris, TahapanRKBMN } from '../components/RKBMNBerjenjang.jsx'
import { JENIS_RKBMN, rekapKolektif, terapkanRekomendasi } from '../lib/perencanaan.js'
import { unduhHasilPenelaahan } from '../lib/cetakHP.js'
import { catatGalatKueri } from '../lib/galatKueri.js'

/** Antrean lintas satker: dokumen berstatus tertentu di sub-koleksi semua satker. */
function useAntrean(koleksi, status, field = 'status') {
  const [data, setData] = useState([])
  useEffect(
    () =>
      onSnapshot(
        query(collectionGroup(db, koleksi), Array.isArray(status) ? where(field, 'in', status) : where(field, '==', status)),
        (s) => setData(s.docs.map((d) => ({ id: d.id, satkerId: d.ref.parent.parent.id, ...d.data() }))),
        (e) => { setData([]); catatGalatKueri(`Antrean ${koleksi} ${field}`, e) },
      ),
    [koleksi, String(status), field],
  )
  return data
}

export default function Telaah() {
  const satkerList = useCollection(['satker']).data
  const rkbmn = useAntrean('rkbmn', 'diajukan')
  const usulan = useAntrean('usulan', 'diajukan')
  const perubahan = useAntrean('rkbmn', 'diajukan', 'perubahan.status')
  const berjenjang = useAntrean('rkbmn', ['verif_es1', 'verif_pb'])
  const tiket = useTugasSaya()
  const [bukaTiket, setBukaTiket] = useState(null)
  const [buka, setBuka] = useState(null) // {tipe, item}
  const nama = (id) => satkerList.find((s) => s.id === id)
  const label = (id) => { const s = nama(id); return s ? `${s.kode} · ${s.nama}` : id }

  return (
    <>
      <PageHeader title="Penelaahan & Persetujuan" desc="Anda bertindak sebagai Pengelola Barang: menelaah RKBMN yang lulus reviu APIP dan memutus usulan pengelolaan BMN dari satker mahasiswa." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={`RKBMN menunggu penelaahan (${rkbmn.length})`}>
          <Table head={['Satker', 'Dokumen', '']} empty={rkbmn.length ? null : 'Tidak ada antrean.'}>
            {rkbmn.map((r) => (
              <tr key={`${r.satkerId}-${r.id}`}>
                <Td>{label(r.satkerId)}</Td>
                <Td>{JENIS_RKBMN[r.jenis]?.grup} {JENIS_RKBMN[r.jenis]?.label} TA {r.tahun}<span className="block text-xs text-slate-500">{r.baris?.length || 0} baris · {r.penelitian?.tanggal ? 'sudah diteliti analis' : 'belum diteliti'}</span></Td>
                <Td><Button variant="secondary" onClick={() => setBuka({ tipe: 'rkbmn', item: r })}>Telaah</Button></Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title={`RKBMN dalam verifikasi berjenjang (${berjenjang.length})`} desc="Bila belum ada mahasiswa yang ditugaskan sebagai Eselon I/Pengguna Barang, dosen memverifikasi di sini.">
          <Table head={['Satker', 'Dokumen', 'Tahap', '']} empty={berjenjang.length ? null : 'Tidak ada antrean.'}>
            {berjenjang.map((r) => (
              <tr key={`${r.satkerId}-${r.id}-v`}>
                <Td>{label(r.satkerId)}</Td>
                <Td>{JENIS_RKBMN[r.jenis]?.label} TA {r.tahun}</Td>
                <Td><BadgeStatusRKBMN status={r.status} /></Td>
                <Td><Button variant="secondary" onClick={() => setBuka({ tipe: 'verifikasi', item: r })}>Verifikasi</Button></Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Kolektif label={label} nama={nama} />
        <Card title={`Usulan perubahan hasil penelaahan RKBMN (${perubahan.length})`} className="xl:col-span-2">
          <Table head={['Satker', 'Dokumen', 'Alasan', '']} empty={perubahan.length ? null : 'Tidak ada antrean.'}>
            {perubahan.map((r) => (
              <tr key={`${r.satkerId}-${r.id}-p`}>
                <Td>{label(r.satkerId)}</Td>
                <Td>RKBMN {r.jenis} TA {r.tahun}<span className="block text-xs text-slate-500">Revisi ke-{(r.revisi || 0) + 1}</span></Td>
                <Td className="max-w-md text-sm">{r.perubahan?.alasan}</Td>
                <Td><Button variant="secondary" onClick={() => setBuka({ tipe: 'perubahan', item: r })}>Telaah</Button></Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title={`Tiket usulan pengelolaan menunggu Koordinator (${tiket.length})`} desc="Disposisi ke analis, lalu putuskan setelah analisis selesai" className="xl:col-span-2">
          <Table head={['Nomor', 'Usulan', 'Status', 'Menunggu', '']} empty={tiket.length ? null : 'Tidak ada antrean.'}>
            {tiket.map((t) => (
              <tr key={`${t.satkerId}-${t.id}`}>
                <Td className="whitespace-nowrap font-mono text-xs">{t.nomor}</Td>
                <Td>{t.judul}</Td>
                <Td><BadgeStatusTiket s={t.status} /></Td>
                <Td className="whitespace-nowrap text-xs">{t.statusSejak ? lamaTiket(t.statusSejak.toMillis()) : '…'} <BadgeTenggat t={t} ringkas /></Td>
                <Td><Button variant="secondary" onClick={() => setBukaTiket(t)}>{t.status === '2.1' ? 'Disposisi' : 'Putuskan'}</Button></Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title={`Usulan lama menunggu keputusan (${usulan.length})`} desc="Diajukan sebelum sistem tiket">
          <Table head={['Satker', 'Usulan', '']} empty={usulan.length ? null : 'Tidak ada antrean.'}>
            {usulan.map((u) => (
              <tr key={`${u.satkerId}-${u.id}`}>
                <Td>{label(u.satkerId)}</Td>
                <Td>{u.namaJenis}<span className="block text-xs text-slate-500">{u.ringkasAset?.length} aset · nilai buku {rupiah(u.nilaiBuku)}</span></Td>
                <Td><Button variant="secondary" onClick={() => setBuka({ tipe: 'usulan', item: u })}>Putuskan</Button></Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
      <Modal open={!!bukaTiket} onClose={() => setBukaTiket(null)} wide title={bukaTiket ? `${bukaTiket.nomor} · ${STATUS_TIKET[bukaTiket.status]?.label}` : ''}>
        {bukaTiket && <TiketDetail satkerId={bukaTiket.satkerId} tiketId={bukaTiket.id} />}
      </Modal>
      <Modal open={!!buka} onClose={() => setBuka(null)} wide title={buka ? `${{ rkbmn: 'Penelaahan RKBMN', verifikasi: 'Verifikasi RKBMN berjenjang', perubahan: 'Usulan Perubahan Hasil Penelaahan RKBMN', usulan: 'Keputusan usulan' }[buka.tipe]} — ${label(buka.item.satkerId)}` : ''}>
        {buka?.tipe === 'verifikasi' && (
          <div className="space-y-4">
            <TahapanRKBMN status={buka.item.status} />
            <RingkasBaris dok={buka.item} />
            <JejakVerifikasi dok={buka.item} />
            <PanelVerifikasi satkerId={buka.item.satkerId} dok={buka.item} pihak={['eselon1', 'pengguna_barang']} />
          </div>
        )}
        {buka?.tipe === 'rkbmn' && <PanelRKBMN r={buka.item} satker={nama(buka.item.satkerId)} selesai={() => setBuka(null)} />}
        {buka?.tipe === 'perubahan' && <PanelPerubahan r={buka.item} selesai={() => setBuka(null)} />}
        {buka?.tipe === 'usulan' && <PanelUsulan u={buka.item} satker={nama(buka.item.satkerId)} selesai={() => setBuka(null)} />}
      </Modal>
    </>
  )
}

/** Penelaahan kolektif: semua RKBMN/RP3BMN satu tahun & jenis ditelaah bersama, dengan rekap dan cetakan kolektif. */
function Kolektif({ label, nama }) {
  const { profil } = useAuth()
  const toast = useToast()
  const semua = useAntrean('rkbmn', ['diajukan', 'disetujui'])
  const grup = [...new Set(semua.map((d) => `${d.tahun}|${d.jenis}`))].sort().reverse()
  const [pilih, setPilih] = useState('')
  const aktif = pilih || grup[0] || ''
  const [tahun, jenis] = aktif.split('|')
  const daftar = semua.filter((d) => `${d.tahun}|${d.jenis}` === aktif).sort((a, b) => label(a.satkerId).localeCompare(label(b.satkerId)))
  const rk = rekapKolektif(daftar)
  return (
    <Card title="Penelaahan kolektif" desc="Rekap seluruh satker untuk satu tahun anggaran dan jenis rencana (menunggu telaah dan sudah ditetapkan)." className="xl:col-span-2"
      actions={grup.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Select value={aktif} onChange={(e) => setPilih(e.target.value)} options={grup.map((g) => { const [t, j] = g.split('|'); return { value: g, label: `${JENIS_RKBMN[j]?.label || j} TA ${t}` } })} className="w-56" />
          <Button variant="secondary" disabled={!daftar.length} onClick={() => unduhHasilPenelaahan(daftar.map((d) => ({ satker: nama(d.satkerId), dok: d })), { tahun, jenis, penelaah: profil.nama }).catch((e) => toast.galat(e))}>Cetak HP kolektif</Button>
        </div>
      )}>
      <Table head={['Satker', 'Status', 'Penelitian', { label: 'Baris', right: true }, { label: 'Nilai usulan', right: true }, { label: 'Nilai disetujui', right: true }]}
        empty={daftar.length ? null : 'Belum ada RKBMN yang sampai ke Pengelola Barang.'}
        footer={daftar.length ? <tr><Td colSpan={3}>Jumlah ({rk.diteliti}/{daftar.length} diteliti)</Td><Td right>{rk.total.baris}</Td><Td right>{rupiah(rk.total.usulan)}</Td><Td right>{rupiah(rk.total.disetujui)}</Td></tr> : null}>
        {rk.rows.map((r) => (
          <tr key={r.satkerId}>
            <Td>{label(r.satkerId)}</Td>
            <Td><BadgeStatusRKBMN status={r.status} /></Td>
            <Td>{r.diteliti ? <Badge tone="teal">Diteliti</Badge> : <Badge>Belum</Badge>}</Td>
            <Td right>{r.jumlahBaris}</Td>
            <Td right>{rupiah(r.nilaiUsulan)}</Td>
            <Td right>{r.status === 'disetujui' ? rupiah(r.nilaiDisetujui) : '—'}</Td>
          </tr>
        ))}
      </Table>
    </Card>
  )
}

function PanelRKBMN({ r, satker, selesai }) {
  const { profil } = useAuth()
  const [baris, setBaris] = useState(() => terapkanRekomendasi(r.baris || [], r.penelitian?.rekomendasi))
  const [catatan, setCatatan] = useState('')
  const rp3 = r.jenis !== 'pengadaan'
  const bentuk = JENIS_RKBMN[r.jenis]?.bentuk || {}
  const [err, setErr] = useState('')
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const ubah = (i, k) => setBaris(baris.map((b, j) => (j === i ? { ...b, keputusan: { ...(b.keputusan || {}), ...k } } : b)))
  const now = () => new Date().toISOString()
  const riwayat = (status, cat) => [...(r.riwayat || []), { status, oleh: profil.nama, waktu: now(), catatan: cat }]

  async function putus(status) {
    setErr('')
    if (status === 'disetujui' && baris.some((b) => !b.keputusan?.status)) return setErr('Beri keputusan untuk setiap baris.')
    if (status === 'dikembalikan' && !catatan) return setErr('Tuliskan catatan pengembalian.')
    const setuju = status === 'disetujui'
    if (!(await konfirmasi({
      judul: setuju ? 'Tetapkan Hasil Penelaahan RKBMN?' : 'Kembalikan RKBMN untuk direvisi?',
      pesan: setuju ? 'Dokumen ditandatangani Pengguna dan Pengelola Barang (simulasi) dan menjadi dasar usulan anggaran.' : 'Satker akan merevisi RKBMN sesuai catatan Anda.',
      ya: setuju ? 'Tetapkan' : 'Kembalikan',
    }))) return
    await simpanRKBMN(r.satkerId, r.id, {
      baris,
      status,
      telaah: { catatan, oleh: profil.nama, tanggal: now() },
      riwayat: riwayat(status, catatan),
      ...(status === 'disetujui'
        ? { tandaTangan: [
            { peran: 'Pengguna Barang (simulasi)', nama: `Penanggung jawab ${satker?.nama || 'satker'}`, tanggal: now() },
            { peran: 'Pengelola Barang (simulasi)', nama: profil.nama, tanggal: now() },
          ] }
        : {}),
    })
    toast.sukses(setuju ? 'Hasil Penelaahan RKBMN ditetapkan.' : 'RKBMN dikembalikan ke satker.')
    selesai()
  }

  return (
    <div className="space-y-4">
      <TahapanRKBMN status={r.status} />
      <JejakVerifikasi dok={r} />
      {r.penelitian?.tanggal
        ? <details className="rounded-xl bg-slate-50 p-3"><summary className="cursor-pointer text-sm font-medium text-slate-700">Kertas kerja penelitian analis KPKNL{r.penelitian.kekurangan?.length ? ` · ${r.penelitian.kekurangan.length} butir belum terpenuhi` : ''}</summary><div className="mt-3"><PanelPenelitian satkerId={r.satkerId} dok={r} ubah={false} /></div></details>
        : <Alert>Belum diteliti analis KPKNL. Anda tetap dapat menelaah langsung.</Alert>}
      {Object.keys(r.penelitian?.rekomendasi || {}).length > 0 && <p className="text-xs text-slate-500">Keputusan baris yang kosong diisi awal dari rekomendasi analis; ubah bila perlu.</p>}
      <Table head={!rp3 ? ['Uraian', { label: 'Kebutuhan', right: true }, { label: 'Tersedia', right: true }, { label: 'Usulan', right: true }, 'Validasi', 'Keputusan'] : ['Aset', 'Uraian', { label: JENIS_RKBMN[r.jenis]?.kolomNilai || 'Nilai', right: true }, 'Keputusan']}>
        {baris.map((b, i) => (
          <tr key={b.id || b.asetId}>
            {!rp3 ? (
              <>
                <Td>{b.uraian}<span className="block text-xs text-slate-500">{b.kodeProgram}</span></Td>
                <Td right>{b.kebutuhanSBSK}</Td>
                <Td right>{b.tersedia}</Td>
                <Td right>{b.usulan}</Td>
                <Td>{validasiBarisPengadaan(b).sesuai ? <Badge tone="teal">Sesuai</Badge> : <span className="text-xs text-rose-700">{validasiBarisPengadaan(b).catatan.join('; ')}</span>}</Td>
              </>
            ) : (
              <>
                <Td className="text-xs">{b.label}</Td>
                <Td className="max-w-xs whitespace-normal">{b.bentuk && <Badge tone="blue">{bentuk[b.bentuk] || b.bentuk}</Badge>} {b.uraian}</Td>
                <Td right>{rupiah(b.biaya)}</Td>
              </>
            )}
            <Td>
              <div className="flex flex-col gap-1">
                <Select value={b.keputusan?.status || ''} onChange={(e) => ubah(i, { status: e.target.value })} placeholder="—" options={[{ value: 'setuju', label: 'Setuju' }, { value: 'ubah', label: 'Setuju dengan perubahan' }, { value: 'tolak', label: 'Tolak' }]} className="w-48" />
                {b.keputusan?.status === 'ubah' && <Input type="number" min="0" placeholder={!rp3 ? 'jumlah disetujui' : 'nilai disetujui'} value={b.keputusan?.jumlah || ''} onChange={(e) => ubah(i, { jumlah: e.target.value })} className="w-48" />}
                <Input placeholder="catatan" value={b.keputusan?.catatan || ''} onChange={(e) => ubah(i, { catatan: e.target.value })} className="w-48" />
              </div>
            </Td>
          </tr>
        ))}
      </Table>
      <Field label="Catatan penelaahan"><Textarea value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex gap-2">
        <Button onClick={() => putus('disetujui')}>Terbitkan Hasil Penelaahan</Button>
        <Button variant="secondary" onClick={() => putus('dikembalikan')}>Kembalikan untuk revisi</Button>
      </div>
    </div>
  )
}

function PanelUsulan({ u, satker, selesai }) {
  const { user, ref } = useAuth()
  const { aset, satkerId } = useSatker()
  const tahun = new Date().getFullYear()
  const [nomorSK, setNomorSK] = useState(`SK-SIM/${satker?.kode || 'SATKER'}/${u.id.slice(0, 4).toUpperCase()}/${tahun}`)
  const [catatan, setCatatan] = useState('')
  const [err, setErr] = useState('')
  const [proses, setProses] = useState(false)
  const asetSatkerAktif = satkerId === u.satkerId
  const toast = useToast()
  const konfirmasi = useKonfirmasi()

  async function setujui() {
    setErr('')
    if (!(await konfirmasi({
      judul: `Setujui usulan ${u.namaJenis}?`,
      pesan: <>SK <b>{nomorSK}</b> terbit dan konsekuensinya langsung dibukukan pada {u.asetIds?.length || 0} aset satker. Transaksi yang dibukukan tidak dapat dibatalkan.</>,
      ya: 'Setujui & bukukan',
    }))) return
    setProses(true)
    try {
      await setujuiUsulan({ satkerId: u.satkerId, usulan: u, nomorSK, catatan, uid: user.uid, ref })
      toast.sukses(`Usulan ${u.namaJenis} disetujui (${nomorSK}).`)
      selesai()
    } catch (e) {
      setErr(e.message)
    } finally {
      setProses(false)
    }
  }

  return (
    <div className="space-y-4 text-sm">
      <dl className="grid grid-cols-2 gap-3">
        <div><dt className="text-xs text-slate-500">Jenis</dt><dd className="font-medium">{u.namaJenis}</dd></div>
        <div><dt className="text-xs text-slate-500">Diajukan</dt><dd>{u.createdAt ? tanggalID(u.createdAt.toDate()) : '—'}</dd></div>
        {u.mitra && <div><dt className="text-xs text-slate-500">Mitra / penerima</dt><dd>{u.mitra}</dd></div>}
        {u.durasiBulan && <div><dt className="text-xs text-slate-500">Jangka waktu</dt><dd>{u.durasiBulan} bulan</dd></div>}
        {u.nilaiSewa && <div><dt className="text-xs text-slate-500">Nilai sewa</dt><dd>{rupiah(u.nilaiSewa)}</dd></div>}
        <div><dt className="text-xs text-slate-500">Nilai buku aset</dt><dd>{rupiah(u.nilaiBuku)}</dd></div>
      </dl>
      <div><p className="text-xs text-slate-500">Aset</p>{(u.ringkasAset || []).map((a) => <p key={a}>{a}</p>)}</div>
      {asetSatkerAktif && (u.asetIds || []).some((id) => aset.find((a) => a.id === id)?.status === 'dihapus') && <Alert tone="rose">Sebagian aset sudah dihapuskan.</Alert>}
      <div><p className="text-xs text-slate-500">Alasan</p><p>{u.alasan}</p></div>
      {u.dokumenPendukung && <div><p className="text-xs text-slate-500">Dokumen pendukung</p><p>{u.dokumenPendukung}</p></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nomor surat keputusan (simulasi)"><Input value={nomorSK} onChange={(e) => setNomorSK(e.target.value)} /></Field>
        <Field label="Catatan"><Input value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
      </div>
      <Alert tone="slate">Persetujuan akan otomatis membukukan transaksi (untuk pemindahtanganan/penghapusan) atau mengubah status penggunaan aset (untuk penggunaan/pemanfaatan).</Alert>
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex gap-2">
        <Button onClick={setujui} disabled={proses || !nomorSK}>{proses ? 'Memproses…' : 'Setujui'}</Button>
        <Button variant="danger" onClick={async () => {
          if (!catatan) return setErr('Isi catatan alasan penolakan.')
          if (!(await konfirmasi({ judul: `Tolak usulan ${u.namaJenis}?`, pesan: 'Keputusan penolakan dikirim ke satker beserta catatan Anda.', ya: 'Tolak usulan', bahaya: true }))) return
          await tolakUsulan({ satkerId: u.satkerId, usulanId: u.id, catatan, uid: user.uid })
          toast.info('Usulan ditolak.')
          selesai()
        }}>Tolak</Button>
      </div>
    </div>
  )
}

function PanelPerubahan({ r, selesai }) {
  const { profil } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const [catatan, setCatatan] = useState('')
  const [err, setErr] = useState('')
  const p = r.perubahan || {}
  const beda = bandingkanBarisRKBMN(r.baris, p.baris, r.jenis)
  const warna = { tambah: 'text-brand-700', ubah: 'text-amber-700', hapus: 'text-rose-700' }

  async function putus(setuju) {
    setErr('')
    if (!setuju && !catatan) return setErr('Tuliskan alasan penolakan.')
    if (!(await konfirmasi({
      judul: setuju ? 'Setujui usulan perubahan?' : 'Tolak usulan perubahan?',
      pesan: setuju ? `Baris RKBMN diganti sesuai usulan dan menjadi revisi ke-${(r.revisi || 0) + 1}. Baris sebelumnya tetap tersimpan di riwayat revisi.` : 'Hasil Penelaahan yang berlaku tidak berubah.',
      ya: setuju ? 'Setujui perubahan' : 'Tolak', bahaya: !setuju,
    }))) return
    await putusPerubahanRKBMN({ satkerId: r.satkerId, dok: r, setuju, baris: (p.baris || []).map((b) => ({ ...b, keputusan: b.keputusan || { status: 'setuju' } })), catatan, oleh: profil.nama })
    toast.sukses(setuju ? 'Perubahan Hasil Penelaahan RKBMN ditetapkan.' : 'Usulan perubahan ditolak.')
    selesai()
  }

  return (
    <div className="space-y-4">
      <Alert tone="slate"><b>Alasan perubahan:</b> {p.alasan || '—'}</Alert>
      <div>
        <p className="mb-2 text-sm font-medium text-slate-700">Perubahan yang diusulkan</p>
        {beda.length ? (
          <ul className="space-y-1 text-sm">
            {beda.map((d, i) => <li key={i} className={warna[d.jenis]}><Badge tone={{ tambah: 'teal', ubah: 'amber', hapus: 'rose' }[d.jenis]}>{d.jenis}</Badge> {d.teks}</li>)}
          </ul>
        ) : <p className="text-sm text-slate-500">Tidak ada perbedaan baris.</p>}
      </div>
      <Field label="Catatan penelaahan"><Textarea value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
      {err && <Alert tone="rose">{err}</Alert>}
      <div className="flex gap-2">
        <Button onClick={() => putus(true)}>Setujui perubahan</Button>
        <Button variant="danger" onClick={() => putus(false)}>Tolak</Button>
      </div>
    </div>
  )
}
