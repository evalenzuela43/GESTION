'use client'
import { useEffect, useState } from 'react'
import Shell from '@/components/Shell'
import { supabase } from '@/lib/supabase'
import { ROLES } from '@/lib/roles'
function Usuarios() {
  const [rows, setRows] = useState([])
  const cargar = async () => { const { data } = await supabase.from('usuarios').select('*').order('email'); setRows(data || []) }
  useEffect(() => { cargar() }, [])
  const cambiar = async (id, campo, valor) => { await supabase.from('usuarios').update({ [campo]: valor }).eq('id', id); cargar() }
  return <section><h2>Usuarios y roles</h2><div className="wrap"><table><thead><tr><th>Correo</th><th>Rol</th><th>Activo</th></tr></thead>
    <tbody>{rows.map(u => <tr key={u.id}><td>{u.email}</td>
      <td><select value={u.rol} onChange={e => cambiar(u.id, 'rol', e.target.value)}>{ROLES.map(r => <option key={r}>{r}</option>)}</select></td>
      <td><input type="checkbox" checked={u.activo} onChange={e => cambiar(u.id, 'activo', e.target.checked)} /></td></tr>)}</tbody></table></div></section>
}
export default function Page() { return <Shell>{p => (p.rol === 'admin' ? <Usuarios /> : <p>Solo el administrador gestiona usuarios.</p>)}</Shell> }
