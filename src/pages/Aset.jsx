import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSatker } from '../lib/satker.jsx'
import { ubahAtributAset } from '../lib/db.js'
import { cariKode, golonganDari, GOLONGAN } from '../data/kodeBarang.js'
import { KIB } from '../data/kib.js'
import { KONDISI, STATUS_ASET, STATUS_PENGGUNAAN, akunAset, hitungPenyusutan, rupiah, tanggalID } from '../lib/bmn.js'
import PerluSatker from '../components/PerluSatker.jsx'
import { Alert, Badge, Button, Card, Field, Input, Kosong, Modal, PageHeader, Paging, Select, Table, Tabs, Td, TombolEkspor, usePaging } from '../components/ui.jsx'
import { ImageIcon, Printer, QrCode } from 'lucide-react'
import { useToast } from '../components/umpan.jsx'
import Lampiran from '../components/Lampiran.jsx'
import { BadgeStatusTiket } from '../components/TiketDetail.jsx'
import { useCollection } from '../lib/hooks.js'
import { JENIS_USULAN } from '../lib/bmn.js'
import { statusJangkaWaktu } from '../lib/pengelolaan.js'
import { where } from 'firebase/firestore'

export const toneKondisi = { B: 'teal', RR: 'amber', RB: 'rose' }
export const toneStatus = { aktif: 'teal', rusak_berat: 'rose', hilang: 'rose', dihentikan: 'amber', dihapus: 'slate' }
export const labelAset = (a) => `${a.kodeBarang} · NUP ${a.nup} · ${a.namaBarang}${a.merk ? ` (${a.merk})` : ''}`

export default function Aset() {
  return (
    <>
      <PageHeader
        title="Daftar Aset & KIB"
        desc="Daftar Barang Kuasa Pengguna. Nilai, kondisi, dan status hanya berubah melalui transaksi agar jejak pembukuan utuh."
        actions={<Link to="/transaksi"><Button>Catat perolehan</Button></Link>}
      />
      <PerluSatker><DaftarAset /></PerluSatker>
    </>
  )
}

