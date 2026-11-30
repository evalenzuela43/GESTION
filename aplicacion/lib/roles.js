export const ROLES = ['admin', 'bodega', 'comprador', 'auditor']
const seg = ['/seguridad', 'Seguridad']
export const MENU = {
  admin: [['/', 'Inventario'], ['/compras', 'Compras'], ['/usuarios', 'Usuarios'], ['/auditoria', 'Auditoría'], seg],
  bodega: [['/', 'Inventario'], seg],
  comprador: [['/', 'Inventario'], ['/compras', 'Compras'], seg],
  auditor: [['/', 'Inventario'], ['/auditoria', 'Auditoría'], seg],
}
export const puedeEscribirInventario = (rol) => ['admin', 'bodega'].includes(rol)
export const veAlertas = (rol) => ['admin', 'bodega', 'comprador'].includes(rol)
export const puedeComprar = (rol) => ['admin', 'comprador'].includes(rol)
// MFA obligatorio para Administrador y Auditor (RNF01) cuando NEXT_PUBLIC_REQUIRE_MFA=true
export const requiereMfa = (rol) => process.env.NEXT_PUBLIC_REQUIRE_MFA === 'true' && ['admin', 'auditor'].includes(rol)
