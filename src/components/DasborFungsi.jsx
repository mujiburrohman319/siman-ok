// Dashboard per fungsi (satker aktif) dan rekapitulasi per tingkat (dosen: satker → Pengguna Barang/kelas).
// Perhitungan murni di src/lib/dasbor.js.
import { useEffect, useMemo, useState } from 'react'
import { collection, getDocs } from 'firebase/firestore'
import { Banknote, Boxes, HandCoins, Layers, RefreshCw, ShieldCheck, Trash2, Wrench } from 'lucide-react'
import { db } from '../lib/firebase.js'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useCollection } from '../lib/hooks.js'
import { JENIS_USULAN, rupiah, tahunAnggaranAktif } from '../lib/bmn.js'
import { INDIKATOR_REKAP, rekapTingkat, ringkasSatker } from '../lib/dasbor.js'
import { STATUS_RKBMN } from '../lib/perencanaan.js'
import { Badge, Button, Card, Field, Select, Stat, Table, Td, TombolEkspor } from './ui.jsx'
import { useToast } from './umpan.jsx'

const Batang = ({ persen, tone = 'bg-brand-500' }) => (
  <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, persen || 0))}%` }} /></div>
)
const warnaPersen = (p) => (p == null ? 'bg-slate-300' : p >= 80 ? 'bg-brand-500' : p >= 50 ? 'bg-amber-400' : 'bg-rose-500')

export function PanelFungsi({ tab }) {
  const { ref } = useAuth()
  const { satkerId, aset, transaksi } = useSatker()
  const pnbp = useCollection(['satker', satkerId, 'pnbp'], [], [satkerId]).data
  const rkbmn = useCollection(['satker', satkerId, 'rkbmn'], [], [satkerId]).data
  const tahun = tahunAnggaranAktif(ref) + 1
  const r = useMemo(() => ringkasSatker({ aset, transaksi, pnbp, rkbmn, ref, tahun }), [aset, transaksi, pnbp, rkbmn, ref, tahun])

  if (tab === 'penatausahaan') {
    const p = r.penatausahaan
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Stat icon={Boxes} label="NUP dikuasai" value={p.nup} sub={`${p.intra} intra · ${p.ekstra} ekstrakomptabel`} />
          <Stat icon={Banknote} tone="blue" label="Nilai perolehan" value={rupiah(p.nilai)} sub="Intrakomptabel" />
          <Stat icon={Layers} tone="violet" label="Nilai buku" value={rupiah(p.nilaiBuku)} sub={`Akumulasi penyusutan ${rupiah(p.susut)}`} />
          <Stat icon={RefreshCw} tone="amber" label="Transaksi bulan ini" value={p.trxBulanIni} sub={`${p.trxTotal} transaksi dibukukan`} />
        </div>
        <div className="grid gap-5 lg:grid-cols-3">
          <Card title="Komposisi per golongan" className="lg:col-span-2">
            <Table head={['Golongan', { label: 'NUP', right: true }, { label: 'Nilai perolehan', right: true }]}>
              {p.perGolongan.map((g) => <tr key={g.golongan}><Td>{g.golongan} · {g.label}</Td><Td right>{g.jumlah}</Td><Td right>{rupiah(g.nilai)}</Td></tr>)}
            </Table>
          </Card>
          <Card title="Kondisi BMN">
            {[['B', 'Baik', 'bg-brand-500'], ['RR', 'Rusak ringan', 'bg-amber-400'], ['RB', 'Rusak berat', 'bg-rose-500']].map(([k, l, w]) => (
              <div key={k} className="mb-3 flex items-center justify-between gap-3 text-sm"><span className="w-28">{l}</span><Batang persen={p.nup ? (p.kondisi[k] / p.nup) * 100 : 0} tone={w} /><span className="w-8 text-right tabular-nums">{p.kondisi[k] || 0}</span></div>
            ))}
          </Card>
        </div>
      </div>
    )
  }
  if (tab === 'pengamanan') {
    const p = r.pengamanan
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          <Stat icon={ShieldCheck} label="Skor pengamanan" value={p.skor == null ? '—' : `${p.skor}/100`} sub="Rata-rata kelengkapan butir yang relevan" />
          <Stat icon={Trash2} tone="amber" label="Daftar Barang Hilang" value={p.hilang} sub="Perlu tindak lanjut TGR/penghapusan" />
        </div>
        <Card title="Pengamanan administrasi, fisik, dan hukum" desc="Persentase BMN aktif yang memenuhi tiap butir pengamanan.">
          <Table head={['Aspek', 'Butir', { label: 'Memenuhi', right: true }, 'Capaian']}>
            {p.butir.map((b) => (
              <tr key={b.id}>
                <Td><Badge tone={{ Administrasi: 'blue', Fisik: 'violet', Hukum: 'teal' }[b.aspek]}>{b.aspek}</Badge></Td>
                <Td>{b.label}</Td>
                <Td right>{b.ada}/{b.dari}</Td>
                <Td><div className="flex items-center gap-2"><Batang persen={b.persen} tone={warnaPersen(b.persen)} /><span className="text-xs tabular-nums text-slate-600">{b.persen == null ? 'tidak ada objek' : `${b.persen}%`}</span></div></Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    )
  }
  if (tab === 'pemeliharaan') {
    const p = r.pemeliharaan
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat icon={Wrench} label="Objek pemeliharaan" value={p.objek} sub={`${p.rusakRinganObjek} di antaranya rusak ringan`} />
        <Stat icon={Layers} tone="blue" label={`Tercakup RKBMN TA ${tahun}`} value={`${p.tercakupRKBMN}/${p.objek}`} sub={p.statusRKBMN ? STATUS_RKBMN[p.statusRKBMN]?.label : 'RKBMN pemeliharaan belum disusun'} />
        <Stat icon={Banknote} tone="violet" label="Biaya diusulkan" value={rupiah(p.biayaUsulan)} sub={`Disetujui ${rupiah(p.biayaDisetujui)}`} />
        <Stat icon={Trash2} tone="amber" label="Rusak berat" value={p.rusakBerat} sub="Bukan objek pemeliharaan — usulkan penghapusan" />
      </div>
    )
  }
  if (tab === 'pemanfaatan') {
    const p = r.pemanfaatan
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Stat icon={HandCoins} label="BMN dimanfaatkan" value={p.dimanfaatkan} sub={rupiah(p.nilaiDimanfaatkan)} />
          <Stat icon={Boxes} tone="amber" label="BMN idle" value={p.idle} sub={rupiah(p.nilaiIdle)} />
          <Stat icon={Banknote} tone="blue" label="PNBP lunas" value={rupiah(p.pnbpLunas)} sub={`${p.jumlahLunas}/${p.jumlahBilling} billing ber-NTPN`} />
          <Stat icon={Layers} tone="violet" label="Rasio pemanfaatan" value={p.rasioPemanfaatan == null ? '—' : `${p.rasioPemanfaatan}%`} sub="Dimanfaatkan ÷ (dimanfaatkan + idle)" />
        </div>
        <Card title="Pemanfaatan per bentuk">
          <Table head={['Bentuk', { label: 'NUP', right: true }]} empty={p.perJenis.length ? null : 'Belum ada BMN yang dimanfaatkan.'}>
            {p.perJenis.map((j) => <tr key={j.jenis}><Td>{JENIS_USULAN[j.jenis]?.nama || j.jenis}</Td><Td right>{j.jumlah}</Td></tr>)}
          </Table>
        </Card>
      </div>
    )
  }
  const p = r.pemindahtanganan
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <Stat icon={HandCoins} label="Pemindahtanganan" value={p.jumlahPindah} sub={rupiah(p.nilaiPindah)} />
        <Stat icon={Trash2} tone="amber" label="Penghapusan & penyerahan" value={p.jumlahHapus} sub={rupiah(p.nilaiHapus)} />
        <Stat icon={Boxes} tone="amber" label="Calon penghapusan" value={p.calonHapus} sub={`RB/hilang · ${rupiah(p.nilaiCalonHapus)}`} />
      </div>
      <Card title="Transaksi pengurangan BMN">
        <Table head={['Kelompok', 'Jenis transaksi', { label: 'Jumlah', right: true }, { label: 'Nilai', right: true }]}>
          {[...p.pindah.map((x) => ['Pemindahtanganan', x]), ...p.hapus.map((x) => ['Penghapusan', x])].map(([g, x]) => (
            <tr key={x.jenis}><Td>{g}</Td><Td>{x.nama}</Td><Td right>{x.jumlah}</Td><Td right>{rupiah(x.nilai)}</Td></tr>
          ))}
        </Table>
      </Card>
    </div>
  )
}

/** Rekapitulasi per tingkat: tiap satker dalam kelas + total tingkat Pengguna Barang. Data dimuat sekali (tombol muat ulang). */
export function RekapTingkat() {
  const { ref } = useAuth()
  const toast = useToast()
  const kelasList = useCollection(['kelas']).data
  const [kelasId, setKelasId] = useState('')
  useEffect(() => { if (!kelasId && kelasList[0]) setKelasId(kelasList[0].id) }, [kelasList, kelasId])
  const satkerList = useCollection(['satker']).data.filter((s) => s.kelasId === kelasId).sort((a, b) => a.kode.localeCompare(b.kode))
  const [data, setData] = useState(null)
  const [muat, setMuat] = useState(0)
  const kunci = satkerList.map((s) => s.id).join(',')
  const tahun = tahunAnggaranAktif(ref) + 1
  useEffect(() => {
    if (!kunci) { setData([]); return }
    let batal = false
    setData(null)
    const ambil = async (s, k) => (await getDocs(collection(db, 'satker', s, k))).docs.map((d) => ({ id: d.id, ...d.data() }))
    Promise.all(satkerList.map(async (s) => {
      const [aset, transaksi, pnbp, rkbmn] = await Promise.all(['aset', 'transaksi', 'pnbp', 'rkbmn'].map((k) => ambil(s.id, k)))
      return { satker: s, ringkas: ringkasSatker({ aset, transaksi, pnbp, rkbmn, ref, tahun }) }
    })).then((r) => { if (!batal) setData(r) }, (e) => toast.galat(e))
    return () => { batal = true }
  }, [kunci, muat]) // eslint-disable-line react-hooks/exhaustive-deps
  const rk = useMemo(() => (data ? rekapTingkat(data) : null), [data])
  const fmt = (i, v) => (v == null ? '—' : i.rupiah ? rupiah(v) : i.id === 'pengamanan' ? `${v}/100` : v)
  const kelas = kelasList.find((k) => k.id === kelasId)
  const ekspor = () => ({
    judul: 'Rekapitulasi BMN per Tingkat', sheet: 'Rekap', subjudul: [`${kelas?.nama || ''} — Satker dan Pengguna Barang (kelas)`],
    kolom: [{ label: 'Tingkat / satker' }, ...INDIKATOR_REKAP.map((i) => ({ label: i.label, tipe: i.rupiah ? 'rupiah' : 'angka' }))],
    baris: [...rk.rows.map((r) => [`${r.satker.kode} · ${r.satker.nama}`, ...INDIKATOR_REKAP.map((i) => r.nilai[i.id] ?? '')]), ['Pengguna Barang (total kelas)', ...INDIKATOR_REKAP.map((i) => rk.total[i.id] ?? '')]],
  })
  return (
    <Card icon={Layers} title="Rekapitulasi per tingkat" desc="Indikator utama tiap satker dan total tingkat Pengguna Barang (kelas). Skor pengamanan pada total adalah rata-rata."
      actions={<div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" onClick={() => setMuat((x) => x + 1)}><RefreshCw size={14} /> Muat ulang</Button>{rk && <TombolEkspor nama={`Rekap per tingkat ${kelas?.nama || ''}`} laporan={ekspor} tandaTangan={['Pengguna Barang']} />}</div>}>
      <Field label="Kelas (Pengguna Barang)" className="mb-3 max-w-sm"><Select value={kelasId} onChange={(e) => setKelasId(e.target.value)} options={kelasList.map((k) => ({ value: k.id, label: k.nama }))} /></Field>
      {!rk ? <p className="text-sm text-slate-500">Memuat data satker…</p> : (
        <Table head={['Satker', ...INDIKATOR_REKAP.map((i) => ({ label: i.label, right: true }))]} empty={rk.rows.length ? null : 'Belum ada satker di kelas ini.'}
          footer={rk.rows.length ? <tr><Td>Pengguna Barang (total)</Td>{INDIKATOR_REKAP.map((i) => <Td key={i.id} right>{fmt(i, rk.total[i.id])}</Td>)}</tr> : null}>
          {rk.rows.map((r) => (
            <tr key={r.satker.id}><Td>{r.satker.kode} · {r.satker.nama}</Td>{INDIKATOR_REKAP.map((i) => <Td key={i.id} right>{fmt(i, r.nilai[i.id])}</Td>)}</tr>
          ))}
        </Table>
      )}
    </Card>
  )
}
