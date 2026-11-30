// Genera el PDF de una orden de compra, lo guarda en Storage y devuelve un enlace temporal.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization')! } } })
    const { data: { user: u } } = await user.auth.getUser()
    if (!u) return json({ error: 'No autenticado' }, 401)
    const { data: perfil } = await user.from('usuarios').select('rol').eq('id', u.id).single()
    if (!perfil || !['admin', 'comprador'].includes(perfil.rol)) return json({ error: 'Sin permiso' }, 403)

    const { orden_id } = await req.json()
    const { data: o, error } = await user.from('ordenes_compra')
      .select('id,fecha,total,estado,proveedores(nombre,contacto),ordenes_compra_detalle(cantidad,precio_unitario,insumos(sku,nombre))')
      .eq('id', orden_id).single()
    if (error || !o) return json({ error: 'Orden no encontrada' }, 404)

    const pdf = await PDFDocument.create(); const page = pdf.addPage([595, 842])
    const f = await pdf.embedFont(StandardFonts.Helvetica), b = await pdf.embedFont(StandardFonts.HelveticaBold)
    let y = 790
    const t = (s: string, x: number, bold = false, size = 10) => page.drawText(s, { x, y, size, font: bold ? b : f, color: rgb(0.08, 0.14, 0.17) })
    t('Orden de compra', 50, true, 20); y -= 28
    t(`N° ${o.id.slice(0, 8).toUpperCase()}   Fecha: ${new Date(o.fecha).toLocaleDateString('es-CL')}   Estado: ${o.estado}`, 50); y -= 16
    t(`Proveedor: ${o.proveedores?.nombre ?? '-'}   Contacto: ${o.proveedores?.contacto ?? '-'}`, 50); y -= 32
    t('SKU', 50, true); t('Insumo', 130, true); t('Cant.', 360, true); t('P. unit.', 420, true); t('Subtotal', 490, true); y -= 8
    page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.8 }); y -= 16
    for (const d of o.ordenes_compra_detalle) {
      t(d.insumos.sku, 50); t(String(d.insumos.nombre).slice(0, 38), 130); t(String(d.cantidad), 360)
      t(`$${Number(d.precio_unitario).toLocaleString('es-CL')}`, 420); t(`$${(d.cantidad * d.precio_unitario).toLocaleString('es-CL')}`, 490); y -= 16
    }
    y -= 8; page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.8 }); y -= 20
    t(`Total: $${Number(o.total).toLocaleString('es-CL')}`, 440, true, 12)

    const bytes = await pdf.save()
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const path = `${o.id}.pdf`
    const up = await admin.storage.from('ordenes').upload(path, bytes, { contentType: 'application/pdf', upsert: true })
    if (up.error) throw up.error
    await admin.from('ordenes_compra').update({ pdf_path: path }).eq('id', o.id)
    const { data: signed, error: e2 } = await admin.storage.from('ordenes').createSignedUrl(path, 600)
    if (e2) throw e2
    return json({ url: signed.signedUrl })
  } catch (e) { return json({ error: String(e?.message ?? e) }, 500) }
})
