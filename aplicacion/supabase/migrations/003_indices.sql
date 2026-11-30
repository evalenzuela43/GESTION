-- Índices adicionales (optimización): claves foráneas y columnas de filtro frecuente.
create index if not exists idx_alertas_insumo_estado on alertas (insumo_id, estado);
create index if not exists idx_auditoria_fecha on auditoria (fecha desc);
create index if not exists idx_auditoria_tabla on auditoria (tabla_afectada);
create index if not exists idx_ordenes_proveedor on ordenes_compra (proveedor_id);
create index if not exists idx_detalle_orden on ordenes_compra_detalle (orden_id);
create index if not exists idx_detalle_insumo on ordenes_compra_detalle (insumo_id);
create index if not exists idx_movimientos_fecha on movimientos (fecha desc);
analyze;
