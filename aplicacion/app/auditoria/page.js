'use client'
import { useEffect, useState } from 'react'
import Shell from '@/components/Shell'
import { supabase } from '@/lib/supabase'
function Aud() {
  const [rows, setRows] = useState([]); const [tabla, setTabla] = useState('')
  useEffect(() => { (async () => { let q = supabase.from('auditoria').select('*').order('fecha', { ascending: false }).limit(100)
    if (tabla) q = q.eq('tabla_afectada', tabla); const { data } = await q; setRows(data || []) })() }, [tabla])
  return <section><h2>Registro de auditoría</h2>
    <label>Tabla<select value={tabla} onChange={e => setTabla(e.target.value)}><option value="">Todas</option>
      {['insumos', 'lotes', 'movimientos', 'alertas', 'usuarios', 'ordenes_compra'].map(t => <option key={t}>{t}</option>)}</select></label>
    <div className="wrap"><table><thead><tr><th>Fecha</th><th>Tabla</th><th>Acción</th><th>Usuario</th><th>Detalle</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.id}><td>{new Date(r.fecha).toLocaleString('es-CL')}</td><td>{r.tabla_afectada}</td><td>{r.accion}</td>
        <td>{r.usuario_id?.slice(0, 8) || 'sistema'}</td><td><code>{JSON.stringify(r.datos_json).slice(0, 90)}</code></td></tr>)}</tbody></table></div></section>
}
export default function Page() { return <Shell>{p => (['admin', 'auditor'].includes(p.rol) ? <Aud /> : <p>No tienes acceso a esta sección.</p>)}</Shell> }
