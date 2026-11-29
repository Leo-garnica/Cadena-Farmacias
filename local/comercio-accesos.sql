DO $$ BEGIN
  IF current_database() <> 'vitafarma_comercio' THEN
    RAISE EXCEPTION 'Destino incorrecto para los accesos de comercio';
  END IF;
END $$;

-- Secuencia unificada en public (mismo objeto que en Supabase)
CREATE SEQUENCE IF NOT EXISTS public.comercio_identificador_seq
  AS integer
  START WITH 100000
  INCREMENT BY 1;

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

CREATE TABLE IF NOT EXISTS public.comercio_instalacion (
  version character varying(60) NOT NULL,
  instalado_en timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT comercio_instalacion_pkey PRIMARY KEY (version)
);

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

GRANT USAGE, SELECT ON SEQUENCE public.comercio_identificador_seq TO vf_gestion;
GRANT SELECT ON
  public.comercio_instalacion,
  public.departamento,
  public.supervisor_departamento,
  public.ciudad_departamento
TO vf_gestion;
GRANT SELECT, INSERT, UPDATE(tipo, nombre, correo, id_cliente) ON public.identidad_comercio TO vf_gestion;
GRANT SELECT, INSERT, UPDATE(rol, activo, aprobado_por, actualizado_en) ON public.personal_sucursal TO vf_gestion;
GRANT SELECT, INSERT, UPDATE(estado, resuelto_en, resuelto_por) ON public.solicitud_personal TO vf_gestion;
GRANT SELECT, INSERT ON public.evento_personal TO vf_gestion;

SELECT NOT EXISTS (
  SELECT FROM public.comercio_instalacion WHERE version = 'VF-COMERCIO-PUBLIC-1'
) AS inicializar_accesos \gset
\if :inicializar_accesos
INSERT INTO public.departamento (id_departamento, nombre)
VALUES ('cochabamba', 'Cochabamba'), ('chuquisaca', 'Chuquisaca')
ON CONFLICT (id_departamento) DO NOTHING;

INSERT INTO public.ciudad_departamento (id_ciudad, id_departamento)
VALUES (1, 'cochabamba'), (2, 'chuquisaca')
ON CONFLICT (id_ciudad) DO NOTHING;

INSERT INTO public.empleado (id_empleado, id_cargo, id_farmacia, nombre_completo) VALUES
  (30004, 2, 1, 'Jefatura Centro'),
  (30005, 1, 1, 'Caja Centro'),
  (30009, 2, 2, 'Jefatura Norte'),
  (30010, 1, 2, 'Caja Norte')
ON CONFLICT (id_empleado) DO NOTHING;

INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente) VALUES
  ('00000000-0000-4000-8000-000000000002', 'personal', 'Supervisión Cochabamba', 'supervisor@vitafarma.test', NULL),
  ('00000000-0000-4000-8000-000000000004', 'personal', 'Jefatura Centro', 'jefe.centro@vitafarma.test', NULL),
  ('00000000-0000-4000-8000-000000000005', 'personal', 'Caja Centro', 'caja.centro@vitafarma.test', NULL),
  ('00000000-0000-4000-8000-000000000006', 'cliente', 'Cliente de práctica', 'cliente@vitafarma.test', 1),
  ('00000000-0000-4000-8000-000000000008', 'personal', 'Supervisión Chuquisaca', 'supervisor.sucre@vitafarma.test', NULL),
  ('00000000-0000-4000-8000-000000000009', 'personal', 'Jefatura Norte', 'jefe.norte@vitafarma.test', NULL),
  ('00000000-0000-4000-8000-000000000010', 'personal', 'Caja Norte', 'caja.norte@vitafarma.test', NULL)
ON CONFLICT (subject) DO NOTHING;

INSERT INTO public.supervisor_departamento (id_departamento, subject) VALUES
  ('cochabamba', '00000000-0000-4000-8000-000000000002'),
  ('chuquisaca', '00000000-0000-4000-8000-000000000008')
ON CONFLICT (id_departamento) DO NOTHING;

INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, aprobado_por) VALUES
  ('00000000-0000-4000-8000-000000000004', 1, 30004, 'jefe', '00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000005', 1, 30005, 'empleado', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8000-000000000009', 2, 30009, 'jefe', '00000000-0000-4000-8000-000000000008'),
  ('00000000-0000-4000-8000-000000000010', 2, 30010, 'empleado', '00000000-0000-4000-8000-000000000009')
ON CONFLICT (subject, id_farmacia) DO NOTHING;

INSERT INTO public.comercio_instalacion (version) VALUES ('VF-COMERCIO-PUBLIC-1')
ON CONFLICT (version) DO NOTHING;
\endif

-- Una segunda sucursal de Cochabamba permite probar el ranking departamental.
INSERT INTO public.farmacia (id_farmacia, id_ciudad, nombre, direccion)
VALUES (3, 1, 'Sucursal Sur', 'Dirección de práctica Sur')
ON CONFLICT (id_farmacia) DO NOTHING;

INSERT INTO public.empleado (id_empleado, id_cargo, id_farmacia, nombre_completo) VALUES
  (30011, 2, 3, 'Jefatura Sur'), (30012, 1, 3, 'Caja Sur')
ON CONFLICT (id_empleado) DO NOTHING;

INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo, id_cliente) VALUES
  ('00000000-0000-4000-8000-000000000011', 'personal', 'Jefatura Sur', 'jefe.sur@vitafarma.test', NULL),
  ('00000000-0000-4000-8000-000000000012', 'personal', 'Caja Sur', 'caja.sur@vitafarma.test', NULL)
ON CONFLICT (subject) DO NOTHING;

INSERT INTO public.personal_sucursal (subject, id_farmacia, id_empleado, rol, aprobado_por) VALUES
  ('00000000-0000-4000-8000-000000000011', 3, 30011, 'jefe', '00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000012', 3, 30012, 'empleado', '00000000-0000-4000-8000-000000000011')
ON CONFLICT (subject, id_farmacia) DO NOTHING;

INSERT INTO public.stock (id_farmacia, codigo_producto, cantidad) VALUES
  (3, 104, 8), (3, 106, 3), (3, 107, 2), (3, 110, 5)
ON CONFLICT (id_farmacia, codigo_producto) DO NOTHING;
