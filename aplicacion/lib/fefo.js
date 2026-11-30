// Réplica en JS de la lógica FEFO de registrar_salida (para pruebas unitarias).
export function planificarSalida(lotes, cantidad, hoy = new Date().toISOString().slice(0, 10)) {
  if (cantidad <= 0) throw new Error('La cantidad debe ser mayor a 0')
  let falta = cantidad
  const plan = []
  const validos = lotes.filter(l => l.cantidad > 0 && l.vence >= hoy).sort((a, b) => a.vence.localeCompare(b.vence))
  for (const l of validos) {
    if (falta === 0) break
    const tomar = Math.min(l.cantidad, falta)
    plan.push({ lote: l.id, tomar }); falta -= tomar
  }
  if (falta > 0) throw new Error(`Stock insuficiente: faltan ${falta} unidades`)
  return plan
}
