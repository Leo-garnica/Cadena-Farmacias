# Despliegue completo de VitaFarma Comercio en Supabase y Vercel

Guía paso a paso para publicar **toda la aplicación** (tienda pública, registro/inicio de sesión de clientes, pedidos de retiro y envío, caja presencial, operaciones por rol — empleado, jefe de sucursal y supervisor departamental — además de inventario e indicadores) usando el esquema unificado en `public`.

---

## 1. Actualizar la base de datos en Supabase (`izwlomjiggiftmkxjdts`)

> Los scripts conservan intactas las 31 tablas académicas existentes, sus claves primarias/foráneas y los triggers/bitácoras del Trabajo 3.

1. Abre **Supabase → SQL Editor** en tu proyecto (`izwlomjiggiftmkxjdts`).
2. Revisa y ejecuta completo:
   - `supabase/migrations/2026112901_public_comercio.sql`
   Esto crea en `public` las 17 tablas de comercio con el mismo tipado (`integer`, `GENERATED ALWAYS AS IDENTITY`, `character varying`, `uuid`, `timestamp with time zone`), la secuencia `public.comercio_identificador_seq`, el aislamiento RLS frente a PostgREST y los roles mínimos `vf_lector` y `vf_gestion`.
3. Asigna contraseñas seguras a los dos roles en el SQL Editor (no las subas al repositorio):
   ```sql
   ALTER ROLE vf_lector WITH PASSWORD 'CLAVE_FUERTE_LECTOR';
   ALTER ROLE vf_gestion WITH PASSWORD 'CLAVE_FUERTE_GESTION';
   ```
4. Revisa y ejecuta `supabase/migrations/2026112902_seed_comercio_inicial.sql`:
   - Si quieres **reemplazar los datos ficticios anteriores** conservando la estructura y los triggers, descomenta primero el bloque `TRUNCATE TABLE ... RESTART IDENTITY CASCADE;` de la sección 0 antes de ejecutarlo.
   - Si deseas conservar tus filas previas y solo actualizar/añadir el catálogo y sucursales, ejecútalo tal cual.
5. **Configurar Supabase Auth:**
   - En **Authentication → Providers → Email**: habilita **Email** y **Allow new users to sign up** para que los clientes puedan crear su cuenta desde `/tienda/entrar`.
   - En **Authentication → Signing Keys**: verifica que los tokens nuevos se firmen con **ES256 o RS256** (NestJS valida JWT vía `/auth/v1/.well-known/jwks.json`).
   - En **Authentication → Users**: crea las cuentas iniciales (por ejemplo `supervisor@vitafarma.test`, `supervisor.sucre@vitafarma.test`, `jefe.centro@vitafarma.test`, `caja.centro@vitafarma.test`, `jefe.norte@vitafarma.test`, `caja.norte@vitafarma.test`, `jefe.sur@vitafarma.test`, `caja.sur@vitafarma.test` y `cliente@vitafarma.test`) marcando **Auto Confirm User**.
   - Luego ejecuta `supabase/migrations/2026112903_vincular_cuentas_supabase.sql` en el SQL Editor: toma los UUID directo de `auth.users` y asigna automáticamente los 2 supervisores, 3 jefes, 3 cajeros y el cliente sin copiar UUIDs manualmente.
   - Una vez publicado, los nuevos clientes se registran solos en `/tienda/entrar` y el personal nuevo puede pedir acceso desde `/equipo/solicitar`.

---

## 2. Desplegar el proyecto de la API en Vercel (`vitafarma-api`)

1. En Vercel (**Add New → Project**), importa el repositorio y configura:
   - **Root Directory:** `backend`
   - **Include source files outside of the Root Directory in the Build Step:** activado
   - **Framework Preset:** `NestJS`
   - **Node.js Version:** `22.x`
   - **Install Command:** `npm --prefix .. ci --include=dev && npm --prefix .. run build:contracts`
2. Agrega las siguientes **Environment Variables** privadas en Vercel:

| Variable | Valor |
|---|---|
| `SUPABASE_URL` | `https://izwlomjiggiftmkxjdts.supabase.co` |
| `DATABASE_URL` | Cadena del **Transaction Pooler** (puerto `6543`) con usuario `vf_lector.izwlomjiggiftmkxjdts` y `?sslmode=verify-full&pgbouncer=true` |
| `VITAFARMA_COMMERCE_DATABASE_URL` | Cadena del **Transaction Pooler** (puerto `6543`) con usuario `vf_gestion.izwlomjiggiftmkxjdts` y `?sslmode=verify-full&pgbouncer=true` |
| `VITAFARMA_ACCESS_MAP` | `{}` o el mapa JSON de UUIDs con acceso a `/inventario` e `/indicadores` |
| `VITAFARMA_T3_USER_ID` | `1` *(opcional; `id_usuario` en `public.usuario` para las bitácoras del Trabajo 3 si un empleado nuevo aún no tiene fila propia en `public.usuario`)* |
| `VITAFARMA_DB_SSL_CA` | Contenido completo de `prod-ca-2021.crt` (descargado de **Supabase → Project Settings → Database → SSL Configuration → Download certificate**) para validar TLS estricto contra el pooler de Supabase en Node.js/Vercel |

3. Despliega y verifica que respondan **HTTP 200**:
   - `https://<tu-api>.vercel.app/api/v1/health`
   - `https://<tu-api>.vercel.app/api/v1/ready`
   - `https://<tu-api>.vercel.app/api/v1/comercio/sucursales`

---

## 3. Desplegar el proyecto Web en Vercel (`vitafarma-web`)

1. Si el dominio final de tu API es distinto a `https://vitafarma-api.vercel.app`, actualiza la línea `destination` en `frontend/vercel.json`.
2. En Vercel (**Add New → Project**), importa el mismo repositorio y configura:
   - **Root Directory:** `frontend`
   - **Include source files outside of the Root Directory in the Build Step:** activado
   - **Framework Preset:** `Vite`
   - **Node.js Version:** `22.x`
   - **Install Command:** `npm --prefix .. ci --include=dev`
   - **Build Command:** `npm --prefix .. run build:contracts && npm run build`
   - **Output Directory:** `dist`
3. Agrega las siguientes **Environment Variables**:

| Variable | Valor |
|---|---|
| `VITE_VITAFARMA_COMERCIO` | `1` |
| `VITE_SUPABASE_URL` | `https://izwlomjiggiftmkxjdts.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clave pública **Publishable** de tu proyecto Supabase |

4. En Supabase (**Authentication → URL Configuration**), configura **Site URL** con tu dominio HTTPS de `vitafarma-web` (por ejemplo `https://vitafarma-web.vercel.app`).

---

## 4. Verificación posterior al despliegue

- `https://<tu-web>.vercel.app/tienda` carga la ola 3D, las 3 sucursales y los 12 productos desde Supabase.
- `https://<tu-web>.vercel.app/tienda/entrar` permite crear una cuenta de cliente nueva y realizar un pedido con código de retiro o envío.
- `https://<tu-web>.vercel.app/equipo/entrar` permite entrar como **Supervisor departamental** (`/operaciones`), ver pedidos, historial, stock/catálogo y aprobar solicitudes de jefes o empleados hechas en `/equipo/solicitar`.
- Si los triggers del Trabajo 3 están activos en Supabase, cada venta entregada o de caja presencial descuenta `public.stock` una sola vez y registra automáticamente en `public.bitacora_venta` y `public.bitacora_stock`.
