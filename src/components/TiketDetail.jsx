import { useEffect, useMemo, useState } from 'react'
import { orderBy, where } from 'firebase/firestore'
import { CheckCircle2, Circle, Clock, FileDown, History, ListChecks, Scale, Stamp } from 'lucide-react'
import { useAuth } from '../lib/auth.jsx'
import { useCollection, useDoc } from '../lib/hooks.js'
import { ambilAset, jalankanAksiTiket, kerjakanTindakLanjut, ralatSK, setujuiTiketPengelolaan } from '../lib/db.js'
import { AKSI_TIKET, PERAN_TIKET, STATUS_TIKET, aksiTersedia, lamaTiket, peranDi, tahapTiket, tenggatTiket, TONE_TENGGAT } from '../lib/tiket.js'
import {
  LABEL_STATUS_TL, PERIODISITAS, dokumenKurang, dokumenWajib, jadwalPembayaran, nilaiTagihan, pemutusUsulan, pilihanDokumen,
  ringkasTindakLanjut, statusJangkaWaktu, syaratAksi,
} from '../lib/pengelolaan.js'
import { unduhSK } from '../lib/cetakSK.js'
import { JENIS_USULAN, rupiah, tanggalID } from '../lib/bmn.js'
import { Alert, Badge, Button, Field, Input, Modal, Select, Table, Td, Textarea } from './ui.jsx'
import { useKonfirmasi, useToast } from './umpan.jsx'
import Lampiran from './Lampiran.jsx'

/** Penanda tenggat status (latihan): sisa/lewat dari batas jam per status di Referensi. */
export function BadgeTenggat({ t, ringkas = false }) {
  const { ref } = useAuth()
  const g = tenggatTiket(t, ref)
  if (!g) return null
  if (ringkas && g.tingkat === 'aman') return null
  return <span title={`Tenggat status ${t.status}: ${g.jam} jam`}><Badge tone={TONE_TENGGAT[g.tingkat]}>{g.label}</Badge></span>
}
export const BadgeStatusTiket = ({ s }) => <Badge tone={STATUS_TIKET[s]?.tone || 'slate'}>{s} {STATUS_TIKET[s]?.label || ''}</Badge>
const waktuID = (ts) => (ts?.toDate ? ts.toDate().toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '…')
const ms = (ts) => (ts?.toMillis ? ts.toMillis() : Date.now())
const hariIni = () => new Date().toISOString().slice(0, 10)
const TAHAP = [['permohonan', 'Permohonan (satker)'], ['penetapan', 'Penetapan (KPKNL)'], ['tindak_lanjut', 'Tindak lanjut (satker)']]

