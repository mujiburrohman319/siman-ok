import { useState } from 'react'
import { Inbox } from 'lucide-react'
import { useTugasSaya } from '../lib/tugas.js'
import { PERAN_TIKET, STATUS_TIKET, lamaTiket } from '../lib/tiket.js'
import TiketDetail, { BadgeStatusTiket, BadgeTenggat } from '../components/TiketDetail.jsx'
import { Button, Card, Kosong, Modal, PageHeader, Table, Td } from '../components/ui.jsx'
import { AntreanRKBMN } from '../components/RKBMNBerjenjang.jsx'

export default function Tugas() {
  const tugas = useTugasSaya()
  const [buka, setBuka] = useState(null)
  return (
    <>
      <PageHeader title="Tugas Saya" desc="Tiket yang sedang menunggu tindakan Anda, diurutkan dari yang paling lama menunggu. Penanda tenggat mengikuti batas jam per status di Referensi. Setiap tindakan wajib disertai catatan dan tercatat di log status." />
      <div className="mb-5"><AntreanRKBMN /></div>
      <Card icon={Inbox} title={`${tugas.length} tiket menunggu`}>
        {!tugas.length ? <Kosong icon={Inbox}>Tidak ada tiket yang menunggu tindakan Anda.</Kosong> : (
          <Table head={['Nomor', 'Usulan', 'Status', 'Peran Anda', 'Menunggu', '']}>
            {tugas.map((t) => (
              <tr key={`${t.satkerId}-${t.id}`} className="cursor-pointer" onClick={() => setBuka(t)}>
                <Td className="whitespace-nowrap font-mono text-xs">{t.nomor}</Td>
                <Td>{t.judul}</Td>
                <Td><BadgeStatusTiket s={t.status} /></Td>
                <Td className="text-xs">{PERAN_TIKET[t.peranSaya]}{t.pengawasan && <span className="mt-0.5 block text-rose-700">Analis lewat tenggat: tarik atau ambil alih</span>}</Td>
                <Td className="whitespace-nowrap">{t.statusSejak ? lamaTiket(t.statusSejak.toMillis()) : '…'} <BadgeTenggat t={t} /></Td>
                <Td><Button size="sm" variant="secondary">Tindak lanjuti</Button></Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Modal open={!!buka} onClose={() => setBuka(null)} wide title={buka ? `${buka.nomor} · ${STATUS_TIKET[buka.status]?.label}` : ''}>
        {buka && <TiketDetail satkerId={buka.satkerId} tiketId={buka.id} />}
      </Modal>
    </>
  )
}
