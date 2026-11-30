'use client'
import { useCallback, useEffect, useState } from 'react'
import Shell from '@/components/Shell'
import { supabase } from '@/lib/supabase'
import { puedeEscribirInventario, veAlertas } from '@/lib/roles'

function Inventario({ perfil }) {
  const [stock, setStock] = useState([]); const [alertas, setAlertas] = useState([]); const [msg, setMsg] = useState(null); const [kpi, setKpi] = useState(null); const [mermas, setMermas] = useState([])
  const escribe = puedeEscribirInventario(perfil.rol), alertasOk = veAlertas(perfil.rol)
  const cargar = useCallback(async () => {
    const { data } = await supabase.from('v_stock').select('*').order('nombre'); setStock(data || [])
    const k = await supabase.from('v_kpi').select('*').single(); setKpi(k.data)
    const m = await supabase.from('v_mermas').select('*'); setMermas(m.data || [])
    if (alertasOk) { const r = await supabase.from('alertas').select('*, insumos(nombre)').eq('estado', 'pendiente').order('fecha', { ascending: false }); setAlertas(r.data || []) }
  }, [alertasOk])
  useEffect(() => {
    cargar()
    const ch = supabase.channel('inv').on('postgres_changes', { event: '*', schema: 'public', table: 'lotes' }, cargar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'alertas' }, cargar).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [cargar])
  const ok = (t) => setMsg({ t }), fail = (e) => setMsg({ t: e.message, err: true })
  async function accion(e, fn, exito) { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const { error } = await fn(f); if (error) return fail(error); ok(exito); e.target.reset(); cargar() }
  const opts = stock.map(s => <option key={s.id} value={s.id}>{s.sku} — {s.nombre}</option>)
  return (<>
    {msg && <p className={'msg' + (msg.err ? ' err' : '')} role="status">{msg.t}</p>}
    {kpi && <section><h2>Resumen</h2><p>{kpi.total_insumos} insumos registrados · {kpi.bajo_minimo} en o bajo el mínimo · {kpi.por_vencer} con lotes que vencen en 30 días · {kpi.unidades_vencidas} unidades vencidas en bodega.</p>
      {mermas.length > 0 && <div className="wrap"><table><thead><tr><th>Merma: insumo</th><th>Lote</th><th>Venció</th><th>Unidades</th></tr></thead>
        <tbody>{mermas.map(m => <tr key={m.sku + m.numero_lote}><td>{m.nombre}</td><td>{m.numero_lote}</td><td>{m.fecha_vencimiento}</td><td>{m.cantidad_actual}</td></tr>)}</tbody></table></div>}</section>}
    <section><h2>Stock actual</h2><div className="wrap"><table>
      <thead><tr><th>SKU</th><th>Insumo</th><th>Stock</th><th>Mínimo</th><th>Próximo vencimiento</th></tr></thead>
      <tbody>{stock.map(s => <tr key={s.id} className={s.stock <= s.umbral_minimo ? 'low' : ''}>
        <td>{s.sku}</td><td>{s.nombre}</td><td>{s.stock}</td><td>{s.umbral_minimo}</td><td>{s.prox_venc || '—'}</td></tr>)}
        {!stock.length && <tr><td colSpan="5" className="muted">Aún no hay insumos. {escribe ? 'Crea el primero abajo.' : ''}</td></tr>}</tbody></table></div>
      <p className="muted">Las filas resaltadas están en o bajo el stock mínimo. La tabla se actualiza sola.</p></section>
    {alertasOk && <section><h2>Alertas pendientes</h2>
      <button onClick={async () => { const { data, error } = await supabase.rpc('generar_alertas'); error ? fail(error) : ok(`${data} alertas nuevas`) ; cargar() }}>Revisar alertas ahora</button>
      <ul>{alertas.map(a => <li key={a.id}>{a.tipo === 'stock_minimo' ? 'Stock bajo' : 'Lote por vencer'}: {a.insumos?.nombre}{' '}
        <button className="ghost" style={{ color: '#0f6e6e', borderColor: '#0f6e6e' }} onClick={async () => { await supabase.from('alertas').update({ estado: 'atendida' }).eq('id', a.id); cargar() }}>Marcar atendida</button></li>)}
        {!alertas.length && <li className="muted">Sin alertas pendientes.</li>}</ul></section>}
    {escribe && <div className="grid2">
      <section><h2>Ingresar lote</h2><form onSubmit={e => accion(e, f => supabase.rpc('registrar_ingreso', { p_insumo: f.insumo, p_numero: f.numero, p_venc: f.venc, p_cantidad: +f.cantidad }), 'Lote ingresado')}>
        <label>Insumo<select name="insumo" required>{opts}</select></label><label>N° de lote<input name="numero" required /></label>
        <label>Vence<input name="venc" type="date" required /></label><label>Cantidad<input name="cantidad" type="number" min="1" required /></label><button>Ingresar lote</button></form></section>
      <section><h2>Registrar salida (FEFO)</h2><form onSubmit={e => accion(e, f => supabase.rpc('registrar_salida', { p_insumo: f.insumo, p_cantidad: +f.cantidad, p_just: f.just }), 'Salida registrada')}>
        <label>Insumo<select name="insumo" required>{opts}</select></label><label>Cantidad<input name="cantidad" type="number" min="1" required /></label>
        <label>Motivo<input name="just" required /></label><button>Registrar salida</button></form>
        <p className="muted">Descuenta primero del lote que vence antes.</p></section>
      <section><h2>Nuevo insumo</h2><form onSubmit={e => accion(e, f => supabase.from('insumos').insert({ sku: f.sku, nombre: f.nombre, categoria: f.categoria, umbral_minimo: +f.min, umbral_reorden: +f.reorden }), 'Insumo creado')}>
        <label>SKU<input name="sku" required /></label><label>Nombre<input name="nombre" required /></label><label>Categoría<input name="categoria" /></label>
        <label>Mínimo<input name="min" type="number" min="0" defaultValue="0" /></label><label>Reorden<input name="reorden" type="number" min="0" defaultValue="0" /></label><button>Crear insumo</button></form></section></div>}
  </>)
}
export default function Page() { return <Shell>{p => <Inventario perfil={p} />}</Shell> }
