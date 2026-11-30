# Sistema de Gestión de Inventario para Insumos Clínicos — MVP

Next.js + Supabase (PostgreSQL, Auth, RLS, Realtime, pg_cron), según el informe EVA 1.

## Puesta en marcha (20 min)
1. Crea un proyecto en https://supabase.com.
2. **SQL Editor**: ejecuta en orden `supabase/migrations/001_schema.sql` y `002_compras_reportes.sql`.
3. `cp .env.example .env.local` y completa URL y anon key (Settings → API).
4. `npm install && npm run dev` → http://localhost:3000
5. Auth → Providers → Email: desactiva "Confirm email" para la demo. Crea tu cuenta en el login y hazte administrador:
   `update usuarios set rol='admin' where email='tu@correo.cl';`
6. En **Usuarios** asigna `bodega`, `comprador` y `auditor` a otras cuentas de prueba.

### Backend (Edge Functions)
```bash
npm i -g supabase && supabase login && supabase link --project-ref TU_REF
supabase functions deploy orden-pdf
supabase functions deploy notificar
supabase secrets set RESEND_API_KEY=re_xxx MAIL_FROM="Inventario <alertas@tudominio.cl>"
```
Sin dominio verificado, Resend solo entrega al correo dueño de la cuenta (usa `onboarding@resend.dev`).

Programar el envío automático (SQL Editor; reemplaza REF y la service role key; en producción guarda la key en Vault):
```sql
select cron.schedule('notificar-alertas','*/15 * * * *', $$select net.http_post(
  url:='https://REF.supabase.co/functions/v1/notificar?tipo=alertas',
  headers:='{"Authorization":"Bearer SERVICE_ROLE_KEY"}'::jsonb)$$);
select cron.schedule('reporte-mermas','0 8 1 * *', $$select net.http_post(
  url:='https://REF.supabase.co/functions/v1/notificar?tipo=mermas',
  headers:='{"Authorization":"Bearer SERVICE_ROLE_KEY"}'::jsonb)$$);
```
### Producción
Sube a GitHub e importa en Vercel con las variables de `.env.example` (pon `NEXT_PUBLIC_REQUIRE_MFA=true`).

## Alcance del MVP
| Función | Dónde |
|---|---|
| Login, 4 roles, RLS en todas las tablas, activar/desactivar usuarios | 001 + `/usuarios` |
| Verificación en dos pasos (TOTP), obligatoria para admin/auditor con `REQUIRE_MFA=true` | `/seguridad`, `/login` |
| Insumos, lotes, salidas FEFO transaccionales | 001 + `/` |
| Dashboard en tiempo real, KPI y mermas | `/` |
| Alertas de stock mínimo y vencimiento (pg_cron) y correo (Edge Function `notificar`) | 001 + 002 |
| Proveedores, precios, comparación, propuesta de compra por consumo | `/compras` |
| Órdenes de compra con total calculado en servidor y PDF en Storage (Edge Function `orden-pdf`) | 002 + `/compras` |
| Auditoría append-only por triggers, vista filtrable | 001 + `/auditoria` |
| Reporte mensual de mermas por correo | `notificar?tipo=mermas` |
| API REST/GraphQL autogenerada (PostgREST) | Supabase → API Docs |

No incluido: SMS con Twilio (solo correo) y refuerzo de MFA a nivel de base de datos (hoy se exige en la interfaz).

## Seguridad
**Autenticación/autorización:** Supabase Auth (JWT). La autorización vive en la base de datos: RLS en las 9 tablas con `current_rol()`.

| Rol | Puede |
|---|---|
| admin | todo menos escribir lotes/movimientos directo; gestiona usuarios; ve auditoría |
| bodega | ver stock, ingresar lotes, registrar salidas, ver/atender alertas |
| comprador | ver stock y alertas; gestionar proveedores, precios y órdenes de compra |
| auditor | ver stock, movimientos, órdenes y auditoría (solo lectura) |

**Amenazas y mitigaciones**
| Amenaza | Mitigación implementada |
|---|---|
| Escalada de privilegios (cambiarse el rol) | `usuarios` solo la actualiza `admin` (RLS) |
| Acceso directo a la API saltándose la UI | RLS + `revoke` de INSERT/UPDATE/DELETE en lotes y movimientos |
| Manipulación de auditoría | Triggers `security definer`; privilegios de escritura revocados |
| Inyección SQL | Cliente supabase-js/PostgREST parametrizado; funciones PL/pgSQL con parámetros |
| XSS | React escapa por defecto; sin `dangerouslySetInnerHTML` |
| Fuerza bruta / contraseñas débiles | Rate limit de Auth de Supabase; mínimo 8 caracteres; hash gestionado por GoTrue |
| Datos inconsistentes / stock negativo | `CHECK`, `FOR UPDATE` y transacción en `registrar_salida` |
| Orden con precios manipulados | El precio y el total se calculan en `crear_orden_compra`, no en el cliente |
| Secretos expuestos | Solo la anon key (la service role solo vive en Edge Functions y cron) (pública por diseño) en el cliente; `.env.local` fuera de Git |
| Funciones sensibles invocadas por anónimos | `revoke execute ... from public, anon` |

**Estándares de codificación segura aplicados**
1. Toda regla de negocio crítica en funciones SQL transaccionales, no en el cliente.
2. Mínimo privilegio: tablas con RLS activado y sin política = denegado.
3. Funciones `security definer` con `set search_path=public` y validación de rol al inicio.
4. Validación en doble capa: formulario (`required`, `min`) y base de datos (`CHECK`, funciones).
5. Sin secretos en el repositorio; variables de entorno.
6. Mensajes de error claros sin exponer detalles internos.

## Pruebas
- **Unitarias:** `npm test` (FEFO y permisos por rol).
- **Integración/seguridad:** `tests/rls.sql` (casos de acceso denegado y stock insuficiente).
- **Rendimiento:** `tests/k6-rendimiento.js` (20 usuarios, 30 s, meta p95 < 500 ms del RNF04).
- **Manuales:** guion de demo abajo, ejecutado con cada rol.
> Guarda capturas de cada resultado para el informe.

## Guion de demo (8 min)
1. Entra como **bodega**: ingresa un lote → el stock sube en vivo (abre otra pestaña para mostrarlo).
2. Registra una salida mayor al lote más antiguo → se consume FEFO; mira el próximo vencimiento.
3. Baja un insumo bajo su mínimo → "Revisar alertas ahora" → aparece la alerta.
4. Como **auditor**: ve auditoría con cada movimiento; no ve el formulario de inventario.
5. Muestra en SQL Editor que `update lotes ...` o `select * from auditoria` falla como bodega.
