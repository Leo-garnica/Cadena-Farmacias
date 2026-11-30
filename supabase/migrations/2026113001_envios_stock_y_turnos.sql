-- ============================================================================
-- VitaFarma · Migración incremental: Envíos de stock pendientes y Turnos
-- ============================================================================
-- Objetivo:
--   1. Incorporar la tabla incremental `public.envio_stock` para el flujo
--      Supervisor (envía reposición) -> Jefe de sucursal (confirma recepción
--      o rechaza con observación).
--   2. Otorgar permisos mínimos a `vf_gestion` sobre las tablas académicas
--      existentes `public.turno` y `public.asignacion_turno` (Nivel 1, sin
--      modificar su estructura) y sincronizar `public.comercio_identificador_seq`.
--   3. Sembrar 3 turnos farmacéuticos base únicamente si `public.turno` está
--      vacía, sin sobreescribir datos académicos existentes.
--
-- Política de BD:
--   - NO modifica ni elimina tablas, columnas, claves ni triggers académicos.
--   - Revisa este script antes de ejecutarlo en el SQL Editor de Supabase.
-- ============================================================================

BEGIN;

-- 1. Mantener la secuencia compartida por encima de cualquier ID existente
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
    COALESCE((SELECT MAX(id_asignacion_turno) FROM public.asignacion_turno), 0)
  ) + 1,
  false
);

-- 2. Tabla incremental para envíos de stock (Supervisor -> Jefe de sucursal)
CREATE TABLE IF NOT EXISTS public.envio_stock (
  id_envio integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  operacion uuid NOT NULL UNIQUE,
  solicitud character varying(500) NOT NULL,
  id_farmacia integer NOT NULL,
  codigo_producto integer NOT NULL,
  cantidad integer NOT NULL,
  motivo character varying(200) NOT NULL,
  estado character varying(20) NOT NULL DEFAULT 'pendiente',
  enviado_por uuid NOT NULL,
  fecha_envio timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  resuelto_por uuid,
  fecha_resolucion timestamp with time zone,
  observacion character varying(200),
  CONSTRAINT envio_stock_pkey PRIMARY KEY (id_envio),
  CONSTRAINT chk_envio_stock_cantidad CHECK (cantidad > 0),
  CONSTRAINT chk_envio_stock_estado CHECK (estado IN ('pendiente', 'recibido', 'rechazado')),
  CONSTRAINT fk_envio_stock_farmacia FOREIGN KEY (id_farmacia) REFERENCES public.farmacia(id_farmacia),
  CONSTRAINT fk_envio_stock_producto FOREIGN KEY (codigo_producto) REFERENCES public.producto(codigo_producto),
  CONSTRAINT fk_envio_stock_enviado_por FOREIGN KEY (enviado_por) REFERENCES public.identidad_comercio(subject),
  CONSTRAINT fk_envio_stock_resuelto_por FOREIGN KEY (resuelto_por) REFERENCES public.identidad_comercio(subject)
);

CREATE INDEX IF NOT EXISTS idx_envio_stock_farmacia_estado
  ON public.envio_stock (id_farmacia, estado, fecha_envio DESC);

-- 3. Aislamiento RLS respecto a la Data API de Supabase (PostgREST)
ALTER TABLE public.envio_stock ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.envio_stock FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.envio_stock FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.envio_stock FROM authenticated;
  END IF;
END $$;

DROP POLICY IF EXISTS vf_gestion_policy ON public.envio_stock;
CREATE POLICY vf_gestion_policy ON public.envio_stock
  FOR ALL TO vf_gestion USING (true) WITH CHECK (true);

-- 4. Permisos mínimos para el rol operativo `vf_gestion`
GRANT SELECT, INSERT, UPDATE(estado, resuelto_por, fecha_resolucion, observacion)
  ON public.envio_stock TO vf_gestion;
GRANT SELECT, INSERT, UPDATE ON public.turno, public.asignacion_turno TO vf_gestion;
GRANT UPDATE ON public.farmacia, public.categoria, public.venta TO vf_gestion;

-- 5. Semilla segura de turnos base (solo si la tabla académica `public.turno` está vacía)
INSERT INTO public.turno (id_turno, nombre, hora_inicio, hora_fin)
SELECT v.id_turno, v.nombre, v.hora_inicio::time, v.hora_fin::time
FROM (VALUES
  (1, 'Turno Mañana', '07:00:00', '15:00:00'),
  (2, 'Turno Tarde',  '15:00:00', '23:00:00'),
  (3, 'Turno Noche',  '23:00:00', '07:00:00')
) AS v(id_turno, nombre, hora_inicio, hora_fin)
WHERE NOT EXISTS (SELECT 1 FROM public.turno)
ON CONFLICT (id_turno) DO NOTHING;

-- 6. Marcador incremental de instalación
INSERT INTO public.comercio_instalacion (version)
VALUES ('VF-COMERCIO-PUBLIC-2')
ON CONFLICT (version) DO NOTHING;

COMMIT;
