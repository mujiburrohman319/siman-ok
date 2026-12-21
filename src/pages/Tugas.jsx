import { useState } from 'react'
import { Inbox } from 'lucide-react'
import { useTugasSaya } from '../lib/tugas.js'
import { PERAN_TIKET, STATUS_TIKET, lamaTiket } from '../lib/tiket.js'
import TiketDetail, { BadgeStatusTiket } from '../components/TiketDetail.jsx'
import { Badge, Button, Card, Kosong, Modal, PageHeader, Table, Td } from '../components/ui.jsx'
import { AntreanRKBMN } from '../components/RKBMNBerjenjang.jsx'

export default function Tugas() {
  const tugas = useTugasSaya()
  const [buka, setBuka] = useState(null)
  const lewat = (t) => t.statusSejak && Date.now() - t.statusSejak.toMillis() > 2 * 864e5
  return (
    <>
      <PageHeader title="Tugas Saya" desc="Tiket yang sedang menunggu tindakan Anda, diurutkan dari yang paling lama menunggu. Setiap tindakan wajib disertai catatan dan tercatat di log status." />
      <div className="mb-5"><AntreanRKBMN /></div>
      <Card icon={Inbox} title={`${tugas.length} tiket menunggu`}>
        {!tugas.length ? <Kosong icon={Inbox}>Tidak ada tiket yang menunggu tindakan Anda.</Kosong> : (
          <Table head={['Nomor', 'Usulan', 'Status', 'Peran Anda', 'Menunggu', '']}>
            {tugas.map((t) => (
              <tr key={`${t.satkerId}-${t.id}`} className="cursor-pointer" onClick={() => setBuka(t)}>
                <Td className="whitespace-nowrap font-mono text-xs">{t.nomor}</Td>
                <Td>{t.judul}</Td>
                <Td><BadgeStatusTiket s={t.status} /></Td>
                <Td className="text-xs">{PERAN_TIKET[t.peranSaya]}</Td>
                <Td className="whitespace-nowrap">{t.statusSejak ? <span className={lewat(t) ? 'font-medium text-rose-700' : ''}>{lamaTiket(t.statusSejak.toMillis())}</span> : '…'}{lewat(t) && <span className="ml-1.5"><Badge tone="rose">lewat 2 hari</Badge></span>}</Td>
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