function DaftarAset() {
  const { aset, satker } = useSatker()
  const toast = useToast()
  const [cari, setCari] = useState('')
  const [gol, setGol] = useState('')
  const [status, setStatus] = useState('aktif')
  const [pilih, setPilih] = useState(null)

  const list = useMemo(() => {
    const q = cari.toLowerCase()
    return aset
      .filter((a) => (!gol || golonganDari(a.kodeBarang) === gol) && (!status || a.status === status))
      .filter((a) => !q || `${a.kodeBarang} ${a.namaBarang} ${a.merk} ${a.lokasiRuang}`.toLowerCase().includes(q))
      .sort((a, b) => a.kodeBarang.localeCompare(b.kodeBarang) || a.nup - b.nup)
  }, [aset, cari, gol, status])

  const terpilih = pilih ? aset.find((a) => a.id === pilih) : null
  const paging = usePaging(list, 25)
  const ekspor = () => ({
    judul: 'Daftar Aset', sheet: 'Aset', subjudul: [`Per ${tanggalID(new Date())}`],
    kolom: [{ label: 'Kode barang' }, { label: 'NUP', tipe: 'angka' }, { label: 'Nama barang' }, { label: 'Merk/tipe' }, { label: 'Lokasi' }, { label: 'Kondisi' }, { label: 'Status' }, { label: 'Buku' }, { label: 'Tgl perolehan' }, { label: 'Nilai', tipe: 'uang' }],
    baris: list.map((a) => [a.kodeBarang, a.nup, a.namaBarang, a.merk, a.lokasiRuang, KONDISI[a.kondisi], STATUS_ASET[a.status], a.bersejarah ? 'Bersejarah' : a.intrakomptabel ? 'Intrakomptabel' : 'Ekstrakomptabel', tanggalID(a.tglPerolehan), a.nilai]),
    total: ['Jumlah', '', '', '', '', '', '', '', '', list.reduce((s, a) => s + a.nilai, 0)],
  })

  return (
    <Card
      title={`${list.length} aset`}
      actions={
        <>
          <Input placeholder="Cari kode, nama, merk, ruang…" value={cari} onChange={(e) => setCari(e.target.value)} className="w-full sm:w-56" />
          <Select value={gol} onChange={(e) => setGol(e.target.value)} placeholder="Semua golongan" options={Object.entries(GOLONGAN).map(([value, label]) => ({ value, label }))} className="w-full sm:w-48" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Semua status" options={Object.entries(STATUS_ASET).map(([value, label]) => ({ value, label }))} className="w-full sm:w-52" />
          <TombolEkspor nama="Daftar Aset" laporan={ekspor} />
          <Button size="sm" variant="secondary" disabled={!list.length} title="Label NUP ber-QR untuk aset sesuai filter" onClick={async () => { try { await (await import('../lib/cetakKIB.js')).unduhLabel(list, satker) } catch (e) { toast.galat(e) } }}><QrCode size={14} /> Label NUP</Button>
        </>
      }
    >
      <Table head={['Kode barang', 'NUP', 'Nama / merk', 'Lokasi', 'Kondisi', 'Status', 'Buku', { label: 'Nilai', right: true }]} empty={list.length ? null : 'Tidak ada aset sesuai filter.'}>
        {paging.isi.map((a) => (
          <tr key={a.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setPilih(a.id)}>
            <Td className="font-mono text-xs">{a.kodeBarang}</Td>
            <Td>{a.nup}</Td>
            <Td><div className="flex items-center gap-2.5"><FotoAset aset={a} /><div><span className="font-medium text-slate-800">{a.namaBarang}</span>{a.merk && <span className="block text-xs text-slate-500">{a.merk}</span>}</div></div></Td>
            <Td>{a.lokasiRuang || <span className="text-amber-700">belum diisi</span>}</Td>
            <Td><Badge tone={toneKondisi[a.kondisi]}>{KONDISI[a.kondisi]}</Badge></Td>
            <Td><Badge tone={toneStatus[a.status]}>{STATUS_ASET[a.status]}</Badge></Td>
            <Td className="text-xs">{a.bersejarah ? 'Bersejarah' : a.intrakomptabel ? 'Intrakomptabel' : 'Ekstrakomptabel'}</Td>
            <Td right>{rupiah(a.nilai)}</Td>
          </tr>
        ))}
      </Table>
      <Paging {...paging} />
      <Modal open={!!terpilih} onClose={() => setPilih(null)} title={terpilih ? labelAset(terpilih) : ''} wide>
        {terpilih && <DetailAset aset={terpilih} />}
      </Modal>
    </Card>
  )
}

