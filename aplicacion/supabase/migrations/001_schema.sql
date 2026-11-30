-- ===== TABLAS (modelo 3FN del informe, sección 2.4) =====
create table usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre varchar not null, email varchar unique not null,
  rol varchar not null default 'bodega' check (rol in ('admin','bodega','comprador','auditor')),
  activo boolean not null default true, created_at timestamptz default now());
create table insumos (
  id uuid primary key default gen_random_uuid(), sku varchar unique not null,
  nombre varchar not null, categoria varchar,
  umbral_minimo int not null default 0 check (umbral_minimo >= 0),
  umbral_reorden int not null default 0 check (umbral_reorden >= 0));
create table proveedores (
  id uuid primary key default gen_random_uuid(), nombre varchar not null,
  contacto varchar, lead_time_dias int default 0);
create table lotes (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references insumos(id), numero_lote varchar not null,
  fecha_vencimiento date not null, cantidad_actual int not null check (cantidad_actual >= 0),
  unique (insumo_id, numero_lote));
create table movimientos (
  id uuid primary key default gen_random_uuid(),
  lote_id uuid not null references lotes(id), usuario_id uuid references usuarios(id),
  tipo varchar not null check (tipo in ('ingreso','salida','ajuste')),
  cantidad int not null check (cantidad > 0), fecha timestamptz default now(), justificacion text);
create table alertas (
  id uuid primary key default gen_random_uuid(), insumo_id uuid not null references insumos(id),
  tipo varchar not null check (tipo in ('stock_minimo','vencimiento')),
  fecha timestamptz default now(), estado varchar not null default 'pendiente' check (estado in ('pendiente','atendida')));
create table ordenes_compra (
  id uuid primary key default gen_random_uuid(), proveedor_id uuid references proveedores(id),
  usuario_id uuid references usuarios(id), estado varchar default 'borrador',
  fecha timestamptz default now(), total numeric default 0);
create table ordenes_compra_detalle (
  id uuid primary key default gen_random_uuid(), orden_id uuid references ordenes_compra(id),
  insumo_id uuid references insumos(id), cantidad int not null, precio_unitario numeric not null);
-- Auditoría: sin FK a propósito (el historial sobrevive al borrado)
create table auditoria (
  id bigint generated always as identity primary key, tabla_afectada varchar, registro_id uuid,
  usuario_id uuid, accion varchar, fecha timestamptz default now(), datos_json jsonb);

create index on lotes (insumo_id, fecha_vencimiento);
create index on movimientos (lote_id, fecha);

-- ===== ROLES Y PERFIL AUTOMÁTICO =====
create function current_rol() returns text language sql stable security definer set search_path=public as
$$ select rol from usuarios where id = auth.uid() and activo $$;

create function nuevo_usuario() returns trigger language plpgsql security definer set search_path=public as
$$ begin insert into usuarios(id,nombre,email) values (new.id, split_part(new.email,'@',1), new.email); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function nuevo_usuario();

-- ===== AUDITORÍA POR TRIGGERS (append-only) =====
create function audit_fn() returns trigger language plpgsql security definer set search_path=public as $$
declare r jsonb := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into auditoria(tabla_afectada,registro_id,usuario_id,accion,datos_json)
  values (tg_table_name, (r->>'id')::uuid, auth.uid(), tg_op, r);
  if tg_op='DELETE' then return old; end if; return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['usuarios','insumos','lotes','movimientos','alertas','ordenes_compra'] loop
    execute format('create trigger audit_%1$s after insert or update or delete on %1$s for each row execute function audit_fn()', t);
  end loop; end $$;

-- ===== LÓGICA DE NEGOCIO (transaccional, FEFO) =====
create function registrar_ingreso(p_insumo uuid, p_numero varchar, p_venc date, p_cantidad int)
returns void language plpgsql security definer set search_path=public as $$
declare v_lote uuid;
begin
  if current_rol() not in ('admin','bodega') then raise exception 'Sin permiso'; end if;
  if p_cantidad <= 0 then raise exception 'La cantidad debe ser mayor a 0'; end if;
  if p_venc <= current_date then raise exception 'La fecha de vencimiento debe ser futura'; end if;
  insert into lotes(insumo_id,numero_lote,fecha_vencimiento,cantidad_actual) values (p_insumo,p_numero,p_venc,p_cantidad)
  on conflict (insumo_id,numero_lote) do update set cantidad_actual = lotes.cantidad_actual + excluded.cantidad_actual
  returning id into v_lote;
  insert into movimientos(lote_id,usuario_id,tipo,cantidad,justificacion) values (v_lote,auth.uid(),'ingreso',p_cantidad,'Ingreso de lote');
end $$;

