-- ============================================================================
-- VitaFarma · Migración incremental: Permisos de Administración y Borrado de Turnos
-- ============================================================================
-- Objetivo:
--   Habilitar al rol operativo `vf_gestion` (API NestJS) los permisos mínimos
--   sobre las tablas académicas EXISTENTES para:
--     1. Eliminar asignaciones de turno (`public.asignacion_turno`).
--     2. Administrar Clientes (`public.cliente`, `public.cliente_sucursal`),
--        Descuentos (`public.descuento`), Planillas salariales (`public.salario`),
--        Usuarios del sistema (`public.usuario` sin lectura de `contrasena`),
--        Medicamentos (`public.medicamento`), Empleados (`public.empleado`) y
--        Sucursales (`public.farmacia`).
--     3. Sincronizar `public.comercio_identificador_seq` por encima de los
--        máximos IDs actuales en `public`.
--
-- Política de BD:
--   - CERO tablas nuevas ni alteraciones de estructura, claves o triggers.
--   - `vf_gestion` NO recibe SELECT sobre `public.usuario.contrasena`.
--   - Revisa este script antes de ejecutarlo en el SQL Editor de Supabase.
-- ============================================================================

BEGIN;

-- 1. Sincronizar la secuencia compartida con todas las tablas académicas gestionadas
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
    COALESCE((SELECT MAX(id_farmacia) FROM public.farmacia), 0)
  ) + 1,
  false
);

-- 2. Borrado de asignaciones de turno
GRANT SELECT, INSERT, UPDATE, DELETE ON public.asignacion_turno TO vf_gestion;
GRANT SELECT ON public.turno TO vf_gestion;

-- 3. Gestión administrativa: clientes, descuentos, planillas salariales, usuarios, medicamentos y sucursales
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.cliente,
  public.cliente_sucursal,
  public.descuento,
  public.salario,
  public.medicamento
TO vf_gestion;

GRANT SELECT, INSERT, UPDATE ON public.farmacia, public.empleado, public.producto TO vf_gestion;
GRANT SELECT ON public.ciudad, public.cargo, public.categoria, public.laboratorio, public.rol TO vf_gestion;

-- `public.usuario`: sin permiso SELECT sobre la columna `contrasena`
GRANT SELECT(id_usuario, id_rol, id_empleado, nombre_usuario, estado),
      INSERT,
      UPDATE(id_rol, id_empleado, nombre_usuario, estado),
      DELETE
ON public.usuario TO vf_gestion;

-- 4. Asegurar permisos de bitácoras del Trabajo 3 (cambio de precio, venta, stock)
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

-- 5. Marcador incremental de instalación
INSERT INTO public.comercio_instalacion (version)
VALUES ('VF-COMERCIO-PUBLIC-3')
ON CONFLICT (version) DO NOTHING;

COMMIT;
