// Tugas Saya: tiket yang sedang dipegang peran pengguna (lihat src/lib/tiket.js).
// - operator/KPB: tiket satkernya yang posisinya operator/kpb (sesuai peran)
// - analis: tiket yang didisposisikan kepadanya dan berstatus Analisis (collection group)
// - koordinator (dosen): semua tiket berposisi koordinator (collection group)
import { useEffect, useMemo, useState } from 'react'
import { collection, collectionGroup, onSnapshot, query, where } from 'firebase/firestore'
import { db } from './firebase.js'
import { useAuth } from './auth.jsx'
import { useSatker } from './satker.jsx'
import { peranDi } from './tiket.js'

function useKueri(buat, deps) {
  const [data, setData] = useState([])
  useEffect(() => {
    const q = buat()
    if (!q) { setData([]); return }
    return onSnapshot(q, (s) => setData(s.docs.map((d) => ({ id: d.id, satkerId: d.ref.parent.parent.id, ...d.data() }))), () => setData([]))
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return data
}

export function useTugasSaya() {
  const { user, profil, isStaff } = useAuth()
  const { satker } = useSatker()
  const sid = !isStaff ? profil?.satkerId : null
  const peran = useMemo(() => (sid && satker ? peranDi(user.uid, { ...satker, id: sid }) : []), [sid, satker, user.uid])
  const milikSatker = useKueri(() => (sid ? query(collection(db, 'satker', sid, 'tiket'), where('posisi', 'in', ['operator', 'kpb'])) : null), [sid])
  const sebagaiAnalis = useKueri(() => (user && !isStaff ? query(collectionGroup(db, 'tiket'), where('analisUid', '==', user.uid)) : null), [user?.uid, isStaff])
  const sebagaiKoordinator = useKueri(() => (isStaff ? query(collectionGroup(db, 'tiket'), where('posisi', '==', 'koordinator')) : null), [isStaff])
  return useMemo(() => [
    ...milikSatker.filter((t) => peran.includes(t.posisi)).map((t) => ({ ...t, peranSaya: t.posisi })),
    ...sebagaiAnalis.filter((t) => t.status === '2.2').map((t) => ({ ...t, peranSaya: 'analis' })),
    ...sebagaiKoordinator.map((t) => ({ ...t, peranSaya: 'koordinator' })),
  ].sort((a, b) => (a.statusSejak?.seconds || 0) - (b.statusSejak?.seconds || 0)), [milikSatker, sebagaiAnalis, sebagaiKoordinator, peran])
}
