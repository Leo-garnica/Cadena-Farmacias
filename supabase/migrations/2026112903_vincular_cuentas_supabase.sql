-- ============================================================================
-- VitaFarma · Paso 3: Vincular automáticamente las cuentas de Supabase Auth
-- ============================================================================
-- Ejecutar en Supabase -> SQL Editor DESPUÉS de:
--   1) Haber ejecutado `2026112901_public_comercio.sql`
--   2) Haber ejecutado `2026112902_seed_comercio_inicial.sql`
--   3) Haber creado las cuentas en Supabase -> Authentication -> Users
--      (con "Auto Confirm User" activado).
--
-- Este script busca automáticamente el UUID de cada correo en `auth.users`
-- y asigna los roles (2 supervisores, 3 jefes, 3 empleados de caja y 1 cliente).
-- Si usas otros correos propios, solo cambia los correos abajo antes de correrlo.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_sup_cbba  uuid;
  v_sup_sucre uuid;
  v_jefe_c    uuid;
  v_caja_c    uuid;
  v_jefe_n    uuid;
  v_caja_n    uuid;
  v_jefe_s    uuid;
  v_caja_s    uuid;
  v_cliente   uuid;
BEGIN
  SELECT id INTO v_sup_cbba  FROM auth.users WHERE lower(email) = 'supervisor@vitafarma.test' LIMIT 1;
  SELECT id INTO v_sup_sucre FROM auth.users WHERE lower(email) = 'supervisor.sucre@vitafarma.test' LIMIT 1;
  SELECT id INTO v_jefe_c    FROM auth.users WHERE lower(email) = 'jefe.centro@vitafarma.test' LIMIT 1;
  SELECT id INTO v_caja_c    FROM auth.users WHERE lower(email) = 'caja.centro@vitafarma.test' LIMIT 1;
  SELECT id INTO v_jefe_n    FROM auth.users WHERE lower(email) = 'jefe.norte@vitafarma.test' LIMIT 1;
  SELECT id INTO v_caja_n    FROM auth.users WHERE lower(email) = 'caja.norte@vitafarma.test' LIMIT 1;
  SELECT id INTO v_jefe_s    FROM auth.users WHERE lower(email) = 'jefe.sur@vitafarma.test' LIMIT 1;
  SELECT id INTO v_caja_s    FROM auth.users WHERE lower(email) = 'caja.sur@vitafarma.test' LIMIT 1;
  SELECT id INTO v_cliente   FROM auth.users WHERE lower(email) = 'cliente@vitafarma.test' LIMIT 1;

  IF v_sup_cbba IS NULL THEN
    RAISE EXCEPTION 'Primero crea el usuario supervisor@vitafarma.test en Authentication -> Users.';
  END IF;

  -- 1. Supervisores departamentales
  INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
  VALUES (v_sup_cbba, 'personal', 'Supervisión Cochabamba', 'supervisor@vitafarma.test', NULL)
  ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

  INSERT INTO public.supervisor_departamento (id_departamento, subject)
  VALUES ('cochabamba', v_sup_cbba)
  ON CONFLICT (id_departamento) DO UPDATE SET subject = EXCLUDED.subject;

  IF v_sup_sucre IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_sup_sucre, 'personal', 'Supervisión Chuquisaca', 'supervisor.sucre@vitafarma.test', NULL)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

    INSERT INTO public.supervisor_departamento (id_departamento, subject)
    VALUES ('chuquisaca', v_sup_sucre)
    ON CONFLICT (id_departamento) DO UPDATE SET subject = EXCLUDED.subject;
  END IF;

  -- 2. Sucursal Centro (id_farmacia = 1)
  IF v_jefe_c IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_jefe_c, 'personal', 'Jefatura Centro', 'jefe.centro@vitafarma.test', NULL)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

    INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, activo, aprobado_por)
    VALUES (v_jefe_c, 1, 30004, 'jefe', true, v_sup_cbba)
    ON CONFLICT (subject, id_farmacia) DO UPDATE SET rol = 'jefe', activo = true, aprobado_por = EXCLUDED.aprobado_por;
  END IF;

  IF v_caja_c IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_caja_c, 'personal', 'Caja Centro', 'caja.centro@vitafarma.test', NULL)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

    INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, activo, aprobado_por)
    VALUES (v_caja_c, 1, 30005, 'empleado', true, COALESCE(v_jefe_c, v_sup_cbba))
    ON CONFLICT (subject, id_farmacia) DO UPDATE SET rol = 'empleado', activo = true, aprobado_por = EXCLUDED.aprobado_por;
  END IF;

  -- 3. Sucursal Norte (id_farmacia = 2)
  IF v_jefe_n IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_jefe_n, 'personal', 'Jefatura Norte', 'jefe.norte@vitafarma.test', NULL)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

    INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, activo, aprobado_por)
    VALUES (v_jefe_n, 2, 30009, 'jefe', true, COALESCE(v_sup_sucre, v_sup_cbba))
    ON CONFLICT (subject, id_farmacia) DO UPDATE SET rol = 'jefe', activo = true, aprobado_por = EXCLUDED.aprobado_por;
  END IF;

  IF v_caja_n IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_caja_n, 'personal', 'Caja Norte', 'caja.norte@vitafarma.test', NULL)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

    INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, activo, aprobado_por)
    VALUES (v_caja_n, 2, 30010, 'empleado', true, COALESCE(v_jefe_n, v_sup_sucre, v_sup_cbba))
    ON CONFLICT (subject, id_farmacia) DO UPDATE SET rol = 'empleado', activo = true, aprobado_por = EXCLUDED.aprobado_por;
  END IF;

  -- 4. Sucursal Sur (id_farmacia = 3)
  IF v_jefe_s IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_jefe_s, 'personal', 'Jefatura Sur', 'jefe.sur@vitafarma.test', NULL)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

    INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, activo, aprobado_por)
    VALUES (v_jefe_s, 3, 30011, 'jefe', true, v_sup_cbba)
    ON CONFLICT (subject, id_farmacia) DO UPDATE SET rol = 'jefe', activo = true, aprobado_por = EXCLUDED.aprobado_por;
  END IF;

  IF v_caja_s IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_caja_s, 'personal', 'Caja Sur', 'caja.sur@vitafarma.test', NULL)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'personal', nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;

    INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, activo, aprobado_por)
    VALUES (v_caja_s, 3, 30012, 'empleado', true, COALESCE(v_jefe_s, v_sup_cbba))
    ON CONFLICT (subject, id_farmacia) DO UPDATE SET rol = 'empleado', activo = true, aprobado_por = EXCLUDED.aprobado_por;
  END IF;

  -- 5. Cliente de práctica inicial (otros clientes nuevos se registran directo desde /tienda/entrar)
  IF v_cliente IS NOT NULL THEN
    INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente)
    VALUES (v_cliente, 'cliente', 'Cliente Mostrador', 'cliente@vitafarma.test', 1)
    ON CONFLICT (subject) DO UPDATE SET tipo = 'cliente', id_cliente = 1, nombre = EXCLUDED.nombre, correo = EXCLUDED.correo;
  END IF;
END $$;

COMMIT;

-- Comprobación rápida: debería mostrar todos los usuarios vinculados con sus roles
SELECT ic.correo, ic.tipo, sd.id_departamento AS supervisor_de, ps.id_farmacia AS sucursal, ps.rol
FROM public.identidad_comercio ic
LEFT JOIN public.supervisor_departamento sd ON sd.subject = ic.subject
LEFT JOIN public.personal_sucursal ps ON ps.subject = ic.subject
ORDER BY ic.tipo, ic.correo;