create function registrar_salida(p_insumo uuid, p_cantidad int, p_just text)
returns void language plpgsql security definer set search_path=public as $$
declare r record; falta int := p_cantidad; tomar int;
begin
  if current_rol() not in ('admin','bodega') then raise exception 'Sin permiso'; end if;
  if p_cantidad <= 0 then raise exception 'La cantidad debe ser mayor a 0'; end if;
  for r in select id, cantidad_actual from lotes
           where insumo_id=p_insumo and cantidad_actual>0 and fecha_vencimiento>=current_date
           order by fecha_vencimiento, id for update loop   -- FEFO
    exit when falta = 0;
    tomar := least(r.cantidad_actual, falta);
    update lotes set cantidad_actual = cantidad_actual - tomar where id = r.id;
    insert into movimientos(lote_id,usuario_id,tipo,cantidad,justificacion) values (r.id,auth.uid(),'salida',tomar,p_just);
    falta := falta - tomar;
  end loop;
  if falta > 0 then raise exception 'Stock insuficiente: faltan % unidades', falta; end if;
end $$;

create view v_stock with (security_invoker = true) as
  select i.id, i.sku, i.nombre, i.categoria, i.umbral_minimo, i.umbral_reorden,
         coalesce(sum(l.cantidad_actual),0)::int as stock,
         min(l.fecha_vencimiento) filter (where l.cantidad_actual>0) as prox_venc
  from insumos i left join lotes l on l.insumo_id=i.id group by i.id;


create function generar_alertas() returns int language plpgsql security definer set search_path=public as $$
declare n int := 0; c int;
begin
  insert into alertas(insumo_id,tipo)
    select s.id,'stock_minimo' from v_stock s where s.stock <= s.umbral_minimo
    and not exists (select 1 from alertas a where a.insumo_id=s.id and a.tipo='stock_minimo' and a.estado='pendiente');
  get diagnostics c = row_count; n := n + c;
  insert into alertas(insumo_id,tipo)
    select distinct l.insumo_id,'vencimiento' from lotes l
    where l.cantidad_actual>0 and l.fecha_vencimiento <= current_date + 30
    and not exists (select 1 from alertas a where a.insumo_id=l.insumo_id and a.tipo='vencimiento' and a.estado='pendiente');
  get diagnostics c = row_count; return n + c;
end $$;

-- ===== RLS: mínimo privilegio por rol =====
do $$ declare t text; begin
  foreach t in array array['usuarios','insumos','proveedores','lotes','movimientos','alertas','ordenes_compra','ordenes_compra_detalle','auditoria'] loop
    execute format('alter table %I enable row level security', t); end loop; end $$;

create policy u_sel on usuarios for select to authenticated using (id=auth.uid() or current_rol()='admin');
create policy u_upd on usuarios for update to authenticated using (current_rol()='admin') with check (current_rol()='admin');
create policy i_sel on insumos for select to authenticated using (current_rol() is not null);
create policy i_ins on insumos for insert to authenticated with check (current_rol() in ('admin','bodega'));
create policy i_upd on insumos for update to authenticated using (current_rol() in ('admin','bodega'));
create policy i_del on insumos for delete to authenticated using (current_rol()='admin');
create policy p_sel on proveedores for select to authenticated using (current_rol() is not null);
create policy p_all on proveedores for all to authenticated using (current_rol() in ('admin','comprador')) with check (current_rol() in ('admin','comprador'));
create policy l_sel on lotes for select to authenticated using (current_rol() is not null);
create policy m_sel on movimientos for select to authenticated using (current_rol() in ('admin','bodega','auditor'));
create policy a_sel on alertas for select to authenticated using (current_rol() in ('admin','bodega','comprador'));
create policy a_upd on alertas for update to authenticated using (current_rol() in ('admin','bodega','comprador'));
create policy oc_all on ordenes_compra for all to authenticated using (current_rol() in ('admin','comprador')) with check (current_rol() in ('admin','comprador'));
create policy oc_aud on ordenes_compra for select to authenticated using (current_rol()='auditor');
create policy ocd_all on ordenes_compra_detalle for all to authenticated using (current_rol() in ('admin','comprador')) with check (current_rol() in ('admin','comprador'));
create policy aud_sel on auditoria for select to authenticated using (current_rol() in ('admin','auditor'));

-- Privilegios: lotes/movimientos solo se escriben vía funciones; auditoría solo lectura
revoke insert,update,delete on lotes, movimientos from authenticated, anon;
revoke all on auditoria from authenticated, anon;
grant select on auditoria to authenticated;
revoke execute on function registrar_ingreso, registrar_salida, generar_alertas from public, anon;
grant execute on function registrar_ingreso, registrar_salida, generar_alertas to authenticated;

-- ===== TIEMPO REAL Y CRON =====
alter publication supabase_realtime add table lotes, alertas;
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('alertas-15min','*/15 * * * *','select generar_alertas()');
exception when others then raise notice 'pg_cron no disponible: ejecuta generar_alertas() manualmente'; end $$;

-- ===== DATOS DE EJEMPLO =====
insert into insumos(sku,nombre,categoria,umbral_minimo,umbral_reorden) values
 ('GUA-001','Guantes de nitrilo M (caja)','Protección',20,50),
 ('JER-005','Jeringa 5 ml','Inyectables',100,300),
 ('GAS-010','Gasa estéril 10x10','Curación',50,150),
 ('SUE-500','Suero fisiológico 500 ml','Fluidos',30,90);
insert into proveedores(nombre,contacto,lead_time_dias) values ('MediSur Ltda.','ventas@medisur.cl',3),('Clínica Insumos SpA','contacto@cinsumos.cl',5);
