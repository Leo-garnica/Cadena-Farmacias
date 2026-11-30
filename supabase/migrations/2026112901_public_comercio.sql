-- ============================================================================
-- VitaFarma · Migración incremental unificada en el esquema public (Supabase)
-- ============================================================================
-- Objetivo:
--   Fusionar las entidades de tienda online, pedidos, roles de personal y
--   trazabilidad directamente en el esquema `public`, conservando intactas
--   las 31 tablas académicas existentes, sus claves, bitácoras y triggers
--   del Trabajo 3.
--
-- Convenciones de tipado (idénticas al esquema actual de `public`):
--   - Claves autogeneradas: integer / bigint GENERATED ALWAYS AS IDENTITY NOT NULL
--   - Textos: character varying(n)
--   - Referencias: integer NOT NULL con CONSTRAINT fk_<tabla>_<ref>
--   - Identidades Supabase Auth y llaves de idempotencia: uuid
--   - Fechas de operación: timestamp with time zone NOT NULL DEFAULT clock_timestamp()
--
-- Instrucciones:
--   1. Revisa este script antes de ejecutarlo en el SQL Editor de Supabase.
--   2. Cambia las contraseñas de `vf_lector` y `vf_gestion` después de ejecutar:
--        ALTER ROLE vf_lector WITH PASSWORD 'TU_CLAVE_SEGURA_LECTOR';
--        ALTER ROLE vf_gestion WITH PASSWORD 'TU_CLAVE_SEGURA_GESTION';
-- ============================================================================

BEGIN;

-- 1. Secuencia compartida para IDs enteros de tablas académicas sin IDENTITY
--    (cliente, producto, venta, detalle_venta, empleado).
CREATE SEQUENCE IF NOT EXISTS public.comercio_identificador_seq
  AS integer
  START WITH 100000
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

-- Sincronizar la secuencia por encima del máximo ID existente en public
-- para evitar cualquier colisión con registros previos.
SELECT setval(
  'public.comercio_identificador_seq',
  GREATEST(
    100000,
    COALESCE((SELECT MAX(id_cliente) FROM public.cliente), 0),
    COALESCE((SELECT MAX(codigo_producto) FROM public.producto), 0),
    COALESCE((SELECT MAX(id_venta) FROM public.venta), 0),
    COALESCE((SELECT MAX(id_detalle) FROM public.detalle_venta), 0),
    COALESCE((SELECT MAX(id_empleado) FROM public.empleado), 0)
  ) + 1,
  false
);

-- 2. Control de versión de la extensión de comercio unificada en public
CREATE TABLE IF NOT EXISTS public.comercio_instalacion (
  version character varying(60) NOT NULL,
  instalado_en timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT comercio_instalacion_pkey PRIMARY KEY (version)
);

-- 3. Departamentos y enlace con public.ciudad (para supervisión departamental)
CREATE TABLE IF NOT EXISTS public.departamento (
  id_departamento character varying(50) NOT NULL,
  nombre character varying(100) NOT NULL UNIQUE,
  CONSTRAINT departamento_pkey PRIMARY KEY (id_departamento)
);

CREATE TABLE IF NOT EXISTS public.ciudad_departamento (
  id_ciudad integer NOT NULL,
  id_departamento character varying(50) NOT NULL,
  CONSTRAINT ciudad_departamento_pkey PRIMARY KEY (id_ciudad),
  CONSTRAINT fk_ciudad_depto_ciudad FOREIGN KEY (id_ciudad) REFERENCES public.ciudad(id_ciudad),
  CONSTRAINT fk_ciudad_depto_departamento FOREIGN KEY (id_departamento) REFERENCES public.departamento(id_departamento)
);

