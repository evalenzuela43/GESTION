// Envía por correo (Resend) las alertas pendientes (?tipo=alertas) o el reporte de mermas (?tipo=mermas).
// Solo invocable con la service role key (la usa pg_cron/pg_net).
import { createClient } from 'npm:@supabase/supabase-js@2'

Deno.serve(async (req) => {
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  if (req.headers.get('Authorization') !== `Bearer ${service}`) return new Response('forbidden', { status: 403 })
  const tipo = new URL(req.url).searchParams.get('tipo') ?? 'alertas'
  const db = createClient(Deno.env.get('SUPABASE_URL')!, service)
  const key = Deno.env.get('RESEND_API_KEY'), from = Deno.env.get('MAIL_FROM') ?? 'onboarding@resend.dev'
  if (!key) return new Response('Falta RESEND_API_KEY', { status: 500 })

  const destinatarios = async (roles: string[]) =>
    ((await db.from('usuarios').select('email').in('rol', roles).eq('activo', true)).data ?? []).map((u) => u.email)
  const enviar = (to: string[], subject: string, html: string) =>
    fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, subject, html }) })

  if (tipo === 'alertas') {
    const { data } = await db.from('alertas').select('id,tipo,insumos(nombre)').eq('estado', 'pendiente').eq('notificada', false)
    if (!data?.length) return new Response('sin alertas nuevas')
    const to = await destinatarios(['bodega', 'comprador'])
    const li = data.map((a) => `<li>${a.tipo === 'stock_minimo' ? 'Stock bajo' : 'Lote por vencer'}: ${a.insumos?.nombre}</li>`).join('')
    const r = await enviar(to, `Alertas de inventario (${data.length})`, `<h3>Alertas pendientes</h3><ul>${li}</ul>`)
    if (!r.ok) return new Response(await r.text(), { status: 502 })
    await db.from('alertas').update({ notificada: true }).in('id', data.map((a) => a.id))
    return new Response(`enviadas ${data.length}`)
  }
  const { data } = await db.from('v_mermas').select('*')
  const filas = (data ?? []).map((m) => `<tr><td>${m.sku}</td><td>${m.nombre}</td><td>${m.numero_lote}</td><td>${m.fecha_vencimiento}</td><td>${m.cantidad_actual}</td></tr>`).join('')
  const r = await enviar(await destinatarios(['admin', 'auditor']), 'Reporte mensual de mermas',
    `<h3>Lotes vencidos con stock</h3><table border="1" cellpadding="4"><tr><th>SKU</th><th>Insumo</th><th>Lote</th><th>Vencimiento</th><th>Unidades</th></tr>${filas || '<tr><td colspan="5">Sin mermas</td></tr>'}</table>`)
  return new Response(r.ok ? 'reporte enviado' : await r.text(), { status: r.ok ? 200 : 502 })
})
