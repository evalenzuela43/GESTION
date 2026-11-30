-- Pruebas de integración de seguridad. Ejecutar en el SQL Editor de Supabase.
-- Reemplaza <UUID_BODEGA> por el id de un usuario con rol 'bodega'.
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<UUID_BODEGA>","role":"authenticated"}', true);
-- 1) Bodega NO puede leer auditoría  -> esperado: error "permission denied"
-- select * from auditoria;
-- 2) Bodega NO puede modificar lotes directamente -> esperado: "permission denied"
-- update lotes set cantidad_actual = 9999;
-- 3) Salida mayor al stock -> esperado: "Stock insuficiente"
-- select registrar_salida((select id from insumos limit 1), 999999, 'prueba');
-- 4) Como bodega, crear una orden -> esperado: 'Sin permiso'
-- select crear_orden_compra((select id from proveedores limit 1), '[{"insumo_id":"00000000-0000-0000-0000-000000000000","cantidad":1}]');
rollback;