/** Detail satu tiket: informasi, dokumen per tahap, SK, tindak lanjut, aksi sesuai peran pengguna, dan log status. */
export default function TiketDetail({ satkerId, tiketId }) {
  const { user, profil, isStaff, ref } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const { data: t } = useDoc(['satker', satkerId, 'tiket', tiketId])
  const { data: satker } = useDoc(['satker', satkerId])
  const { data: penugasan } = useDoc(satker?.kelasId ? ['kelas', satker.kelasId, 'penugasan', user.uid] : null)
  const log = useCollection(['satker', satkerId, 'tiket', tiketId, 'log'], [orderBy('waktu', 'asc')]).data
  const lampiran = useCollection(['satker', satkerId, 'lampiran'], [where('induk.id', '==', tiketId)], [tiketId]).data.filter((l) => l.induk?.tipe === 'tiket')
  const analisKelas = useCollection(isStaff && satker?.kelasId ? ['kelas', satker.kelasId, 'penugasan'] : null).data
  const [aksi, setAksi] = useState(null)
  const [, setDetak] = useState(0)
  useEffect(() => { const i = setInterval(() => setDetak((x) => x + 1), 60000); return () => clearInterval(i) }, [])

  const peran = useMemo(() => (satker ? peranDi(user.uid, { ...satker, id: satkerId }, { isStaff, penugasan }) : []), [satker, satkerId, user.uid, isStaff, penugasan])
  if (!t) return <p className="py-8 text-center text-sm text-slate-500">Memuat tiket…</p>
  const st = STATUS_TIKET[t.status]
  const tahap = tahapTiket(t.status)
  const tersedia = aksiTersedia(t, peran, user.uid)
  const d = t.data || {}
  const pegang = st.posisi && peran.includes(st.posisi) && (st.posisi !== 'analis' || t.analisUid === user.uid)
  const pengelolaan = t.modul === 'pengelolaan'
  const pemutus = d.pemutus?.label || pemutusUsulan(t.jenis, d.nilaiPerolehan ?? d.nilaiBuku ?? 0, ref.kewenangan).label
  const aktor = { uid: user.uid, nama: profil?.nama || user.email, peran }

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
          <p className="flex items-center justify-end gap-1"><Clock size={13} /> {st.akhir ? 'Selesai' : `Di status ini ${lamaTiket(ms(t.statusSejak))}`} <BadgeTenggat t={t} /></p>
          <p className="mt-0.5">Umur tiket {lamaTiket(ms(t.createdAt), st.akhir ? ms(t.statusSejak) : Date.now())}</p>
        </div>
      </div>

      {pengelolaan && <Tahapan status={t.status} />}
      {pegang && <Alert tone="teal">Tiket ini sedang menunggu tindakan Anda sebagai {PERAN_TIKET[st.posisi]}.</Alert>}
      {t.status === '9.2' && t.keputusan?.catatan && <Alert tone="rose">Ditolak: {t.keputusan.catatan}</Alert>}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-slate-500">Jenis usulan</dt><dd className="font-medium">{JENIS_USULAN[t.jenis]?.nama || t.jenis}</dd></div>
        <div><dt className="text-xs text-slate-500">Satker</dt><dd>{satker ? `${satker.kode} · ${satker.nama}` : '…'}</dd></div>
        <div><dt className="text-xs text-slate-500">Dibuat oleh</dt><dd>{t.dibuatNama || '—'}</dd></div>
        {d.nilaiPerolehan !== undefined && <div><dt className="text-xs text-slate-500">Nilai perolehan</dt><dd>{rupiah(d.nilaiPerolehan)}</dd></div>}
        {d.nilaiBuku !== undefined && <div><dt className="text-xs text-slate-500">Nilai buku</dt><dd>{rupiah(d.nilaiBuku)}</dd></div>}
        {pengelolaan && <div><dt className="flex items-center gap-1 text-xs text-slate-500"><Scale size={12} /> Berwenang memutus</dt><dd className="font-medium">{pemutus}</dd></div>}
        {d.mitra && <div><dt className="text-xs text-slate-500">Mitra / penerima</dt><dd>{d.mitra}</dd></div>}
        {d.durasiBulan && <div><dt className="text-xs text-slate-500">Jangka waktu</dt><dd>{d.durasiBulan} bulan</dd></div>}
        {d.nilaiSewa && <div><dt className="text-xs text-slate-500">Nilai sewa</dt><dd>{rupiah(d.nilaiSewa)}</dd></div>}
        {d.nilaiKontribusi && <div><dt className="text-xs text-slate-500">Kontribusi</dt><dd>{rupiah(d.nilaiKontribusi)}</dd></div>}
      </dl>
      <div className="text-sm"><p className="text-xs text-slate-500">Aset ({t.asetIds?.length || 0})</p>{(d.ringkasAset || []).map((a) => <p key={a} className="font-mono text-xs">{a}</p>)}</div>
      {d.alasan && <div className="text-sm"><p className="text-xs text-slate-500">Alasan / pertimbangan</p><p>{d.alasan}</p></div>}

      {t.keputusan?.skId && <PanelSK satkerId={satkerId} skId={t.keputusan.skId} satker={satker} />}

      {pengelolaan && <DokumenWajib t={t} tahap={tahap} lampiran={lampiran} />}
      <Lampiran
        induk={{ tipe: 'tiket', id: t.id }} bolehUnggah={!st.akhir && pegang} judul="Dokumen tiket" satkerIdOverride={satkerId}
        jenisDokumen={pengelolaan && tahap !== 'selesai' ? pilihanDokumen(t.jenis, tahap) : null}
      />

      {pengelolaan && (t.status.startsWith('3') || t.tindakLanjut) && t.status !== '9.2' && (
        <PanelTindakLanjut t={t} satkerId={satkerId} aktor={aktor} bisa={t.status === '3.1' && peran.includes('operator')} />
      )}

      {tersedia.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 pt-4">
          {tersedia.map((a) => {
            const kurang = pengelolaan ? syaratAksi(t, a.kode, lampiran) : []
            return kurang.length ? <Alert key={`k-${a.kode}`} tone="amber"><b>{a.label}</b> belum dapat dilakukan: {kurang.join('; ')}.</Alert> : null
          })}
          <div className="flex flex-wrap gap-2">
            {tersedia.map((a) => {
              const kurang = pengelolaan ? syaratAksi(t, a.kode, lampiran) : []
              return <Button key={a.kode} disabled={kurang.length > 0} variant={a.bahaya ? 'danger' : a.kembali ? 'secondary' : 'primary'} onClick={() => setAksi(a)}>{a.label}</Button>
            })}
          </div>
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
              <Td className="whitespace-nowrap text-xs">
                {l.dari ? `${l.dari} → ` : ''}{l.ke} {STATUS_TIKET[l.ke]?.label}
                {l.dari === l.ke && <span className="block text-slate-500">{AKSI_TIKET.find((a) => a.kode === l.aksi)?.label}</span>}
              </Td>
              <Td className="text-xs">{l.catatan}</Td>
            </tr>
          ))}
        </Table>
      </div>

      <Modal open={!!aksi} onClose={() => setAksi(null)} title={aksi ? `${aksi.label} — ${t.nomor}` : ''}>
        {aksi && <FormAksi t={t} aksi={aksi} satkerId={satkerId} satker={satker} analisKelas={analisKelas} pemutus={pemutus} selesai={() => setAksi(null)}
          jalankan={async ({ catatan, analis, sk }) => {
            if (aksi.kode === 'setujui') {
              const transaksi = ['Pemindahtanganan', 'Penghapusan'].includes(JENIS_USULAN[t.jenis]?.grup) || t.jenis === 'alih_status'
              if (!(await konfirmasi({ judul: `Setujui ${t.nomor}?`, pesan: <>SK <b>{sk.nomor}</b> terbit atas nama {pemutus}. {transaksi ? 'Transaksi pengurangan dibukukan satker pada tahap tindak lanjut.' : 'Status penggunaan aset langsung diperbarui.'}</>, ya: 'Setujui & terbitkan SK' }))) return false
              await setujuiTiketPengelolaan({ satkerId, tiket: t, aktor, sk, catatan, ref })
            } else if (aksi.kode === 'ralat') {
              await ralatSK({ satkerId, tiket: t, aktor, baru: sk, catatan })
            } else {
              await jalankanAksiTiket({ satkerId, tiket: t, kodeAksi: aksi.kode, aktor, opsi: { catatan, analisUid: analis?.id, analisNama: analis?.nama }, keputusan: aksi.kode === 'tolak' ? { catatan, tanggal: hariIni() } : null })
            }
            toast.sukses(`${aksi.label}: ${t.nomor} → ${STATUS_TIKET[aksi.ke].label}.`)
            return true
          }} />}
      </Modal>
    </div>
  )
}

