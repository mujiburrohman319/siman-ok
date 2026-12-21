// R5a: BMN idle, evaluasi kinerja BMN, dan perencanaan asuransi BMN.
import { useEffect, useMemo, useState } from 'react'
import { Archive, Gauge, Plus, ShieldPlus } from 'lucide-react'
import { useAuth } from '../lib/auth.jsx'
import { useSatker } from '../lib/satker.jsx'
import { useCollection, useDoc } from '../lib/hooks.js'
import { rupiah, tanggalID, tahunAnggaranAktif } from '../lib/bmn.js'
import { AKSI_IDLE, PILIHAN_JAWABAN, STATUS_IDLE, kandidatIdle, lewatBatasJawab } from '../lib/idle.js'
import { FAKTOR_RISIKO, KATEGORI_RISIKO, TINGKAT_FAKTOR, hitungBarisAsuransi, jenisObjek, ringkasAsuransi, sinkronRKBMN } from '../lib/asuransi.js'
import { INDIKATOR_TEKNIS, SIFAT_ASET, STATUS_EVALUASI, TRIWULAN, scorecard, syaratLaporan, syaratSelesai } from '../lib/evaluasi.js'
import { aksiIdle, buatEvaluasi, buatIdle, putusAsuransi, rkbmnId, simpanAsuransi, simpanEvaluasi } from '../lib/db.js'
import PerluSatker from '../components/PerluSatker.jsx'
import { Alert, Badge, Button, Card, Field, Input, Kosong, Modal, PageHeader, Select, Table, Tabs, Td, Textarea, TombolEkspor } from '../components/ui.jsx'
import { useKonfirmasi, useToast } from '../components/umpan.jsx'
import { labelAset } from './Aset.jsx'

const aktorDari = (user, profil) => ({ uid: user?.uid, nama: profil?.nama || '' })
const hariIni = () => new Date().toISOString().slice(0, 10)

export default function Optimalisasi() {
  const [tab, setTab] = useState('idle')
  return (
    <>
      <PageHeader
        title="BMN Idle, Evaluasi Kinerja & Asuransi"
        desc="Penertiban BMN idle bersama Pengelola Barang, evaluasi kinerja BMN dengan scorecard, dan perencanaan asuransi BMN yang disinkronkan dengan RKBMN pemeliharaan."
      />
      <Tabs items={[['idle', 'BMN Idle'], ['evaluasi', 'Evaluasi Kinerja'], ['asuransi', 'Asuransi BMN']]} value={tab} onChange={setTab} />
      <PerluSatker>{tab === 'idle' ? <BmnIdle /> : tab === 'evaluasi' ? <EvaluasiKinerja /> : <Asuransi />}</PerluSatker>
    </>
  )
}

