-- ============================================================================
-- VitaFarma · Migración incremental: Correcciones QA (CI/NIT, Laboratorios,
-- Vencimiento en Stock/Envíos, Imágenes WebP, Borrado de Productos y Personal)
-- ============================================================================
-- Objetivo:
--   1. Agregar columnas opcionales `ci` (6–8 dígitos) y `nit` (5–12 dígitos)
--      a `public.cliente` con índices de búsqueda rápida.
--   2. Agregar `fecha_vencimiento` y `codigo_lote` opcionales a la tabla
--      operativa `public.envio_stock`.
--   3. Crear tabla operativa satélite `public.producto_imagen` (sin alterar
--      `public.producto`) para mostrar imágenes recortadas en tienda y catálogo.
--   4. Ampliar `chk_evento_personal_accion` en `public.evento_personal` para
--      auditar reactivaciones y eliminaciones de cuentas de personal.
--   5. Otorgar permisos mínimos al rol `vf_gestion` y sincronizar
--      `public.comercio_identificador_seq` (incluyendo `laboratorio` y `lote`).
--
-- Política de BD:
--   - NO elimina tablas, columnas, claves primarias/foráneas ni triggers.
--   - Revisa este script antes de ejecutarlo en el SQL Editor de Supabase.
-- ============================================================================

BEGIN;

-- 1. Sincronizar la secuencia compartida por encima de todos los IDs actuales
SELECT setval(
  'public.comercio_identificador_seq',
  GREATEST(
    100000,
    COALESCE((SELECT MAX(id_cliente) FROM public.cliente), 0),
    COALESCE((SELECT MAX(codigo_producto) FROM public.producto), 0),
    COALESCE((SELECT MAX(id_venta) FROM public.venta), 0),
    COALESCE((SELECT MAX(id_detalle) FROM public.detalle_venta), 0),
    COALESCE((SELECT MAX(id_empleado) FROM public.empleado), 0),
    COALESCE((SELECT MAX(id_turno) FROM public.turno), 0),
    COALESCE((SELECT MAX(id_asignacion_turno) FROM public.asignacion_turno), 0),
    COALESCE((SELECT MAX(id_descuento) FROM public.descuento), 0),
    COALESCE((SELECT MAX(id_salario) FROM public.salario), 0),
    COALESCE((SELECT MAX(id_usuario) FROM public.usuario), 0),
    COALESCE((SELECT MAX(id_farmacia) FROM public.farmacia), 0),
    COALESCE((SELECT MAX(id_laboratorio) FROM public.laboratorio), 0),
    COALESCE((SELECT MAX(id_lote) FROM public.lote), 0)
  ) + 1,
  false
);

-- 2. Campos opcionales CI (6-8 dígitos) y NIT (5-12 dígitos) en `public.cliente`
ALTER TABLE public.cliente
  ADD COLUMN IF NOT EXISTS ci character varying(15),
  ADD COLUMN IF NOT EXISTS nit character varying(20);

ALTER TABLE public.cliente DROP CONSTRAINT IF EXISTS chk_cliente_ci;
ALTER TABLE public.cliente
  ADD CONSTRAINT chk_cliente_ci CHECK (ci IS NULL OR ci ~ '^[0-9]{6,8}$');

ALTER TABLE public.cliente DROP CONSTRAINT IF EXISTS chk_cliente_nit;
ALTER TABLE public.cliente
  ADD CONSTRAINT chk_cliente_nit CHECK (nit IS NULL OR nit ~ '^[0-9]{5,12}$');

CREATE INDEX IF NOT EXISTS idx_cliente_ci
  ON public.cliente (ci) WHERE ci IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cliente_nit
  ON public.cliente (nit) WHERE nit IS NOT NULL;

-- 3. Fecha de vencimiento y código de lote en envíos pendientes de stock
ALTER TABLE public.envio_stock
  ADD COLUMN IF NOT EXISTS fecha_vencimiento date,
  ADD COLUMN IF NOT EXISTS codigo_lote character varying(50);

-- 4. Tabla operativa satélite para imágenes WebP recortadas de productos
CREATE TABLE IF NOT EXISTS public.producto_imagen (
  codigo_producto integer NOT NULL,
  imagen_url text NOT NULL,
  actualizado_en timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT producto_imagen_pkey PRIMARY KEY (codigo_producto),
  CONSTRAINT fk_producto_imagen_producto
    FOREIGN KEY (codigo_producto) REFERENCES public.producto(codigo_producto) ON DELETE CASCADE
);

ALTER TABLE public.producto_imagen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.producto_imagen FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.producto_imagen FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.producto_imagen FROM authenticated;
  END IF;
END $$;

DROP POLICY IF EXISTS vf_gestion_policy ON public.producto_imagen;
CREATE POLICY vf_gestion_policy ON public.producto_imagen
  FOR ALL TO vf_gestion USING (true) WITH CHECK (true);

-- 5. Ampliar acciones auditadas en `public.evento_personal`
ALTER TABLE public.evento_personal DROP CONSTRAINT IF EXISTS chk_evento_personal_accion;
ALTER TABLE public.evento_personal
  ADD CONSTRAINT chk_evento_personal_accion
  CHECK (accion IN ('aprobada', 'rechazada', 'desactivada', 'reactivada', 'eliminada'));

-- 6. Permisos mínimos para `vf_gestion`
GRANT SELECT, INSERT, UPDATE ON public.laboratorio TO vf_gestion;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lote, public.stock, public.producto_imagen TO vf_gestion;
GRANT DELETE ON
  public.producto,
  public.envio_stock,
  public.movimiento_stock,
  public.alta_producto_comercio,
  public.personal_sucursal,
  public.solicitud_personal,
  public.evento_personal,
  public.identidad_comercio,
  public.empleado
TO vf_gestion;

-- 7. Marcador incremental de instalación
INSERT INTO public.comercio_instalacion (version)
VALUES ('VF-COMERCIO-PUBLIC-4')
ON CONFLICT (version) DO NOTHING;

COMMIT;