function DetailAset({ aset }) {
  const { satkerId, satker, transaksi } = useSatker()
  const kode = cariKode(aset.kodeBarang)
  const kib = kode?.kib && KIB[kode.kib]
  const [tab, setTab] = useState('info')
  const [f, setF] = useState({
    merk: aset.merk || '',
    lokasiRuang: aset.lokasiRuang || '',
    statusPenggunaan: aset.statusPenggunaan || 'digunakan_sendiri',
    kib: aset.kib || {},
  })
  const [pesan, setPesan] = useState('')
  const [cetak, setCetak] = useState(false)
  const toast = useToast()
  const susut = hitungPenyusutan(aset, new Date())
  const riwayat = transaksi.filter((t) => t.asetId === aset.id)
  const bisaEdit = aset.status !== 'dihapus'

  async function simpan() {
    setPesan('')
    try {
      await ubahAtributAset(satkerId, aset.id, f)
      toast.sukses('Atribut aset tersimpan.')
    } catch (e) {
      setPesan(e.message)
    }
  }
  async function fotoUtama(l) {
    try {
      if (!l) { await ubahAtributAset(satkerId, aset.id, { foto: null }); return }
      const { ambilLampiran } = await import('../lib/db.js')
      const { base64KeBlob, buatThumbnail } = await import('../lib/lampiran.js')
      const thumb = await buatThumbnail(base64KeBlob(await ambilLampiran(satkerId, l), l.tipe))
      await ubahAtributAset(satkerId, aset.id, { foto: { lampiranId: l.id, thumb } })
      toast.sukses('Foto utama diperbarui.')
    } catch (e) { toast.galat(e) }
  }
  async function jalankanCetak(jenis) {
    setCetak(true)
    try {
      const m = await import('../lib/cetakKIB.js')
      if (jenis === 'kib') await m.unduhKIB(aset, satker, { foto: aset.foto?.thumb || null })
      else await m.unduhLabel([aset], satker)
    } catch (e) { toast.galat(e) } finally { setCetak(false) }
  }
  const tombolSimpan = bisaEdit && (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={simpan}>Simpan atribut</Button>
      {pesan && <span className="text-sm text-slate-600">{pesan}</span>}
    </div>
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-4">
        <FotoAset aset={aset} besar />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={toneKondisi[aset.kondisi]}>{KONDISI[aset.kondisi]}</Badge>
            <Badge tone={toneStatus[aset.status]}>{STATUS_ASET[aset.status]}</Badge>
            <Badge tone="slate">{STATUS_PENGGUNAAN[aset.statusPenggunaan] || 'Digunakan sendiri'}</Badge>
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{rupiah(aset.nilai)}</p>
          <p className="text-xs text-slate-500">Nilai buku {rupiah(susut.nilaiBuku)} · {aset.lokasiRuang || 'lokasi belum diisi'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={cetak} onClick={() => jalankanCetak('kib')}><Printer size={14} /> Cetak KIB</Button>
          <Button size="sm" variant="secondary" disabled={cetak} onClick={() => jalankanCetak('label')}><QrCode size={14} /> Label NUP</Button>
          {bisaEdit && <Link to={`/transaksi?aset=${aset.id}`}><Button size="sm" variant="secondary">Catat transaksi</Button></Link>}
        </div>
      </div>

      <Tabs value={tab} onChange={setTab} items={[['info', 'Info'], ['kib', 'KIB'], ['mutasi', `Mutasi (${riwayat.length})`], ['lampiran', 'Lampiran'], ['penggunaan', 'Penggunaan/Pemanfaatan'], ['tiket', 'Tiket']]} />

      {tab === 'info' && (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            <Info k="Akun" v={akunAset(aset)} />
            <Info k="Tanggal perolehan" v={tanggalID(aset.tglPerolehan)} />
            <Info k="Asal perolehan" v={aset.asalPerolehan} />
            <Info k="Kondisi" v={KONDISI[aset.kondisi]} />
            <Info k="Nilai perolehan" v={rupiah(aset.nilai)} />
            <Info k="Akumulasi penyusutan" v={rupiah(susut.akumulasi)} />
            <Info k="Nilai buku" v={rupiah(susut.nilaiBuku)} />
            <Info k="Masa manfaat" v={aset.masaManfaat ? `${aset.masaManfaat} tahun (${susut.semester} smt berjalan)` : 'Tidak disusutkan'} />
          </dl>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Merk / tipe"><Input value={f.merk} disabled={!bisaEdit} onChange={(e) => setF({ ...f, merk: e.target.value })} /></Field>
            <Field label="Lokasi ruangan (DBR)"><Input value={f.lokasiRuang} disabled={!bisaEdit} onChange={(e) => setF({ ...f, lokasiRuang: e.target.value })} /></Field>
          </div>
          {tombolSimpan}
          {aset.kondisi === 'RB' && aset.status === 'aktif' && (
            <Alert>Aset rusak berat masih tercatat aktif di neraca. Ajukan usulan penghapusan/pemindahtanganan, lalu reklasifikasi ke Daftar Barang Rusak Berat.</Alert>
          )}
        </div>
      )}

      {tab === 'kib' && (kib ? (
        <div className="space-y-4">
          <h4 className="text-sm font-semibold text-slate-700">{kib.nama}</h4>
          <div className="grid gap-3 sm:grid-cols-3">
            {kib.field.map((fl) => (
              <Field key={fl.k} label={fl.l}>
                <Input type={fl.t || 'text'} disabled={!bisaEdit} value={f.kib[fl.k] ?? ''} onChange={(e) => setF({ ...f, kib: { ...f.kib, [fl.k]: e.target.value } })} />
              </Field>
            ))}
          </div>
          {tombolSimpan}
        </div>
      ) : <Kosong>Kode barang ini tidak memiliki KIB khusus. Identitas umum tercetak lewat tombol Cetak KIB.</Kosong>)}

      {tab === 'mutasi' && (
        <Table head={['Tanggal', 'Transaksi', 'Dokumen sumber', { label: 'Nilai', right: true }]} empty={riwayat.length ? null : 'Belum ada transaksi.'}>
          {riwayat.map((t) => (
            <tr key={t.id}>
              <Td>{tanggalID(t.tanggal)}</Td>
              <Td>{t.namaJenis}{t.keterangan && <span className="block text-xs text-slate-500">{t.keterangan}</span>}</Td>
              <Td className="text-xs">{t.dokumen?.jenis} {t.dokumen?.nomor}</Td>
              <Td right>{rupiah(t.nilai)}</Td>
            </tr>
          ))}
        </Table>
      )}

      {tab === 'lampiran' && (
        <div className="space-y-2">
          <Lampiran induk={{ tipe: 'aset', id: aset.id }} bolehUnggah={bisaEdit} fotoUtamaId={aset.foto?.lampiranId} onFotoUtama={fotoUtama} />
          <p className="text-xs text-slate-500">Tekan ikon bintang pada foto untuk menjadikannya foto utama di Daftar Aset.</p>
        </div>
      )}

      {tab === 'penggunaan' && (
        <div className="space-y-4">
          <Field label="Status penggunaan" hint={aset.pemanfaatan ? `Pemanfaatan: ${aset.pemanfaatan.jenis}, ${aset.pemanfaatan.durasiBulan} bln, SK ${aset.pemanfaatan.nomorSK || '-'}` : null}>
            <Select value={f.statusPenggunaan} disabled={!bisaEdit} onChange={(e) => setF({ ...f, statusPenggunaan: e.target.value })} options={Object.entries(STATUS_PENGGUNAAN).map(([value, label]) => ({ value, label }))} />
          </Field>
          {tombolSimpan}
          <SKAset satkerId={satkerId} asetId={aset.id} />
        </div>
      )}

      {tab === 'tiket' && <TiketAset satkerId={satkerId} asetId={aset.id} />}
    </div>
  )
}

/** Foto utama (thumbnail) aset, atau ikon pengganti. */
export function FotoAset({ aset, besar = false }) {
  const ukuran = besar ? 'h-20 w-20 rounded-xl' : 'h-9 w-9 rounded-lg'
  return aset.foto?.thumb
    ? <img src={aset.foto.thumb} alt={`Foto ${aset.namaBarang}`} className={`${ukuran} shrink-0 object-cover ring-1 ring-slate-900/10`} loading="lazy" />
    : <span className={`${ukuran} grid shrink-0 place-items-center bg-slate-100 text-slate-400`}><ImageIcon size={besar ? 26 : 16} /></span>
}

const Info = ({ k, v }) => (
  <div>
    <dt className="text-xs text-slate-500">{k}</dt>
    <dd className="font-medium text-slate-800">{v || '—'}</dd>
  </div>
)

/** Tiket pengelolaan (aktif & selesai) yang memuat aset ini. */
function TiketAset({ satkerId, asetId }) {
  const tiket = useCollection(['satker', satkerId, 'tiket'], [where('asetIds', 'array-contains', asetId)], [asetId]).data
  return (
    <Table head={['Nomor', 'Jenis', 'Status']} empty={tiket.length ? null : 'Belum ada tiket untuk aset ini.'}>
      {tiket.map((t) => (
        <tr key={t.id}>
          <Td className="font-mono text-xs">{t.nomor}</Td>
          <Td>{JENIS_USULAN[t.jenis]?.nama || t.jenis}</Td>
          <Td><BadgeStatusTiket s={t.status} /></Td>
        </tr>
      ))}
    </Table>
  )
}

/** Surat Keputusan penggunaan/pemanfaatan/pemindahtanganan yang memuat aset ini. */
function SKAset({ satkerId, asetId }) {
  const sk = useCollection(['satker', satkerId, 'sk'], [where('asetIds', 'array-contains', asetId)], [asetId]).data
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-slate-700">Surat Keputusan ({sk.length})</h4>
      <Table head={['Nomor SK', 'Jenis', 'Jangka waktu']} empty={sk.length ? null : 'Belum ada SK.'}>
        {sk.map((x) => {
          const jw = statusJangkaWaktu(x.jangkaWaktu)
          return (
            <tr key={x.id}>
              <Td><span className="block text-sm">{x.nomor}</span><span className="text-xs text-slate-500">{tanggalID(x.tanggal)}{x.lama ? ' · SK lama' : ''}</span></Td>
              <Td>{x.namaJenis}</Td>
              <Td className="text-xs">{jw ? <Badge tone={jw.tone}>{jw.label}</Badge> : '—'}</Td>
            </tr>
          )
        })}
      </Table>
    </div>
  )
}