/** Penanda tiga tahap pengelolaan. */
function Tahapan({ status }) {
  const sekarang = tahapTiket(status)
  const idx = status === '9.1' ? 3 : TAHAP.findIndex(([k]) => k === sekarang)
  return (
    <ol className="grid grid-cols-3 gap-2 text-xs">
      {TAHAP.map(([k, label], i) => {
        const lewat = i < idx
        const aktif = i === idx && !['9.2', '9.3'].includes(status)
        return (
          <li key={k} className={`rounded-lg border px-3 py-2 ${aktif ? 'border-brand-300 bg-brand-50 font-semibold text-brand-800' : lewat ? 'border-slate-200 bg-slate-50 text-slate-600' : 'border-dashed border-slate-200 text-slate-400'}`}>
            <span className="mr-1">{i + 1}.</span>{label}{lewat && ' ✓'}
          </li>
        )
      })}
    </ol>
  )
}

/** Daftar dokumen wajib per tahap yang sudah/belum diunggah. */
function DokumenWajib({ t, tahap, lampiran }) {
  const tampil = TAHAP.filter(([k], i) => i <= Math.max(0, TAHAP.findIndex(([x]) => x === tahap)) || tahap === 'selesai')
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-700"><ListChecks size={15} /> Dokumen wajib</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {tampil.map(([k, label]) => {
          const wajib = dokumenWajib(t.jenis, k)
          const kurang = dokumenKurang(wajib, lampiran)
          return (
            <div key={k}>
              <p className="text-xs font-medium text-slate-500">{label}</p>
              {wajib.length ? wajib.map((w) => (
                <p key={w} className={`mt-1 flex items-center gap-1.5 text-xs ${kurang.includes(w) ? 'text-slate-500' : 'text-brand-700'}`}>
                  {kurang.includes(w) ? <Circle size={13} /> : <CheckCircle2 size={13} />} {w}
                </p>
              )) : <p className="mt-1 text-xs text-slate-400">Tidak ada</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Surat Keputusan: nomor, tanggal, pemutus, jangka waktu, riwayat ralat, unduh PDF. */
function PanelSK({ satkerId, skId, satker }) {
  const toast = useToast()
  const { data: sk } = useDoc(['satker', satkerId, 'sk', skId])
  const [proses, setProses] = useState(false)
  if (!sk) return null
  const jw = statusJangkaWaktu(sk.jangkaWaktu)
  async function unduh() {
    setProses(true)
    try {
      await unduhSK(sk, satker, await ambilAset(satkerId, sk.asetIds))
    } catch (err) {
      toast.galat(err)
    } finally {
      setProses(false)
    }
  }
  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 font-semibold text-slate-800"><Stamp size={15} /> Surat Keputusan {sk.nomor}</p>
          <p className="mt-0.5 text-xs text-slate-600">Tanggal {tanggalID(sk.tanggal)} · atas nama {sk.pemutus}{sk.ditetapkanNama ? ` · ditetapkan ${sk.ditetapkanNama}` : ''}</p>
          {sk.jangkaWaktu && <p className="mt-1 text-xs text-slate-600">Jangka waktu {tanggalID(sk.jangkaWaktu.mulai)} – {tanggalID(sk.jangkaWaktu.selesai)} {jw && <Badge tone={jw.tone}>{jw.label}</Badge>}</p>}
          {sk.ralat?.map((r, i) => <p key={i} className="mt-1 text-xs text-amber-700">Ralat: nomor {r.nomorLama} ({tanggalID(r.tanggalLama)}) — {r.alasan}</p>)}
        </div>
        <Button size="sm" variant="secondary" disabled={proses} onClick={unduh}><FileDown size={14} /> {proses ? 'Menyiapkan…' : 'Unduh SK (PDF)'}</Button>
      </div>
    </div>
  )
}

/** Langkah tindak lanjut satker setelah SK terbit, dikerjakan berurutan. */
function PanelTindakLanjut({ t, satkerId, aktor, bisa }) {
  const r = ringkasTindakLanjut(t.jenis, t.tindakLanjut)
  const tone = { belum: 'slate', proses: 'amber', selesai: 'teal' }[r.status]
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-700">Tindak lanjut</p>
        <Badge tone={tone}>{LABEL_STATUS_TL[r.status]}</Badge>
      </div>
      <ol className="space-y-2">
        {r.langkah.map((l, i) => (
          <li key={l.kode} className="flex gap-2 text-sm">
            {l.selesai ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-brand-600" /> : <Circle size={16} className="mt-0.5 shrink-0 text-slate-300" />}
            <div className="min-w-0 flex-1">
              <p className={l.selesai ? 'text-slate-800' : 'text-slate-500'}>{i + 1}. {l.label}</p>
              <RincianLangkah l={l} />
              {bisa && r.aktif?.kode === l.kode && <FormLangkah t={t} l={l} satkerId={satkerId} aktor={aktor} />}
            </div>
          </li>
        ))}
      </ol>
      {t.status === '3.1' && !bisa && r.aktif && <p className="mt-2 text-xs text-slate-400">Dikerjakan operator satker.</p>}
    </div>
  )
}

function RincianLangkah({ l }) {
  if (!l.selesai && !l.asetSelesai?.length) return null
  const teks = {
    otomatis: 'Dicatat otomatis saat SK terbit',
    dokumen: `Nomor ${l.nomor} · ${l.tanggal ? tanggalID(l.tanggal) : ''}`,
    lelang: `Risalah ${l.nomorRisalah} · limit ${rupiah(l.nilaiLimit)} · laku ${rupiah(l.hargaLaku)}`,
    billing: `Kode billing ${l.kode} · ${PERIODISITAS[l.periodisitas] || ''} · tagihan pertama ${rupiah(l.nilai)} dari ${rupiah(l.total)}`,
    setoran: `NTPN ${l.ntpn} · ${rupiah(l.nilai)} · ${l.tanggal ? tanggalID(l.tanggal) : ''} · tercatat di Buku PNBP`,
    bukukan: `${l.asetSelesai?.length || 0} aset dibukukan${l.tanggal ? ` · ${tanggalID(l.tanggal)}` : ''}`,
  }[l.tipe]
  return <p className="text-xs text-slate-500">{teks}{l.nama ? ` · ${l.nama}` : ''}</p>
}

function FormLangkah({ t, l, satkerId, aktor }) {
  const { ref } = useAuth()
  const toast = useToast()
  const konfirmasi = useKonfirmasi()
  const [f, setF] = useState({ tanggal: hariIni(), periodisitas: 'sekaligus', nilai: nilaiTagihan(t) || '' })
  const [proses, setProses] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function kirim(e) {
    e.preventDefault()
    if (l.tipe === 'bukukan' && !(await konfirmasi({ judul: 'Bukukan transaksi pengurangan?', pesan: `${t.asetIds?.length || 0} aset akan dikeluarkan dari pembukuan. Transaksi tidak dapat dihapus.`, ya: 'Bukukan' }))) return
    setProses(true)
    try {
      await kerjakanTindakLanjut({ satkerId, tiket: t, kode: l.kode, isi: f, aktor, ref })
      toast.sukses(`${l.label}: selesai.`)
    } catch (err) {
      toast.galat(err)
    } finally {
      setProses(false)
    }
  }
  const jadwal = l.tipe === 'billing' && Number(f.nilai) > 0 ? jadwalPembayaran(Number(f.nilai), t.data?.durasiBulan, t.jenis === 'penjualan' ? 'sekaligus' : f.periodisitas, f.tanggal) : []
  const tglInput = <Field label="Tanggal"><Input type="date" max={hariIni()} required value={f.tanggal} onChange={set('tanggal')} /></Field>
  return (
    <form onSubmit={kirim} className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3">
      {l.tipe === 'dokumen' && (
        <>
          <p className="text-xs text-slate-500">Unggah PDF berjenis <b>{l.dok}</b> di bagian Dokumen tiket, lalu catat nomornya.</p>
          <div className="grid gap-3 sm:grid-cols-2"><Field label={`Nomor ${l.dok}`}><Input required value={f.nomor || ''} onChange={set('nomor')} /></Field>{tglInput}</div>
        </>
      )}
      {l.tipe === 'lelang' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nilai limit (Rp)"><Input type="number" min="1" required value={f.nilaiLimit || ''} onChange={set('nilaiLimit')} /></Field>
          <Field label="Nomor risalah lelang (simulasi)"><Input required value={f.nomorRisalah || ''} onChange={set('nomorRisalah')} /></Field>
          <Field label="Harga laku (Rp)" hint="Tidak boleh di bawah nilai limit"><Input type="number" min="1" required value={f.hargaLaku || ''} onChange={set('hargaLaku')} /></Field>
          {tglInput}
        </div>
      )}
      {l.tipe === 'billing' && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Total PNBP (Rp)"><Input type="number" min="1" required value={f.nilai} onChange={set('nilai')} readOnly={t.jenis === 'penjualan'} /></Field>
            {t.jenis !== 'penjualan' && <Field label="Periodisitas"><Select value={f.periodisitas} onChange={set('periodisitas')} options={Object.entries(PERIODISITAS).map(([value, label]) => ({ value, label }))} /></Field>}
            {tglInput}
          </div>
          {jadwal.length > 1 && <p className="text-xs text-slate-500">Jadwal: {jadwal.map((j) => `${j.ke}) ${tanggalID(j.jatuhTempo)} ${rupiah(j.nilai)}`).join(' · ')}. Kode billing diterbitkan untuk tagihan pertama.</p>}
        </>
      )}
      {l.tipe === 'setoran' && (
        <>
          <p className="text-xs text-slate-500">Bayar kode billing <b className="font-mono">{t.tindakLanjut?.billing?.kode}</b> sebesar <b>{rupiah(t.tindakLanjut?.billing?.nilai)}</b>, lalu catat NTPN (simulasi, 16 karakter).</p>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="NTPN"><Input required maxLength={16} value={f.ntpn || ''} onChange={(e) => setF((x) => ({ ...x, ntpn: e.target.value.toUpperCase() }))} className="font-mono" /></Field>{tglInput}</div>
        </>
      )}
      {l.tipe === 'bukukan' && (
        <>
          <p className="text-xs text-slate-500">Transaksi {JENIS_USULAN[t.jenis]?.nama.toLowerCase()} dibukukan untuk setiap aset dengan dokumen sumber dari langkah sebelumnya.</p>
          <div className="max-w-xs">{tglInput}</div>
        </>
      )}
      <Button type="submit" size="sm" disabled={proses}>{proses ? 'Memproses…' : l.tipe === 'billing' ? 'Terbitkan kode billing' : l.tipe === 'bukukan' ? 'Bukukan' : 'Simpan langkah'}</Button>
    </form>
  )
}