-- 4. Identidades autenticadas por Supabase Auth (clientes, personal y solicitantes)
CREATE TABLE IF NOT EXISTS public.identidad_comercio (
  subject uuid NOT NULL,
  tipo character varying(20) NOT NULL,
  nombre character varying(150) NOT NULL,
  correo character varying(150) NOT NULL,
  id_cliente integer UNIQUE,
  CONSTRAINT identidad_comercio_pkey PRIMARY KEY (subject),
  CONSTRAINT chk_identidad_comercio_tipo CHECK (tipo IN ('cliente', 'personal', 'solicitante')),
  CONSTRAINT chk_identidad_comercio_cliente CHECK ((tipo = 'cliente') = (id_cliente IS NOT NULL)),
  CONSTRAINT fk_identidad_comercio_cliente FOREIGN KEY (id_cliente) REFERENCES public.cliente(id_cliente)
);

CREATE TABLE IF NOT EXISTS public.supervisor_departamento (
  id_departamento character varying(50) NOT NULL,
  subject uuid NOT NULL UNIQUE,
  CONSTRAINT supervisor_departamento_pkey PRIMARY KEY (id_departamento),
  CONSTRAINT fk_supervisor_depto_departamento FOREIGN KEY (id_departamento) REFERENCES public.departamento(id_departamento),
  CONSTRAINT fk_supervisor_depto_identidad FOREIGN KEY (subject) REFERENCES public.identidad_comercio(subject)
);

CREATE TABLE IF NOT EXISTS public.personal_sucursal (
  subject uuid NOT NULL,
  id_farmacia integer NOT NULL,
  id_empleado integer NOT NULL UNIQUE,
  rol character varying(20) NOT NULL,
  activo boolean NOT NULL DEFAULT true,
  aprobado_por uuid NOT NULL,
  actualizado_en timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT personal_sucursal_pkey PRIMARY KEY (subject, id_farmacia),
  CONSTRAINT chk_personal_sucursal_rol CHECK (rol IN ('jefe', 'empleado')),
  CONSTRAINT fk_personal_sucursal_identidad FOREIGN KEY (subject) REFERENCES public.identidad_comercio(subject),
  CONSTRAINT fk_personal_sucursal_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia),
  CONSTRAINT fk_personal_sucursal_empleado FOREIGN KEY (id_empleado) REFERENCES public.empleado(id_empleado),
  CONSTRAINT fk_personal_sucursal_aprobador FOREIGN KEY (aprobado_por) REFERENCES public.identidad_comercio(subject)
);

CREATE TABLE IF NOT EXISTS public.solicitud_personal (
  id_solicitud integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  subject uuid NOT NULL,
  id_farmacia integer NOT NULL,
  rol character varying(20) NOT NULL,
  estado character varying(20) NOT NULL DEFAULT 'pendiente',
  creado_en timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  resuelto_en timestamp with time zone,
  resuelto_por uuid,
  CONSTRAINT solicitud_personal_pkey PRIMARY KEY (id_solicitud),
  CONSTRAINT chk_solicitud_personal_rol CHECK (rol IN ('jefe', 'empleado')),
  CONSTRAINT chk_solicitud_personal_estado CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
  CONSTRAINT fk_solicitud_personal_identidad FOREIGN KEY (subject) REFERENCES public.identidad_comercio(subject),
  CONSTRAINT fk_solicitud_personal_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia),
  CONSTRAINT fk_solicitud_personal_resolutor FOREIGN KEY (resuelto_por) REFERENCES public.identidad_comercio(subject)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_personal_pendiente
  ON public.solicitud_personal (subject, id_farmacia)
  WHERE estado = 'pendiente';

CREATE TABLE IF NOT EXISTS public.evento_personal (
  id_evento integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  actor uuid NOT NULL,
  objetivo uuid NOT NULL,
  id_farmacia integer NOT NULL,
  accion character varying(20) NOT NULL,
  fecha_hora timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT evento_personal_pkey PRIMARY KEY (id_evento),
  CONSTRAINT chk_evento_personal_accion CHECK (accion IN ('aprobada', 'rechazada', 'desactivada')),
  CONSTRAINT fk_evento_personal_actor FOREIGN KEY (actor) REFERENCES public.identidad_comercio(subject),
  CONSTRAINT fk_evento_personal_objetivo FOREIGN KEY (objetivo) REFERENCES public.identidad_comercio(subject),
  CONSTRAINT fk_evento_personal_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia)
);

