// Pruebas de integración automatizadas contra Supabase: reglas de negocio, seguridad por rol,
// casos borde, concurrencia y carga ligera. Genera un informe "esperado vs obtenido".
// Uso: node --env-file=.env.test tests/integracion.mjs
import { createClient } from '@supabase/supabase-js'
import { mkdirSync, writeFileSync } from 'node:fs'

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, TEST_EMAIL } = process.env
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !TEST_EMAIL) {
  console.error('Faltan variables. Copia .env.test.example a .env.test y complétalo.'); process.exit(1)
}
const opts = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, opts)
const cliente = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts)
const PASS = 'Prueba#12345', RUN = Date.now().toString(36)
const dias = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const msg = r => r?.error?.message ?? ''
const resultados = []

async function caso(id, tipo, descripcion, esperado, fn) {
  const t0 = performance.now(); let ok = false, obtenido
  try { ({ ok, obtenido } = await fn()) } catch (e) { obtenido = 'Excepción: ' + (e.message || e) }
  resultados.push({ id, tipo, descripcion, esperado, obtenido, ok, ms: Math.round(performance.now() - t0) })
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${id}  ${descripcion}`)
}

async function usuario(rol) {
  const [local, dominio] = TEST_EMAIL.split('@'); const email = `${local}+qa_${rol}@${dominio}`
  let id; const c = await admin.auth.admin.createUser({ email, password: PASS, email_confirm: true })
  if (c.error) {
    const l = await admin.auth.admin.listUsers({ perPage: 200 }); id = l.data?.users.find(u => u.email === email)?.id
    if (!id) throw new Error(`No se pudo crear ${email}: ${c.error.message}`)
  } else id = c.data.user.id
  await admin.from('usuarios').update({ rol, activo: true }).eq('id', id)
  const cli = cliente(); const s = await cli.auth.signInWithPassword({ email, password: PASS })
  if (s.error) throw new Error(`Login ${rol}: ${s.error.message}`)
  return { cli, id }
}

async function limpiar() {
  const ins = (await admin.from('insumos').select('id').like('sku', 'TEST-%')).data?.map(x => x.id) ?? []
  if (ins.length) {
    const lotes = (await admin.from('lotes').select('id').in('insumo_id', ins)).data?.map(x => x.id) ?? []
    const dets = (await admin.from('ordenes_compra_detalle').select('id,orden_id').in('insumo_id', ins)).data ?? []
    if (dets.length) {
      await admin.from('ordenes_compra_detalle').delete().in('id', dets.map(d => d.id))
      await admin.from('ordenes_compra').delete().in('id', [...new Set(dets.map(d => d.orden_id))])
    }
    if (lotes.length) await admin.from('movimientos').delete().in('lote_id', lotes)
    await admin.from('alertas').delete().in('insumo_id', ins)
    await admin.from('lotes').delete().in('insumo_id', ins)
    await admin.from('insumos').delete().in('id', ins)
  }
  await admin.from('proveedores').delete().like('nombre', 'TEST-%')
}

const U = {}; let insumo, insumoB, prov
const stock = async () => (await admin.from('v_stock').select('stock').eq('id', insumo).single()).data?.stock
const lote = async n => (await admin.from('lotes').select('cantidad_actual').eq('insumo_id', insumo).eq('numero_lote', n).single()).data?.cantidad_actual
const ing = (u, num, dv, cant) => U[u].cli.rpc('registrar_ingreso', { p_insumo: insumo, p_numero: num, p_venc: dv, p_cantidad: cant })
const sal = (u, cant) => U[u].cli.rpc('registrar_salida', { p_insumo: insumo, p_cantidad: cant, p_just: 'prueba' })

try {
  for (const r of ['admin', 'bodega', 'comprador', 'auditor']) U[r] = await usuario(r)
  const sku = `TEST-${RUN}`

  await caso('CP01', 'Funcional', 'Bodega crea un insumo', 'Insumo creado sin error', async () => {
    const r = await U.bodega.cli.from('insumos').insert({ sku, nombre: 'Insumo de prueba', categoria: 'Prueba', umbral_minimo: 5, umbral_reorden: 20 }).select().single()
    insumo = r.data?.id; return { ok: !r.error && !!insumo, obtenido: r.error ? msg(r) : `Creado ${sku}` } })
  await caso('CP02', 'Seguridad', 'Auditor intenta crear un insumo', 'Rechazado por RLS', async () => {
    const r = await U.auditor.cli.from('insumos').insert({ sku: sku + '-X', nombre: 'No debe existir' })
    return { ok: !!r.error, obtenido: r.error ? msg(r) : 'Se creó (incorrecto)' } })
  await caso('CP03', 'Funcional', 'Ingreso de lote válido (10 u., vence en 30 días)', 'Sin error; stock = 10', async () => {
    const r = await ing('bodega', 'A', dias(30), 10); const s = await stock()
    return { ok: !r.error && s === 10, obtenido: r.error ? msg(r) : `stock = ${s}` } })
  await caso('CP04', 'Borde', 'Ingreso con cantidad 0', 'Error "mayor a 0"', async () => {
    const r = await ing('bodega', 'Z0', dias(30), 0); return { ok: /mayor a 0/.test(msg(r)), obtenido: msg(r) || 'Sin error (incorrecto)' } })
  await caso('CP05', 'Borde', 'Ingreso con fecha de vencimiento pasada', 'Error "fecha futura"', async () => {
    const r = await ing('bodega', 'Z1', dias(-1), 5); return { ok: /futura/.test(msg(r)), obtenido: msg(r) || 'Sin error (incorrecto)' } })
  await caso('CP06', 'Seguridad', 'Auditor intenta ingresar un lote', 'Error "Sin permiso"', async () => {
    const r = await ing('auditor', 'Z2', dias(30), 5); return { ok: /Sin permiso/.test(msg(r)), obtenido: msg(r) || 'Sin error (incorrecto)' } })
  await caso('CP07', 'Funcional', 'Salida FEFO: lote A (10, vence antes) y lote B (20, vence después); salida de 15', 'A = 0 y B = 15', async () => {
    await ing('bodega', 'B', dias(90), 20); const r = await sal('bodega', 15); const [a, b] = [await lote('A'), await lote('B')]
    return { ok: !r.error && a === 0 && b === 15, obtenido: r.error ? msg(r) : `A = ${a}, B = ${b}` } })
  await caso('CP08', 'Borde', 'Salida mayor al stock (999 con stock 15)', 'Error "Stock insuficiente" y stock intacto (15)', async () => {
    const r = await sal('bodega', 999); const s = await stock()
    return { ok: /Stock insuficiente/.test(msg(r)) && s === 15, obtenido: `${msg(r) || 'Sin error'}; stock = ${s}` } })
  await caso('CP09', 'Borde', 'Salida con cantidad negativa', 'Error "mayor a 0"', async () => {
    const r = await sal('bodega', -5); return { ok: /mayor a 0/.test(msg(r)), obtenido: msg(r) || 'Sin error (incorrecto)' } })
  await caso('CP10', 'Seguridad', 'Bodega modifica lotes directamente (saltándose la función)', 'Rechazado y stock intacto (15)', async () => {
    const r = await U.bodega.cli.from('lotes').update({ cantidad_actual: 9999 }).eq('insumo_id', insumo); const s = await stock()
    return { ok: !!r.error && s === 15, obtenido: `${msg(r) || 'Sin error'}; stock = ${s}` } })
  await caso('CP11', 'Seguridad', 'Bodega lee la tabla de auditoría', '0 filas visibles', async () => {
    const r = await U.bodega.cli.from('auditoria').select('id').limit(5); const n = r.data?.length ?? 0
    return { ok: n === 0, obtenido: r.error ? msg(r) : `${n} filas` } })
  await caso('CP12', 'Funcional', 'Auditor lee la tabla de auditoría', 'Al menos 1 fila', async () => {
    const r = await U.auditor.cli.from('auditoria').select('id').limit(5); const n = r.data?.length ?? 0
    return { ok: n > 0, obtenido: r.error ? msg(r) : `${n} filas` } })
  await caso('CP13', 'Seguridad', 'Bodega intenta escribir en auditoría', 'Rechazado', async () => {
    const r = await U.bodega.cli.from('auditoria').insert({ tabla_afectada: 'x', accion: 'x' })
    return { ok: !!r.error, obtenido: r.error ? msg(r) : 'Se escribió (incorrecto)' } })
  await caso('CP14', 'Seguridad', 'Bodega intenta subirse a rol admin', 'Rol sigue siendo bodega', async () => {
    await U.bodega.cli.from('usuarios').update({ rol: 'admin' }).eq('id', U.bodega.id)
    const rol = (await admin.from('usuarios').select('rol').eq('id', U.bodega.id).single()).data?.rol
    return { ok: rol === 'bodega', obtenido: `rol = ${rol}` } })
  await caso('CP15', 'Funcional', 'Admin cambia el rol de un usuario', 'Rol actualizado', async () => {
    const r = await U.admin.cli.from('usuarios').update({ rol: 'auditor' }).eq('id', U.comprador.id).select()
    const ok = r.data?.[0]?.rol === 'auditor'; await admin.from('usuarios').update({ rol: 'comprador' }).eq('id', U.comprador.id)
    return { ok, obtenido: r.error ? msg(r) : `rol = ${r.data?.[0]?.rol ?? 'sin cambio'}` } })
  await caso('CP16', 'Funcional', 'Alerta de stock mínimo e idempotencia (stock baja a 4, mínimo 5)', 'Una sola alerta aunque se ejecute 2 veces', async () => {
    await sal('bodega', 11); await U.bodega.cli.rpc('generar_alertas'); await U.bodega.cli.rpc('generar_alertas')
    const n = (await admin.from('alertas').select('id').eq('insumo_id', insumo).eq('tipo', 'stock_minimo').eq('estado', 'pendiente')).data?.length
    return { ok: n === 1, obtenido: `${n} alerta(s)` } })
  await caso('CP17', 'Funcional', 'Comprador crea orden: total calculado en servidor (3 u. a $100)', 'Total = 300', async () => {
    const p = await U.comprador.cli.from('proveedores').insert({ nombre: `TEST-prov-${RUN}`, lead_time_dias: 2 }).select().single(); prov = p.data?.id
    await U.comprador.cli.from('precios_proveedor').insert({ proveedor_id: prov, insumo_id: insumo, precio: 100 })
    const o = await U.comprador.cli.rpc('crear_orden_compra', { p_proveedor: prov, p_items: [{ insumo_id: insumo, cantidad: 3 }] })
    const t = o.data ? (await U.comprador.cli.from('ordenes_compra').select('total').eq('id', o.data).single()).data?.total : null
    return { ok: Number(t) === 300, obtenido: o.error ? msg(o) : `total = ${t}` } })
  await caso('CP18', 'Borde', 'Orden con un insumo sin precio del proveedor', 'Error "no tiene precio"', async () => {
    const b = await U.bodega.cli.from('insumos').insert({ sku: sku + '-B', nombre: 'Sin precio' }).select().single(); insumoB = b.data?.id
    const o = await U.comprador.cli.rpc('crear_orden_compra', { p_proveedor: prov, p_items: [{ insumo_id: insumoB, cantidad: 1 }] })
    return { ok: /no tiene precio/.test(msg(o)), obtenido: msg(o) || 'Sin error (incorrecto)' } })
  await caso('CP19', 'Seguridad', 'Bodega intenta crear una orden de compra', 'Error "Sin permiso"', async () => {
    const o = await U.bodega.cli.rpc('crear_orden_compra', { p_proveedor: prov, p_items: [{ insumo_id: insumo, cantidad: 1 }] })
    return { ok: /Sin permiso/.test(msg(o)), obtenido: msg(o) || 'Sin error (incorrecto)' } })
  await caso('CP20', 'Seguridad', 'Usuario anónimo (sin sesión) lee insumos', 'Sin acceso (error o 0 filas)', async () => {
    const r = await cliente().from('insumos').select('id').limit(5); const n = r.data?.length ?? 0
    return { ok: !!r.error || n === 0, obtenido: r.error ? msg(r) : `${n} filas` } })
  await caso('CP21', 'Seguridad', 'Comprador lee movimientos de bodega', '0 filas visibles', async () => {
    const r = await U.comprador.cli.from('movimientos').select('id').limit(5); const n = r.data?.length ?? 0
    return { ok: n === 0, obtenido: r.error ? msg(r) : `${n} filas` } })
  await caso('CP22', 'Concurrencia', 'Dos salidas simultáneas de 8 u. con 14 disponibles', 'Exactamente una exitosa; stock final 6; nunca negativo', async () => {
    await ing('bodega', 'C', dias(60), 10)
    const [a, b] = await Promise.all([sal('bodega', 8), sal('bodega', 8)]); const exitos = [a, b].filter(r => !r.error).length; const s = await stock()
    return { ok: exitos === 1 && s === 6, obtenido: `${exitos} exitosa(s); stock final = ${s}` } })
  await caso('CP23', 'Rendimiento', '30 lecturas concurrentes de la vista de stock (RNF04: p95 < 500 ms)', 'p95 < 500 ms, sin errores', async () => {
    const lat = await Promise.all(Array.from({ length: 30 }, async () => { const t = performance.now(); const r = await U.bodega.cli.from('v_stock').select('*'); return { ms: performance.now() - t, err: !!r.error } }))
    const o = lat.map(x => x.ms).sort((x, y) => x - y); const p95 = Math.round(o[Math.floor(o.length * 0.95) - 1]); const errs = lat.filter(x => x.err).length
    return { ok: p95 < 500 && errs === 0, obtenido: `p95 = ${p95} ms; máx = ${Math.round(o.at(-1))} ms; errores = ${errs}` } })
} catch (e) { console.error('\nNo se pudo preparar el entorno de pruebas:', e.message) }
finally { try { await limpiar() } catch (e) { console.error('Limpieza parcial:', e.message) } }

const ok = resultados.filter(r => r.ok).length, total = resultados.length
const fecha = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
const md = [`# Resultados de pruebas de integración (${new Date().toLocaleString('es-CL')})`, '',
  `Total: ${total} casos. Aprobados: ${ok}. Fallidos: ${total - ok}. Cumplimiento: ${total ? Math.round(ok * 100 / total) : 0}%.`, '',
  '| ID | Tipo | Caso | Resultado esperado | Resultado obtenido | Estado | ms |', '|---|---|---|---|---|---|---|',
  ...resultados.map(r => `| ${r.id} | ${r.tipo} | ${r.descripcion} | ${r.esperado} | ${String(r.obtenido).replace(/\|/g, '/')} | ${r.ok ? 'APROBADO' : 'FALLA'} | ${r.ms} |`)].join('\n')
mkdirSync('tests/resultados', { recursive: true })
writeFileSync(`tests/resultados/integracion_${fecha}.md`, md); writeFileSync(`tests/resultados/integracion_${fecha}.json`, JSON.stringify(resultados, null, 2))
console.log(`\n${ok}/${total} aprobados. Informe: tests/resultados/integracion_${fecha}.md`)
process.exit(ok === total && total > 0 ? 0 : 1)