// ================================================================ BMN idle
function BmnIdle() {
  const { satker, satkerId, aset } = useSatker()
  const { user, profil, isStaff } = useAuth()
  const toast = useToast()
  const daftar = useCollection(satkerId ? ['satker', satkerId, 'idle'] : null, [], [satkerId]).data
  const [buka, setBuka] = useState(null)
  const [pilih, setPilih] = useState('')
  const kandidat = kandidatIdle(aset, daftar)
  const aktor = aktorDari(user, profil)
  const urut = [...daftar].sort((a, b) => String(b.nomor).localeCompare(String(a.nomor)))
  const identifikasi = async (a) => {
    try { await buatIdle({ satker, aset: a, aktor }); toast.sukses('BMN idle diidentifikasi'); setPilih('') } catch (e) { toast.galat(e) }
  }
  const dok = buka && daftar.find((d) => d.id === buka)

  return (
    <div className="space-y-5">
      {isStaff && (
        <Card icon={Archive} title="Identifikasi BMN idle (Pengelola/KPKNL)" desc="Kandidat: aset aktif berstatus penggunaan 'idle' (juga muncul di Pemantauan oleh Sistem) atau aset lain yang Anda nilai tidak digunakan.">
          {kandidat.length > 0 && (
            <ul className="mb-4 space-y-2">
              {kandidat.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50/70 px-3 py-2 text-sm ring-1 ring-amber-200/70">
                  <span className="font-mono text-xs">{labelAset(a)}</span>
                  <Button size="sm" onClick={() => identifikasi(a)}>Identifikasi</Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={pilih} onChange={(e) => setPilih(e.target.value)} placeholder="Pilih aset lain…" options={aset.filter((a) => a.status === 'aktif').map((a) => ({ value: a.id, label: labelAset(a) }))} />
            <Button variant="secondary" disabled={!pilih} onClick={() => identifikasi(aset.find((a) => a.id === pilih))}><Plus size={15} /> Identifikasi</Button>
          </div>
        </Card>
      )}
      <Card title={`Proses BMN idle (${daftar.length})`}
        actions={<TombolEkspor nama="BMN Idle" laporan={() => ({ judul: 'Daftar Proses BMN Idle', subjudul: [`${satker?.kode || ''} · ${satker?.nama || ''}`],
          kolom: [{ label: 'Nomor' }, { label: 'Aset' }, { label: 'Status' }, { label: 'Surat klarifikasi' }, { label: 'Jawaban' }, { label: 'Penetapan' }, { label: 'BAST' }],
          baris: urut.map((d) => [d.nomor, d.ringkasAset, STATUS_IDLE[d.status].label, d.klarifikasi?.nomor || '-', PILIHAN_JAWABAN[d.jawaban?.pilihan] || '-', d.penetapan?.nomor || '-', d.bast?.nomor || '-']) })} />}>
        <Table head={['Nomor', 'Aset', 'Status', 'Dokumen', '']} empty={daftar.length ? null : 'Belum ada proses BMN idle.'}>
          {urut.map((d) => (
            <tr key={d.id}>
              <Td className="font-mono text-xs">{d.nomor}</Td>
              <Td className="max-w-72 whitespace-normal font-mono text-xs">{d.ringkasAset}</Td>
              <Td>
                <Badge tone={STATUS_IDLE[d.status].tone}>{STATUS_IDLE[d.status].label}</Badge>
                {lewatBatasJawab(d, hariIni()) && <span className="ml-1"><Badge tone="rose">Lewat batas jawab</Badge></span>}
              </Td>
              <Td className="text-xs text-slate-600">{[d.klarifikasi?.nomor, d.penetapan?.nomor, d.bast?.nomor].filter(Boolean).join(' · ') || '—'}</Td>
              <Td><Button size="sm" variant="secondary" onClick={() => setBuka(d.id)}>Buka</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Modal open={!!dok} onClose={() => setBuka(null)} wide title={dok ? `${dok.nomor} — ${dok.ringkasAset}` : ''}>
        {dok && <DetailIdle dok={dok} satkerId={satkerId} pihak={isStaff ? 'pengelola' : 'satker'} aktor={aktor} />}
      </Modal>
    </div>
  )
}

function DetailIdle({ dok, satkerId, pihak, aktor }) {
  const { ref } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const aksi = AKSI_IDLE.filter((a) => a.dari === dok.status && a.pihak === pihak)
  const [kode, setKode] = useState(aksi[0]?.kode || '')
  const [isi, setIsi] = useState({ tanggal: hariIni() })
  const [proses, setProses] = useState(false)
  useEffect(() => { setKode(aksi[0]?.kode || ''); setIsi({ tanggal: hariIni() }) }, [dok.status]) // eslint-disable-line react-hooks/exhaustive-deps
  const f = (k) => ({ value: isi[k] || '', onChange: (e) => setIsi({ ...isi, [k]: e.target.value }) })
  const jalankan = async () => {
    const a = AKSI_IDLE.find((x) => x.kode === kode)
    if (kode === 'serahkan' && !(await konfirmasi({ judul: 'Serahkan BMN kepada Pengelola?', pesan: 'Transaksi "Penyerahan kepada Pengelola" dibukukan dan aset keluar dari Daftar Barang satker. Tidak dapat dibatalkan.', ya: 'Serahkan', bahaya: true }))) return
    setProses(true)
    try { await aksiIdle({ satkerId, dok, kode, pihak, isi, aktor, ref }); toast.sukses(`${a.label}: berhasil`) } catch (e) { toast.galat(e) } finally { setProses(false) }
  }
  const Baris = ({ k, v }) => <div className="flex gap-2 text-sm"><dt className="w-44 shrink-0 text-slate-500">{k}</dt><dd className="text-slate-800">{v || '—'}</dd></div>

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2"><Badge tone={STATUS_IDLE[dok.status].tone}>{STATUS_IDLE[dok.status].label}</Badge><Badge>Nilai {rupiah(dok.nilai)}</Badge></div>
      <dl className="space-y-1.5">
        <Baris k="Surat klarifikasi" v={dok.klarifikasi && `${dok.klarifikasi.nomor} · ${tanggalID(dok.klarifikasi.tanggal)} · jawab paling lambat ${tanggalID(dok.klarifikasi.batasJawab)}`} />
        <Baris k="Jawaban satker" v={dok.jawaban && `${PILIHAN_JAWABAN[dok.jawaban.pilihan]} — ${dok.jawaban.alasan}${dok.jawaban.rencana ? ` · Rencana: ${dok.jawaban.rencana}` : ''}`} />
        <Baris k="Penetapan BMN idle" v={dok.penetapan && `${dok.penetapan.nomor} · ${tanggalID(dok.penetapan.tanggal)}`} />
        <Baris k="Catatan Pengelola" v={dok.catatanPengelola} />
        <Baris k="BAST penyerahan" v={dok.bast && `${dok.bast.nomor} · ${tanggalID(dok.bast.tanggal)}`} />
      </dl>

      {aksi.length > 0 ? (
        <div className="space-y-3 rounded-xl bg-slate-50 p-4">
          {aksi.length > 1 && <Select value={kode} onChange={(e) => setKode(e.target.value)} options={aksi.map((a) => ({ value: a.kode, label: a.label }))} />}
          <p className="text-sm font-semibold text-slate-700">{AKSI_IDLE.find((a) => a.kode === kode)?.label}</p>
          {kode === 'klarifikasi' && <div className="grid gap-3 sm:grid-cols-3"><Field label="Nomor surat"><Input {...f('nomor')} /></Field><Field label="Tanggal"><Input type="date" {...f('tanggal')} /></Field><Field label="Batas jawaban"><Input type="date" {...f('batasJawab')} /></Field></div>}
          {kode === 'jawab' && (
            <div className="space-y-3">
              <Field label="Jawaban"><Select {...f('pilihan')} placeholder="— pilih —" options={Object.entries(PILIHAN_JAWABAN).map(([value, label]) => ({ value, label }))} /></Field>
              <Field label="Alasan / penjelasan"><Textarea {...f('alasan')} /></Field>
              {isi.pilihan === 'digunakan' && <Field label="Rencana penggunaan" hint="Mis. dipakai unit X mulai triwulan II; ubah status penggunaan aset setelah diterima"><Textarea {...f('rencana')} /></Field>}
            </div>
          )}
          {(kode === 'tetapkan' || kode === 'serahkan') && <div className="grid gap-3 sm:grid-cols-2"><Field label={kode === 'tetapkan' ? 'Nomor keputusan penetapan' : 'Nomor BAST penyerahan'}><Input {...f('nomor')} /></Field><Field label="Tanggal"><Input type="date" {...f('tanggal')} /></Field></div>}
          {kode === 'batalkan' && <Field label="Catatan penerimaan alasan satker"><Textarea {...f('catatan')} /></Field>}
          <div className="flex justify-end"><Button disabled={proses} variant={kode === 'serahkan' ? 'danger' : 'primary'} onClick={jalankan}>{AKSI_IDLE.find((a) => a.kode === kode)?.label}</Button></div>
        </div>
      ) : !STATUS_IDLE[dok.status].akhir && <Alert tone="slate">Menunggu tindakan {pihak === 'satker' ? 'Pengelola Barang/KPKNL' : 'satker'}.</Alert>}

      <div>
        <h4 className="mb-2 text-sm font-semibold text-slate-700">Riwayat</h4>
        <ol className="space-y-1 text-xs text-slate-600">{(dok.riwayat || []).map((r, i) => <li key={i}>{new Date(r.waktu).toLocaleString('id-ID')} · <b>{r.aksi}</b> · {r.nama}{r.catatan ? ` — ${r.catatan}` : ''}</li>)}</ol>
      </div>
    </div>
  )
}

// ================================================================ evaluasi kinerja
function EvaluasiKinerja() {
  const { satker, satkerId, aset } = useSatker()
  const { user, profil, isStaff } = useAuth()
  const toast = useToast()
  const daftar = useCollection(satkerId ? ['satker', satkerId, 'evaluasi'] : null, [], [satkerId]).data
  const [baru, setBaru] = useState({ asetId: '', sifat: 'nonkomersial' })
  const [buka, setBuka] = useState(null)
  const dok = buka && daftar.find((d) => d.id === buka)
  const buat = async () => {
    try { const id = await buatEvaluasi({ satker, aset: aset.find((a) => a.id === baru.asetId), sifat: baru.sifat, aktor: aktorDari(user, profil) }); setBuka(id); toast.sukses('Tiket evaluasi dibuat') } catch (e) { toast.galat(e) }
  }
  return (
    <div className="space-y-5">
      {isStaff && (
        <Card icon={Gauge} title="Tiket evaluasi kinerja baru" desc="Tim evaluasi (dosen/analis) menilai kelayakan teknis dan finansial/ekonomi satu aset.">
          <div className="grid gap-2 sm:grid-cols-[1fr_16rem_auto]">
            <Select value={baru.asetId} onChange={(e) => setBaru({ ...baru, asetId: e.target.value })} placeholder="Pilih aset…" options={aset.filter((a) => a.status === 'aktif').map((a) => ({ value: a.id, label: labelAset(a) }))} />
            <Select value={baru.sifat} onChange={(e) => setBaru({ ...baru, sifat: e.target.value })} options={Object.entries(SIFAT_ASET).map(([value, label]) => ({ value, label }))} />
            <Button disabled={!baru.asetId} onClick={buat}><Plus size={15} /> Buat</Button>
          </div>
        </Card>
      )}
      <Card title={`Evaluasi kinerja (${daftar.length})`}>
        <Table head={['Nomor', 'Aset', 'Sifat', 'Skor', 'Kategori', 'Status', '']} empty={daftar.length ? null : 'Belum ada evaluasi kinerja.'}>
          {daftar.map((d) => {
            const sc = scorecard(d)
            return (
              <tr key={d.id}>
                <Td className="font-mono text-xs">{d.nomor}</Td>
                <Td className="max-w-72 whitespace-normal font-mono text-xs">{d.ringkasAset}</Td>
                <Td className="text-xs">{d.sifat === 'komersial' ? 'Komersial' : 'Non komersial'}</Td>
                <Td right>{sc.total ?? '—'}</Td>
                <Td><Badge tone={sc.tone}>{sc.labelKategori}</Badge></Td>
                <Td><Badge tone={STATUS_EVALUASI[d.status][1]}>{STATUS_EVALUASI[d.status][0]}</Badge></Td>
                <Td><Button size="sm" variant="secondary" onClick={() => setBuka(d.id)}>Buka</Button></Td>
              </tr>
            )
          })}
        </Table>
      </Card>
      <Modal open={!!dok} onClose={() => setBuka(null)} wide title={dok ? `${dok.nomor} — ${dok.ringkasAset}` : ''}>
        {dok && <DetailEvaluasi dok={dok} satkerId={satkerId} satker={satker} tim={isStaff} />}
      </Modal>
    </div>
  )
}

function DetailEvaluasi({ dok, satkerId, satker, tim }) {
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const [f, setF] = useState(dok)
  useEffect(() => setF(dok), [dok.updatedAt?.seconds]) // eslint-disable-line react-hooks/exhaustive-deps
  const [tw, setTw] = useState({ triwulan: 'I', realisasi: '' })
  const ubah = tim && dok.status === 'draft'
  const sc = scorecard(f)
  const set = (grup, k, v) => setF({ ...f, [grup]: { ...(f[grup] || {}), [k]: v } })
  const simpan = async (patch = {}) => {
    try {
      const { tim: t, teknis, utilisasi, finansial, simpulan } = f
      await simpanEvaluasi(satkerId, dok.id, { tim: t, teknis, utilisasi, finansial, simpulan, skor: sc.total, kategori: sc.kategori, ...patch })
      toast.sukses('Evaluasi disimpan')
    } catch (e) { toast.galat(e) }
  }
  const terbit = async () => {
    const k = syaratLaporan(f)
    if (k.length) return toast.galat(k.join('; '))
    if (await konfirmasi({ judul: 'Terbitkan laporan evaluasi?', pesan: 'Kertas kerja terkunci; satker mencatat tindak lanjut dan monitoring triwulan.', ya: 'Terbitkan' })) simpan({ status: 'laporan' })
  }
  const laporan = () => ({
    judul: 'Laporan Evaluasi Kinerja BMN', subjudul: [`${satker?.kode || ''} · ${satker?.nama || ''}`, `${dok.nomor} · ${dok.ringkasAset}`, `Tim: ${f.tim?.nomorST || '-'} (${(f.tim?.anggota || []).join(', ')})`],
    kolom: [{ label: 'Komponen' }, { label: 'Skor', tipe: 'angka' }, { label: 'Keterangan' }],
    baris: [
      ['Kelayakan teknis', sc.teknis ?? '', INDIKATOR_TEKNIS.map((i) => `${i.label.split(' (')[0]}: ${f.teknis?.[i.id] || '-'}`).join('; ')],
      ['Tingkat penggunaan', sc.utilisasi ?? '', `${f.utilisasi?.terpakai || 0} dari ${f.utilisasi?.kapasitas || 0} jam/hari`],
      [dok.sifat === 'komersial' ? 'Finansial (rasio pendapatan/biaya)' : 'Ekonomi (biaya per penerima layanan)', sc.finansial ?? '', sc.detailFinansial ? (dok.sifat === 'komersial' ? `rasio ${sc.detailFinansial.rasio}` : rupiah(sc.detailFinansial.biayaPer)) : '-'],
      ['TOTAL SCORECARD', sc.total ?? '', `${sc.labelKategori} — ${sc.rekomendasi}`],
      ['Simpulan tim', '', f.simpulan || '-'],
      ...(f.monitoring || []).map((m) => [`Monitoring triwulan ${m.triwulan}`, '', m.realisasi]),
    ],
  })
  const nilaiT = (id) => ({ value: f.teknis?.[id] || '', onChange: (e) => set('teknis', id, Number(e.target.value)), disabled: !ubah })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_EVALUASI[dok.status][1]}>{STATUS_EVALUASI[dok.status][0]}</Badge>
        <Badge tone={sc.tone}>{sc.labelKategori}{sc.total != null ? ` · ${sc.total}` : ''}</Badge>
        <div className="ml-auto"><TombolEkspor nama={`Evaluasi ${dok.nomor}`} laporan={laporan} tandaTangan={['Ketua Tim Evaluasi', 'Kuasa Pengguna Barang']} /></div>
      </div>

      <section className="grid gap-3 sm:grid-cols-2">
        <Field label="Nomor SK/ST tim"><Input disabled={!ubah} value={f.tim?.nomorST || ''} onChange={(e) => set('tim', 'nomorST', e.target.value)} /></Field>
        <Field label="Anggota tim (pisahkan koma)"><Input disabled={!ubah} value={(f.tim?.anggota || []).join(', ')} onChange={(e) => set('tim', 'anggota', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} /></Field>
      </section>

      <section>
        <h4 className="mb-2 text-sm font-semibold text-slate-700">Kertas kerja — kelayakan teknis</h4>
        <div className="grid gap-3 sm:grid-cols-3">
          {INDIKATOR_TEKNIS.map((i) => <Field key={i.id} label={i.label}><Select {...nilaiT(i.id)} placeholder="—" options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} /></Field>)}
          <Field label="Jam terpakai per hari"><Input type="number" min="0" disabled={!ubah} value={f.utilisasi?.terpakai ?? ''} onChange={(e) => set('utilisasi', 'terpakai', e.target.value)} /></Field>
          <Field label="Kapasitas jam per hari"><Input type="number" min="0" disabled={!ubah} value={f.utilisasi?.kapasitas ?? ''} onChange={(e) => set('utilisasi', 'kapasitas', e.target.value)} /></Field>
        </div>
      </section>

      <section>
        <h4 className="mb-2 text-sm font-semibold text-slate-700">Kertas kerja — {dok.sifat === 'komersial' ? 'finansial' : 'ekonomi'}</h4>
        <div className="grid gap-3 sm:grid-cols-3">
          {dok.sifat === 'komersial' && <Field label="Pendapatan setahun (Rp)"><Input type="number" min="0" disabled={!ubah} value={f.finansial?.pendapatan ?? ''} onChange={(e) => set('finansial', 'pendapatan', e.target.value)} /></Field>}
          <Field label="Biaya operasional & pemeliharaan setahun (Rp)"><Input type="number" min="0" disabled={!ubah} value={f.finansial?.biaya ?? ''} onChange={(e) => set('finansial', 'biaya', e.target.value)} /></Field>
          {dok.sifat !== 'komersial' && <>
            <Field label="Jumlah penerima layanan setahun"><Input type="number" min="0" disabled={!ubah} value={f.finansial?.penerima ?? ''} onChange={(e) => set('finansial', 'penerima', e.target.value)} /></Field>
            <Field label="Standar biaya per penerima (Rp)"><Input type="number" min="0" disabled={!ubah} value={f.finansial?.standarBiaya ?? ''} onChange={(e) => set('finansial', 'standarBiaya', e.target.value)} /></Field>
          </>}
        </div>
      </section>

      <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-4">
        {[['Teknis (40%)', sc.teknis], ['Utilisasi (30%)', sc.utilisasi], ['Finansial/ekonomi (30%)', sc.finansial], ['Total', sc.total]].map(([l, v]) => (
          <div key={l}><p className="text-xs text-slate-500">{l}</p><p className="text-xl font-semibold tabular-nums">{v ?? '—'}</p></div>
        ))}
        {sc.rekomendasi && <p className="text-slate-700 sm:col-span-4"><b>Rekomendasi:</b> {sc.rekomendasi}</p>}
      </div>

      <Field label="Simpulan tim"><Textarea disabled={!ubah} value={f.simpulan || ''} onChange={(e) => setF({ ...f, simpulan: e.target.value })} /></Field>
      {ubah && <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => simpan()}>Simpan kertas kerja</Button><Button onClick={terbit}>Terbitkan laporan</Button></div>}

      {dok.status !== 'draft' && (
        <section className="space-y-3 border-t border-slate-100 pt-4">
          <h4 className="text-sm font-semibold text-slate-700">Tindak lanjut satker & monitoring triwulan</h4>
          <Table head={['Triwulan', 'Realisasi tindak lanjut']} empty={(dok.monitoring || []).length ? null : 'Belum ada monitoring.'}>
            {(dok.monitoring || []).map((m) => <tr key={m.triwulan}><Td>{m.triwulan}</Td><Td className="whitespace-normal">{m.realisasi}</Td></tr>)}
          </Table>
          {!tim && dok.status === 'laporan' && (
            <div className="grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
              <Select value={tw.triwulan} onChange={(e) => setTw({ ...tw, triwulan: e.target.value })} options={TRIWULAN.map((t) => ({ value: t, label: `Triwulan ${t}` }))} />
              <Input placeholder="Realisasi tindak lanjut rekomendasi" value={tw.realisasi} onChange={(e) => setTw({ ...tw, realisasi: e.target.value })} />
              <Button disabled={!tw.realisasi.trim()} onClick={() => simpanEvaluasi(satkerId, dok.id, { monitoring: [...(dok.monitoring || []).filter((m) => m.triwulan !== tw.triwulan), { ...tw, tanggal: hariIni() }].sort((a, b) => TRIWULAN.indexOf(a.triwulan) - TRIWULAN.indexOf(b.triwulan)) }).then(() => { toast.sukses('Monitoring dicatat'); setTw({ ...tw, realisasi: '' }) }, (e) => toast.galat(e))}>Catat</Button>
            </div>
          )}
          {tim && dok.status === 'laporan' && (
            <div className="flex justify-end">
              <Button onClick={() => { const k = syaratSelesai(dok); if (k.length) toast.galat(k.join('; ')); else simpanEvaluasi(satkerId, dok.id, { status: 'selesai' }).then(() => toast.sukses('Evaluasi selesai'), (e) => toast.galat(e)) }}>Nyatakan selesai</Button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

// ================================================================ asuransi
function Asuransi() {
  const { satkerId, satker, aset } = useSatker()
  const { ref, isStaff, profil, user } = useAuth()
  const toast = useToast()
  const [tahun, setTahun] = useState(tahunAnggaranAktif(ref) + 1)
  const { data: dok, loading } = useDoc(satkerId ? ['satker', satkerId, 'asuransi', String(tahun)] : null)
  const { data: rkbmn } = useDoc(satkerId ? ['satker', satkerId, 'rkbmn', rkbmnId(tahun, 'pemeliharaan')] : null)
  const [baris, setBaris] = useState([])
  useEffect(() => { if (!loading) setBaris(dok?.baris || []) }, [loading, dok?.updatedAt?.seconds]) // eslint-disable-line react-hooks/exhaustive-deps
  const [catatan, setCatatan] = useState('')
  const status = dok?.status || 'draft'
  const bisaUbah = !isStaff && ['draft', 'dikembalikan'].includes(status)
  const asetMap = useMemo(() => Object.fromEntries(aset.map((a) => [a.id, a])), [aset])
  const objek = aset.filter((a) => jenisObjek(a))
  const hitung = baris.filter((b) => asetMap[b.asetId]).map((b) => hitungBarisAsuransi(b, asetMap[b.asetId], new Date(`${tahun}-01-01`)))
  const ring = ringkasAsuransi(hitung)
  const sinkron = sinkronRKBMN(hitung, rkbmn)
  const pilih = (id) => baris.find((b) => b.asetId === id)
  const toggle = (a) => setBaris(pilih(a.id) ? baris.filter((b) => b.asetId !== a.id) : [...baris, { asetId: a.id, faktor: {}, taksiran: '' }])
  const ubah = (id, patch) => setBaris(baris.map((b) => (b.asetId === id ? { ...b, ...patch } : b)))
  const simpan = async (statusBaru) => {
    try {
      await simpanAsuransi(satkerId, tahun, { baris, status: statusBaru, ringkasan: ring })
      toast.sukses(statusBaru === 'diajukan' ? 'Rencana asuransi diajukan ke Pengelola' : 'Rencana asuransi disimpan')
    } catch (e) { toast.galat(e) }
  }
  const putus = (setuju) => putusAsuransi({ satkerId, tahun, setuju, catatan, aktor: aktorDari(user, profil) }).then(() => toast.sukses(setuju ? 'Disetujui' : 'Dikembalikan'), (e) => toast.galat(e))
  const STATUS = { draft: ['Draf', 'slate'], diajukan: ['Diajukan', 'blue'], dikembalikan: ['Dikembalikan', 'amber'], disetujui: ['Disetujui', 'teal'] }

  return (
    <div className="space-y-5">
      <Card icon={ShieldPlus} title="Rencana asuransi BMN" desc="Objek: gedung & bangunan dan alat angkutan bermotor yang aktif dan tidak rusak berat. Tarif premi latihan menurut kategori risiko."
        actions={<>
          <Select className="w-32" value={tahun} onChange={(e) => setTahun(Number(e.target.value))} options={[0, 1, 2].map((d) => tahunAnggaranAktif(ref) + d).map((t) => ({ value: t, label: `TA ${t}` }))} />
          <Badge tone={STATUS[status][1]}>{STATUS[status][0]}</Badge>
          <TombolEkspor nama={`Rencana Asuransi ${tahun}`} tandaTangan={['Kuasa Pengguna Barang']} laporan={() => ({
            judul: `Rencana Asuransi BMN TA ${tahun}`, subjudul: [`${satker?.kode || ''} · ${satker?.nama || ''}`],
            kolom: [{ label: 'Aset' }, { label: 'Jenis' }, { label: 'Risiko' }, { label: 'Harga pertanggungan', tipe: 'uang' }, { label: 'Tarif (‰)', tipe: 'angka' }, { label: 'Premi', tipe: 'uang' }],
            baris: hitung.map((b) => [labelAset(asetMap[b.asetId]), b.jenis || 'bukan objek', KATEGORI_RISIKO[b.risiko.kategori][0], b.hp, b.tarif * 1000, b.premi]),
            total: ['Jumlah', '', '', ring.hp, '', ring.premi],
          })} />
        </>}>
        {dok?.telaah?.catatan && <div className="mb-3"><Alert tone={status === 'disetujui' ? 'teal' : 'amber'}>Telaah Pengelola ({dok.telaah.oleh}, {tanggalID(dok.telaah.tanggal)}): {dok.telaah.catatan}</Alert></div>}
        {hitung.length > 0 && !sinkron.sinkron && (
          <div className="mb-3"><Alert>{!sinkron.adaRKBMN ? `RKBMN pemeliharaan TA ${tahun} belum ada.` : `${sinkron.belum.length} aset yang diasuransikan belum tercantum di RKBMN pemeliharaan TA ${tahun}.`} Premi asuransi dianggarkan bersama pemeliharaan; cantumkan aset tersebut di menu RKBMN.</Alert></div>
        )}
        {objek.length ? (
          <Table head={['', 'Aset', ...Object.values(FAKTOR_RISIKO), 'Taksiran (opsional)', { label: 'Harga pertanggungan', right: true }, 'Risiko', { label: 'Premi', right: true }]}>
            {objek.map((a) => {
              const b = pilih(a.id)
              const h = b && hitung.find((x) => x.asetId === a.id)
              return (
                <tr key={a.id} className={b ? 'bg-brand-50/40' : ''}>
                  <Td><input type="checkbox" checked={!!b} disabled={!bisaUbah} onChange={() => toggle(a)} aria-label={`Asuransikan ${a.namaBarang}`} /></Td>
                  <Td className="max-w-60 whitespace-normal font-mono text-xs">{labelAset(a)}</Td>
                  {Object.keys(FAKTOR_RISIKO).map((k) => (
                    <Td key={k}>{b ? <Select className="w-24" disabled={!bisaUbah} value={b.faktor?.[k] ?? 0} onChange={(e) => ubah(a.id, { faktor: { ...b.faktor, [k]: Number(e.target.value) } })} options={Object.entries(TINGKAT_FAKTOR).map(([value, label]) => ({ value, label }))} /> : '—'}</Td>
                  ))}
                  <Td>{b ? <Input className="w-36" type="number" min="0" disabled={!bisaUbah} value={b.taksiran ?? ''} onChange={(e) => ubah(a.id, { taksiran: e.target.value })} /> : '—'}</Td>
                  <Td right>{h ? rupiah(h.hp) : '—'}</Td>
                  <Td>{h ? <Badge tone={KATEGORI_RISIKO[h.risiko.kategori][1]}>{KATEGORI_RISIKO[h.risiko.kategori][0]}</Badge> : '—'}</Td>
                  <Td right>{h ? rupiah(h.premi) : '—'}</Td>
                </tr>
              )
            })}
          </Table>
        ) : <Kosong>Belum ada gedung/bangunan atau kendaraan aktif yang dapat diasuransikan.</Kosong>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">{ring.jumlah} aset · harga pertanggungan <b>{rupiah(ring.hp)}</b> · premi setahun <b>{rupiah(ring.premi)}</b></p>
          {bisaUbah && <div className="flex gap-2"><Button variant="secondary" onClick={() => simpan('draft')}>Simpan draf</Button><Button disabled={!baris.length} onClick={() => simpan('diajukan')}>Ajukan ke Pengelola</Button></div>}
        </div>
        {isStaff && status === 'diajukan' && (
          <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4">
            <Field label="Catatan telaah"><Textarea value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
            <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => putus(false)}>Kembalikan</Button><Button onClick={() => putus(true)}>Setujui</Button></div>
          </div>
        )}
      </Card>
    </div>
  )
}