-- 5. Zonas de entrega, pedidos online, ventas vinculadas y movimientos de stock
CREATE TABLE IF NOT EXISTS public.zona_envio (
  id_zona integer GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  id_farmacia integer NOT NULL,
  nombre character varying(150) NOT NULL,
  envio_centavos integer NOT NULL,
  plazo character varying(100) NOT NULL,
  CONSTRAINT zona_envio_pkey PRIMARY KEY (id_zona),
  CONSTRAINT chk_zona_envio_tarifa CHECK (envio_centavos >= 0),
  CONSTRAINT uq_zona_envio_farmacia_nombre UNIQUE (id_farmacia, nombre),
  CONSTRAINT fk_zona_envio_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia)
);

CREATE TABLE IF NOT EXISTS public.pedido (
  id_pedido integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  operacion uuid NOT NULL UNIQUE,
  solicitud character varying(500) NOT NULL,
  cliente_sub uuid NOT NULL,
  id_cliente integer NOT NULL,
  id_farmacia integer NOT NULL,
  modalidad character varying(20) NOT NULL,
  estado character varying(20) NOT NULL,
  fecha timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  vence timestamp with time zone,
  total_centavos bigint NOT NULL,
  envio_centavos integer NOT NULL,
  asignado uuid,
  id_zona integer,
  direccion character varying(200),
  codigo_retiro character varying(10),
  id_venta integer UNIQUE,
  CONSTRAINT pedido_pkey PRIMARY KEY (id_pedido),
  CONSTRAINT chk_pedido_modalidad CHECK (modalidad IN ('retiro', 'envio')),
  CONSTRAINT chk_pedido_estado CHECK (estado IN ('confirmado', 'en_preparacion', 'listo', 'en_camino', 'entregado', 'cancelado', 'devuelto')),
  CONSTRAINT chk_pedido_total CHECK (total_centavos >= 0),
  CONSTRAINT chk_pedido_envio CHECK (envio_centavos >= 0),
  CONSTRAINT chk_pedido_modalidad_datos CHECK (
    (modalidad = 'retiro' AND codigo_retiro IS NOT NULL AND id_zona IS NULL AND direccion IS NULL)
    OR (modalidad = 'envio' AND codigo_retiro IS NULL AND id_zona IS NOT NULL AND direccion IS NOT NULL)
  ),
  CONSTRAINT fk_pedido_cliente FOREIGN KEY (id_cliente) REFERENCES public.cliente(id_cliente),
  CONSTRAINT fk_pedido_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia),
  CONSTRAINT fk_pedido_zona FOREIGN KEY (id_zona) REFERENCES public.zona_envio(id_zona),
  CONSTRAINT fk_pedido_venta FOREIGN KEY (id_venta) REFERENCES public.venta(id_venta)
);

CREATE INDEX IF NOT EXISTS idx_pedido_farmacia_estado ON public.pedido (id_farmacia, estado, fecha);
CREATE INDEX IF NOT EXISTS idx_pedido_cliente_sub ON public.pedido (cliente_sub, fecha DESC);

CREATE TABLE IF NOT EXISTS public.pedido_linea (
  id_pedido integer NOT NULL,
  codigo_producto integer NOT NULL,
  nombre character varying(150) NOT NULL,
  cantidad integer NOT NULL,
  precio_centavos bigint NOT NULL,
  CONSTRAINT pedido_linea_pkey PRIMARY KEY (id_pedido, codigo_producto),
  CONSTRAINT chk_pedido_linea_cantidad CHECK (cantidad > 0),
  CONSTRAINT chk_pedido_linea_precio CHECK (precio_centavos >= 0),
  CONSTRAINT fk_pedido_linea_pedido FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido),
  CONSTRAINT fk_pedido_linea_producto FOREIGN KEY (codigo_producto) REFERENCES public.producto(codigo_producto)
);

