'use client'
import { useCallback, useEffect, useState } from 'react'
import Shell from '@/components/Shell'
import { supabase } from '@/lib/supabase'
import { puedeComprar } from '@/lib/roles'
const clp = n => '$' + Number(n).toLocaleString('es-CL')
function Compras() {
  const [prov, setProv] = useState([]); const [ins, setIns] = useState([]); const [comp, setComp] = useState([])
  const [prop, setProp] = useState([]); const [ords, setOrds] = useState([]); const [msg, setMsg] = useState(null)
  const [proveedor, setProveedor] = useState(''); const [sel, setSel] = useState({})
  const cargar = useCallback(async () => {
    setProv((await supabase.from('proveedores').select('*').order('nombre')).data || [])
    setIns((await supabase.from('insumos').select('id,sku,nombre').order('nombre')).data || [])
    setComp((await supabase.from('v_comparacion_proveedores').select('*').order('insumo')).data || [])
    setProp((await supabase.from('v_propuesta_compra').select('*')).data || [])
    setOrds((await supabase.from('ordenes_compra').select('*, proveedores(nombre)').order('fecha', { ascending: false })).data || [])
  }, [])
  useEffect(() => { cargar() }, [cargar])
  const ok = t => setMsg({ t }), fail = e => setMsg({ t: e.message, err: true })
  async function envio(e, fn, exito) { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const { error } = await fn(f); if (error) return fail(error); ok(exito); e.target.reset(); cargar() }
  const minPrecio = i => Math.min(...comp.filter(c => c.insumo_id === i).map(c => c.precio))
  async function crearOrden(e) {
    e.preventDefault()
    const items = prop.filter(p => sel[p.insumo_id]?.on !== false).map(p => ({ insumo_id: p.insumo_id, cantidad: +(sel[p.insumo_id]?.cant ?? p.sugerido) }))
    const { error } = await supabase.rpc('crear_orden_compra', { p_proveedor: proveedor, p_items: items })
    if (error) return fail(error); ok('Orden creada en borrador'); setSel({}); cargar()
  }
  async function pdf(id) {
    const { data, error } = await supabase.functions.invoke('orden-pdf', { body: { orden_id: id } })
    if (error || data?.error) return fail(new Error(data?.error || 'No se pudo generar el PDF')); window.open(data.url, '_blank')
  }
  const emitir = async id => { const { error } = await supabase.from('ordenes_compra').update({ estado: 'emitida' }).eq('id', id); error ? fail(error) : (ok('Orden emitida'), cargar()) }
  const optI = ins.map(i => <option key={i.id} value={i.id}>{i.sku} — {i.nombre}</option>), optP = prov.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)
  return (<>
    {msg && <p className={'msg' + (msg.err ? ' err' : '')} role="status">{msg.t}</p>}
    <div className="grid2">
      <section><h2>Nuevo proveedor</h2><form onSubmit={e => envio(e, f => supabase.from('proveedores').insert({ nombre: f.nombre, contacto: f.contacto, lead_time_dias: +f.lead }), 'Proveedor creado')}>
        <label>Nombre<input name="nombre" required /></label><label>Contacto<input name="contacto" /></label>
        <label>Días de entrega<input name="lead" type="number" min="0" defaultValue="3" /></label><button>Crear proveedor</button></form></section>
      <section><h2>Precio de un insumo</h2><form onSubmit={e => envio(e, f => supabase.from('precios_proveedor').upsert({ proveedor_id: f.prov, insumo_id: f.ins, precio: +f.precio }, { onConflict: 'proveedor_id,insumo_id' }), 'Precio guardado')}>
        <label>Proveedor<select name="prov" required>{optP}</select></label><label>Insumo<select name="ins" required>{optI}</select></label>
        <label>Precio unitario<input name="precio" type="number" min="1" step="any" required /></label><button>Guardar precio</button></form></section></div>
    <section><h2>Comparación de proveedores</h2><div className="wrap"><table><thead><tr><th>Insumo</th><th>Proveedor</th><th>Precio</th><th>Entrega</th></tr></thead>
      <tbody>{comp.map(c => <tr key={c.insumo_id + c.proveedor_id} className={c.precio === minPrecio(c.insumo_id) ? 'low' : ''}><td>{c.insumo}</td><td>{c.proveedor}</td><td>{clp(c.precio)}</td><td>{c.lead_time_dias} días</td></tr>)}
        {!comp.length && <tr><td colSpan="4" className="muted">Registra precios para comparar proveedores.</td></tr>}</tbody></table></div>
      <p className="muted">Resaltado: el precio más bajo de cada insumo.</p></section>
    <section><h2>Nueva orden de compra</h2>
      <p className="muted">Sugerencia según stock bajo el punto de reorden y consumo de los últimos 30 días.</p>
      {prop.length ? <form onSubmit={crearOrden} style={{ display: 'grid' }}>
        <label>Proveedor<select value={proveedor} onChange={e => setProveedor(e.target.value)} required><option value="">Elige un proveedor</option>{optP}</select></label>
        <div className="wrap"><table><thead><tr><th></th><th>Insumo</th><th>Stock</th><th>Cantidad</th></tr></thead><tbody>{prop.map(p => <tr key={p.insumo_id}>
          <td><input type="checkbox" defaultChecked onChange={e => setSel(s => ({ ...s, [p.insumo_id]: { ...s[p.insumo_id], on: e.target.checked } }))} aria-label={'Incluir ' + p.nombre} /></td>
          <td>{p.nombre}</td><td>{p.stock}</td><td><input type="number" min="1" defaultValue={p.sugerido} style={{ minWidth: 80 }} onChange={e => setSel(s => ({ ...s, [p.insumo_id]: { ...s[p.insumo_id], cant: e.target.value } }))} /></td></tr>)}</tbody></table></div>
        <button>Crear orden en borrador</button></form> : <p className="muted">Ningún insumo necesita reposición ahora.</p>}</section>
    <section><h2>Órdenes de compra</h2><div className="wrap"><table><thead><tr><th>Fecha</th><th>Proveedor</th><th>Estado</th><th>Total</th><th></th></tr></thead>
      <tbody>{ords.map(o => <tr key={o.id}><td>{new Date(o.fecha).toLocaleDateString('es-CL')}</td><td>{o.proveedores?.nombre}</td><td>{o.estado}</td><td>{clp(o.total)}</td>
        <td><button onClick={() => pdf(o.id)}>Descargar PDF</button>{' '}{o.estado === 'borrador' && <button className="ghost" style={{ color: '#0f6e6e', borderColor: '#0f6e6e' }} onClick={() => emitir(o.id)}>Emitir orden</button>}</td></tr>)}
        {!ords.length && <tr><td colSpan="5" className="muted">Aún no hay órdenes.</td></tr>}</tbody></table></div></section>
  </>)
}
export default function Page() { return <Shell>{p => (puedeComprar(p.rol) ? <Compras /> : <p>No tienes acceso a esta sección.</p>)}</Shell> }