function FormAksi({ t, aksi, satkerId, satker, analisKelas, pemutus, jalankan, selesai }) {
  const toast = useToast()
  const [catatan, setCatatan] = useState('')
  const [analisId, setAnalisId] = useState('')
  const [sk, setSk] = useState(aksi.kode === 'ralat'
    ? { nomor: t.keputusan?.nomorSK || '', tanggal: t.keputusan?.tanggal || hariIni() }
    : { nomor: `S-${String(Math.floor(Date.now() / 1000) % 10000).padStart(4, '0')}/KPKNL-SIM/${new Date().getFullYear()}`, tanggal: hariIni() })
  const [proses, setProses] = useState(false)
  const pilihanAnalis = analisKelas.filter((p) => p.satkerTugas?.includes(satkerId))
  async function kirim(e) {
    e.preventDefault()
    setProses(true)
    try {
      if (await jalankan({ catatan, sk, analis: pilihanAnalis.find((p) => p.id === analisId) })) selesai()
    } catch (err) {
      toast.galat(err)
    } finally {
      setProses(false)
    }
  }
  const pakaiSK = aksi.kode === 'setujui' || aksi.kode === 'ralat'
  return (
    <form onSubmit={kirim} className="space-y-4">
      {aksi.dari === aksi.ke
        ? <p className="text-sm text-slate-600">Status tetap <b>{STATUS_TIKET[aksi.dari].label}</b>; ralat tercatat di log status dan riwayat SK.</p>
        : <p className="text-sm text-slate-600">Status akan berpindah dari <b>{STATUS_TIKET[aksi.dari].label}</b> ke <b>{STATUS_TIKET[aksi.ke].label}</b>{STATUS_TIKET[aksi.ke].posisi ? <> dan tiket dipegang <b>{PERAN_TIKET[STATUS_TIKET[aksi.ke].posisi]}</b></> : ''}.</p>}
      {aksi.butuhAnalis && (
        pilihanAnalis.length
          ? <Field label="Analis KPKNL"><Select required value={analisId} onChange={(e) => setAnalisId(e.target.value)} placeholder="— pilih analis —" options={pilihanAnalis.map((p) => ({ value: p.id, label: p.nama || p.id }))} /></Field>
          : <Alert>Belum ada analis yang ditugaskan untuk {satker?.kode}. Tugaskan di menu Pengguna.</Alert>
      )}
      {pakaiSK && (
        <>
          {aksi.kode === 'setujui' && <Alert>Menurut matriks kewenangan, permohonan ini diputus oleh <b>{pemutus}</b>. Dalam simulasi, Anda menandatangani atas namanya.</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={aksi.kode === 'ralat' ? 'Nomor SK setelah ralat' : 'Nomor Surat Keputusan (simulasi)'}><Input required value={sk.nomor} onChange={(e) => setSk({ ...sk, nomor: e.target.value })} /></Field>
            <Field label="Tanggal SK"><Input type="date" required max={hariIni()} value={sk.tanggal} onChange={(e) => setSk({ ...sk, tanggal: e.target.value })} /></Field>
          </div>
        </>
      )}
      <Field label={aksi.kode === 'ralat' ? 'Alasan ralat (wajib, tercatat di log status)' : 'Catatan (wajib, tercatat di log status)'}><Textarea required value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder={aksi.kode === 'tarik_disposisi' ? 'Alasan penarikan (mis. analis melewati tenggat)' : aksi.kembali ? 'Apa yang perlu diperbaiki?' : 'Ringkasan pemeriksaan / pertimbangan'} /></Field>
      <div className="flex gap-2">
        <Button type="submit" variant={aksi.bahaya ? 'danger' : 'primary'} disabled={proses || !catatan.trim() || (aksi.butuhAnalis && !analisId)}>{proses ? 'Memproses…' : aksi.label}</Button>
        <Button type="button" variant="ghost" onClick={selesai}>Batal</Button>
      </div>
    </form>
  )
}