CREATE INDEX IF NOT EXISTS idx_pedido_linea_producto ON public.pedido_linea (codigo_producto);

CREATE TABLE IF NOT EXISTS public.evento_pedido (
  id_evento bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  id_pedido integer NOT NULL,
  actor uuid,
  accion character varying(30) NOT NULL,
  motivo character varying(200),
  fecha timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT evento_pedido_pkey PRIMARY KEY (id_evento),
  CONSTRAINT fk_evento_pedido_pedido FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido)
);

CREATE TABLE IF NOT EXISTS public.venta_comercio (
  id_venta integer NOT NULL,
  id_farmacia integer NOT NULL,
  empleado_sub uuid NOT NULL,
  canal character varying(20) NOT NULL,
  fecha timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  total_centavos bigint NOT NULL,
  revertida timestamp with time zone,
  id_pedido integer UNIQUE,
  operacion uuid UNIQUE,
  solicitud character varying(500),
  CONSTRAINT venta_comercio_pkey PRIMARY KEY (id_venta),
  CONSTRAINT chk_venta_comercio_canal CHECK (canal IN ('online', 'presencial')),
  CONSTRAINT chk_venta_comercio_total CHECK (total_centavos >= 0),
  CONSTRAINT chk_venta_comercio_origen CHECK (
    (canal = 'online' AND id_pedido IS NOT NULL AND operacion IS NULL)
    OR (canal = 'presencial' AND id_pedido IS NULL AND operacion IS NOT NULL)
  ),
  CONSTRAINT fk_venta_comercio_venta FOREIGN KEY (id_venta) REFERENCES public.venta(id_venta),
  CONSTRAINT fk_venta_comercio_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia),
  CONSTRAINT fk_venta_comercio_pedido FOREIGN KEY (id_pedido) REFERENCES public.pedido(id_pedido)
);

CREATE INDEX IF NOT EXISTS idx_venta_comercio_periodo ON public.venta_comercio (id_farmacia, fecha DESC);

CREATE TABLE IF NOT EXISTS public.venta_comercio_linea (
  id_venta integer NOT NULL,
  codigo_producto integer NOT NULL,
  nombre character varying(150) NOT NULL,
  cantidad integer NOT NULL,
  precio_centavos bigint NOT NULL,
  id_lote integer,
  CONSTRAINT venta_comercio_linea_pkey PRIMARY KEY (id_venta, codigo_producto),
  CONSTRAINT chk_venta_comercio_linea_cantidad CHECK (cantidad > 0),
  CONSTRAINT chk_venta_comercio_linea_precio CHECK (precio_centavos >= 0),
  CONSTRAINT fk_venta_comercio_linea_venta FOREIGN KEY (id_venta) REFERENCES public.venta_comercio(id_venta),
  CONSTRAINT fk_venta_comercio_linea_producto FOREIGN KEY (codigo_producto) REFERENCES public.producto(codigo_producto),
  CONSTRAINT fk_venta_comercio_linea_lote FOREIGN KEY (id_lote) REFERENCES public.lote(id_lote)
);

CREATE TABLE IF NOT EXISTS public.movimiento_stock (
  id_movimiento integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  id_farmacia integer NOT NULL,
  codigo_producto integer NOT NULL,
  cantidad integer NOT NULL,
  motivo character varying(200) NOT NULL,
  fecha timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  actor uuid NOT NULL,
  id_venta integer,
  operacion uuid UNIQUE,
  solicitud character varying(500),
  CONSTRAINT movimiento_stock_pkey PRIMARY KEY (id_movimiento),
  CONSTRAINT chk_movimiento_stock_cantidad CHECK (cantidad <> 0),
  CONSTRAINT fk_movimiento_stock_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia),
  CONSTRAINT fk_movimiento_stock_producto FOREIGN KEY (codigo_producto) REFERENCES public.producto(codigo_producto),
  CONSTRAINT fk_movimiento_stock_venta FOREIGN KEY (id_venta) REFERENCES public.venta_comercio(id_venta)
);

