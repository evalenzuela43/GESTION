-- ===== COMPRAS, PROVEEDORES, REPORTES, NOTIFICACIONES =====
alter table alertas add column notificada boolean not null default false;
alter table ordenes_compra add column pdf_path text;

create table precios_proveedor (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references proveedores(id) on delete cascade,
  insumo_id uuid not null references insumos(id) on delete cascade,
  precio numeric not null check (precio > 0),
  unique (proveedor_id, insumo_id));
alter table precios_proveedor enable row level security;
create policy pp_all on precios_proveedor for all to authenticated
  using (current_rol() in ('admin','comprador')) with check (current_rol() in ('admin','comprador'));

create view v_comparacion_proveedores with (security_invoker = true) as
  select pp.insumo_id, pp.proveedor_id, i.sku, i.nombre as insumo, p.nombre as proveedor, pp.precio, p.lead_time_dias
  from precios_proveedor pp join insumos i on i.id=pp.insumo_id join proveedores p on p.id=pp.proveedor_id;

-- Propuesta de compra: reponer hasta el punto de reorden o cubrir el consumo de 30 días (lo mayor).
-- Se ejecuta con los privilegios del dueño (comprador no lee movimientos) y se restringe por rol.
create view v_propuesta_compra as
  select s.id as insumo_id, s.sku, s.nombre, s.stock, s.umbral_reorden,
         greatest(s.umbral_reorden - s.stock, ceil(coalesce(c.consumo30,0)))::int as sugerido
  from v_stock s
  left join (select l.insumo_id, sum(m.cantidad) as consumo30 from movimientos m join lotes l on l.id=m.lote_id
             where m.tipo='salida' and m.fecha >= now() - interval '30 days' group by l.insumo_id) c on c.insumo_id = s.id
  where s.stock <= s.umbral_reorden and current_rol() in ('admin','comprador');
revoke all on v_propuesta_compra from anon;

create view v_kpi with (security_invoker = true) as select
  (select count(*) from insumos)::int as total_insumos,
  (select count(*) from v_stock where stock <= umbral_minimo)::int as bajo_minimo,
  (select count(distinct insumo_id) from lotes where cantidad_actual>0 and fecha_vencimiento between current_date and current_date+30)::int as por_vencer,
  (select coalesce(sum(cantidad_actual),0) from lotes where fecha_vencimiento < current_date)::int as unidades_vencidas;

create view v_mermas with (security_invoker = true) as
  select i.sku, i.nombre, l.numero_lote, l.fecha_vencimiento, l.cantidad_actual
  from lotes l join insumos i on i.id=l.insumo_id where l.fecha_vencimiento < current_date and l.cantidad_actual > 0;

create function crear_orden_compra(p_proveedor uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_id uuid; it jsonb; v_precio numeric; v_cant int; v_total numeric := 0;
begin
  if current_rol() not in ('admin','comprador') then raise exception 'Sin permiso'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'La orden no tiene líneas'; end if;
  insert into ordenes_compra(proveedor_id,usuario_id,estado) values (p_proveedor,auth.uid(),'borrador') returning id into v_id;
  for it in select * from jsonb_array_elements(p_items) loop
    v_cant := (it->>'cantidad')::int;
    if v_cant <= 0 then raise exception 'Cantidad inválida'; end if;
    select precio into v_precio from precios_proveedor where proveedor_id=p_proveedor and insumo_id=(it->>'insumo_id')::uuid;
    if v_precio is null then raise exception 'El proveedor no tiene precio registrado para uno de los insumos'; end if;
    insert into ordenes_compra_detalle(orden_id,insumo_id,cantidad,precio_unitario) values (v_id,(it->>'insumo_id')::uuid,v_cant,v_precio);
    v_total := v_total + v_precio * v_cant;
  end loop;
  update ordenes_compra set total = v_total where id = v_id;
  return v_id;
end $$;
revoke execute on function crear_orden_compra from public, anon;
grant execute on function crear_orden_compra to authenticated;

-- Bucket privado para los PDF (lo escribe la Edge Function con service role)
insert into storage.buckets (id, name, public) values ('ordenes','ordenes',false) on conflict do nothing;