CREATE INDEX IF NOT EXISTS idx_movimiento_stock_periodo ON public.movimiento_stock (id_farmacia, fecha DESC);

CREATE TABLE IF NOT EXISTS public.cliente_sucursal (
  id_farmacia integer NOT NULL,
  id_cliente integer NOT NULL,
  CONSTRAINT cliente_sucursal_pkey PRIMARY KEY (id_farmacia, id_cliente),
  CONSTRAINT fk_cliente_sucursal_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia),
  CONSTRAINT fk_cliente_sucursal_cliente FOREIGN KEY (id_cliente) REFERENCES public.cliente(id_cliente)
);

CREATE TABLE IF NOT EXISTS public.alta_producto_comercio (
  operacion uuid NOT NULL,
  actor uuid NOT NULL,
  solicitud character varying(500) NOT NULL,
  codigo_producto integer NOT NULL,
  id_farmacia integer NOT NULL,
  fecha timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT alta_producto_comercio_pkey PRIMARY KEY (operacion),
  CONSTRAINT fk_alta_producto_producto FOREIGN KEY (codigo_producto) REFERENCES public.producto(codigo_producto),
  CONSTRAINT fk_alta_producto_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia)
);

-- 6. Aislamiento respecto a la Data API de Supabase (PostgREST):
--    Habilitar RLS sin políticas públicas y revocar permisos a PUBLIC/anon/authenticated.
DO $$
DECLARE
  t text;
  comercio_tablas text[] := ARRAY[
    'comercio_instalacion', 'departamento', 'ciudad_departamento',
    'identidad_comercio', 'supervisor_departamento', 'personal_sucursal',
    'solicitud_personal', 'evento_personal', 'zona_envio', 'pedido',
    'pedido_linea', 'evento_pedido', 'venta_comercio', 'venta_comercio_linea',
    'movimiento_stock', 'cliente_sucursal', 'alta_producto_comercio'
  ];
BEGIN
  FOREACH t IN ARRAY comercio_tablas LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON SEQUENCE public.comercio_identificador_seq FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON SEQUENCE public.comercio_identificador_seq FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON SEQUENCE public.comercio_identificador_seq FROM authenticated;
  END IF;
END $$;

-- 7. Roles dedicados de mínimo privilegio para la API NestJS
--    Nota: asigna contraseñas fuertes con ALTER ROLE después de ejecutar este script.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vf_lector') THEN
    CREATE ROLE vf_lector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vf_gestion') THEN
    CREATE ROLE vf_gestion LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

-- Garantizar que ninguno de los dos roles tenga CREATE en la BD ni en public
DO $$
BEGIN
  EXECUTE format('REVOKE CREATE ON DATABASE %I FROM vf_lector, vf_gestion', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO vf_lector, vf_gestion', current_database());
END $$;

REVOKE CREATE ON SCHEMA public FROM vf_lector, vf_gestion;
GRANT USAGE ON SCHEMA public TO vf_lector, vf_gestion;

-- Permisos estrictos de vf_lector (únicamente lectura de las 7 tablas de inventario)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM vf_lector;
GRANT SELECT ON
  public.farmacia,
  public.ciudad,
  public.categoria,
  public.producto,
  public.stock,
  public.lote,
  public.medicamento
TO vf_lector;
ALTER ROLE vf_lector SET default_transaction_read_only = on;

-- Permisos mínimos de vf_gestion sobre public académico + las 17 tablas de comercio
GRANT USAGE, SELECT ON SEQUENCE public.comercio_identificador_seq TO vf_gestion;
GRANT SELECT ON
  public.ciudad,
  public.cargo,
  public.categoria,
  public.laboratorio,
  public.rol,
  public.lote,
  public.medicamento,
  public.descuento,
  public.farmacia
TO vf_gestion;
GRANT SELECT(id_usuario, id_rol, id_empleado, nombre_usuario, estado) ON public.usuario TO vf_gestion;
GRANT SELECT, INSERT, UPDATE ON public.cliente, public.empleado, public.producto TO vf_gestion;
GRANT SELECT, UPDATE ON public.farmacia, public.categoria TO vf_gestion;
GRANT SELECT, INSERT(id_farmacia, codigo_producto, cantidad), UPDATE(cantidad) ON public.stock TO vf_gestion;
GRANT SELECT, INSERT, UPDATE ON public.venta TO vf_gestion;
GRANT SELECT, INSERT ON public.detalle_venta TO vf_gestion;

-- Permisos sobre las 17 tablas de comercio (bypass RLS mediante política explícita al rol vf_gestion)
GRANT SELECT ON
  public.comercio_instalacion,
  public.departamento,
  public.ciudad_departamento,
  public.supervisor_departamento,
  public.zona_envio
TO vf_gestion;
GRANT SELECT, INSERT, UPDATE(tipo, nombre, correo, id_cliente) ON public.identidad_comercio TO vf_gestion;
GRANT SELECT, INSERT, UPDATE(rol, activo, aprobado_por, actualizado_en) ON public.personal_sucursal TO vf_gestion;
GRANT SELECT, INSERT, UPDATE(estado, resuelto_en, resuelto_por) ON public.solicitud_personal TO vf_gestion;
GRANT SELECT, INSERT ON public.evento_personal TO vf_gestion;
GRANT SELECT, INSERT, UPDATE ON public.pedido TO vf_gestion;
GRANT SELECT, INSERT ON
  public.pedido_linea,
  public.evento_pedido,
  public.venta_comercio,
  public.venta_comercio_linea,
  public.movimiento_stock,
  public.cliente_sucursal,
  public.alta_producto_comercio
TO vf_gestion;
GRANT UPDATE(revertida) ON public.venta_comercio TO vf_gestion;

-- Políticas RLS explícitas únicamente para el rol de servicio NestJS (vf_gestion)
DO $$
DECLARE
  t text;
  comercio_tablas text[] := ARRAY[
    'comercio_instalacion', 'departamento', 'ciudad_departamento',
    'identidad_comercio', 'supervisor_departamento', 'personal_sucursal',
    'solicitud_personal', 'evento_personal', 'zona_envio', 'pedido',
    'pedido_linea', 'evento_pedido', 'venta_comercio', 'venta_comercio_linea',
    'movimiento_stock', 'cliente_sucursal', 'alta_producto_comercio'
  ];
BEGIN
  FOREACH t IN ARRAY comercio_tablas LOOP
    EXECUTE format('DROP POLICY IF EXISTS vf_gestion_policy ON public.%I', t);
    EXECUTE format('CREATE POLICY vf_gestion_policy ON public.%I FOR ALL TO vf_gestion USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- Permisos para bitácoras del Trabajo 3 si están instaladas en Supabase
DO $$
BEGIN
  IF to_regclass('public.bitacora_venta') IS NOT NULL THEN
    GRANT SELECT, INSERT ON public.bitacora_venta TO vf_gestion;
  END IF;
  IF to_regclass('public.bitacora_stock') IS NOT NULL THEN
    GRANT SELECT, INSERT ON public.bitacora_stock TO vf_gestion;
  END IF;
  IF to_regclass('public.bitacora_precio') IS NOT NULL THEN
    GRANT SELECT, INSERT ON public.bitacora_precio TO vf_gestion;
  END IF;
END $$;

-- 8. Marcador oficial de instalación unificada en public
INSERT INTO public.comercio_instalacion (version)
VALUES ('VF-COMERCIO-PUBLIC-1')
ON CONFLICT (version) DO NOTHING;

COMMIT;
