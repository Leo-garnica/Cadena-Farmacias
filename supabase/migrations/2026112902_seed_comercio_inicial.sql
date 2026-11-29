-- ============================================================================
-- VitaFarma · Carga inicial de datos de la tienda (opcional / revisable)
-- ============================================================================
-- Ejecutar DESPUÉS de `2026112901_public_comercio.sql`.
--
-- IMPORTANTE:
--   - Este script conserva TODA la estructura de las 31 tablas académicas y
--     las 17 tablas de comercio en `public`, así como los triggers del Trabajo 3.
--   - Si deseas borrar los datos inventados anteriores antes de cargar estos
--     datos limpios, descomenta el bloque TRUNCATE de la sección 0.
--   - Al final (sección 6), reemplaza el UUID de ejemplo por el UUID real de
--     tu cuenta creada en Supabase Auth (Authentication -> Users) para entrar
--     inmediatamente como Supervisor departamental.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. OPCIONAL: Limpiar datos ficticios anteriores conservando estructura/triggers
--    Descomenta SOLO si estás seguro de reemplazar los datos de prueba previos.
-- ----------------------------------------------------------------------------

TRUNCATE TABLE
  public.evento_pedido,
  public.pedido_linea,
  public.venta_comercio_linea,
  public.movimiento_stock,
  public.venta_comercio,
  public.pedido,
  public.zona_envio,
  public.cliente_sucursal,
  public.alta_producto_comercio,
  public.evento_personal,
  public.solicitud_personal,
  public.personal_sucursal,
  public.supervisor_departamento,
  public.identidad_comercio,
  public.ciudad_departamento,
  public.departamento,
  public.bitacora_venta,
  public.bitacora_precio,
  public.bitacora_stock,
  public.asignacion_empleado_farmacia,
  public.receta_medica,
  public.factura,
  public.detalle_venta,
  public.venta,
  public.auditoria,
  public.usuario,
  public.salario,
  public.asignacion_turno,
  public.asignacion_farmaceutico,
  public.turno,
  public.empleado,
  public.cargo,
  public.rol,
  public.cliente,
  public.stock,
  public.lote,
  public.descuento,
  public.composicion,
  public.monodroga,
  public.medicamento,
  public.producto_proveedor,
  public.proveedor,
  public.producto,
  public.laboratorio,
  public.categoria,
  public.farmacia,
  public.ciudad
RESTART IDENTITY CASCADE;


-- ----------------------------------------------------------------------------
-- 1. Ciudades, departamentos y sucursales
-- ----------------------------------------------------------------------------
INSERT INTO public.ciudad (id_ciudad, nombre) VALUES
  (1, 'Cochabamba'),
  (2, 'Sucre')
ON CONFLICT (id_ciudad) DO UPDATE SET nombre = EXCLUDED.nombre;

INSERT INTO public.departamento (id_departamento, nombre) VALUES
  ('cochabamba', 'Cochabamba'),
  ('chuquisaca', 'Chuquisaca')
ON CONFLICT (id_departamento) DO UPDATE SET nombre = EXCLUDED.nombre;

INSERT INTO public.ciudad_departamento (id_ciudad, id_departamento) VALUES
  (1, 'cochabamba'),
  (2, 'chuquisaca')
ON CONFLICT (id_ciudad) DO UPDATE SET id_departamento = EXCLUDED.id_departamento;

INSERT INTO public.farmacia (id_farmacia, id_ciudad, nombre, direccion, telefono) VALUES
  (1, 1, 'Sucursal Centro', 'Av. Heroínas #420, Cochabamba', '4-4251010'),
  (2, 2, 'Sucursal Norte', 'Av. Hernando Siles #815, Sucre', '4-6452020'),
  (3, 1, 'Sucursal Sur', 'Av. Petrolera Km 3, Cochabamba', '4-4263030')
ON CONFLICT (id_farmacia) DO UPDATE
  SET id_ciudad = EXCLUDED.id_ciudad,
      nombre = EXCLUDED.nombre,
      direccion = EXCLUDED.direccion,
      telefono = EXCLUDED.telefono;

INSERT INTO public.zona_envio (id_farmacia, nombre, envio_centavos, plazo)
SELECT f.id_farmacia, 'Zona urbana de ' || c.nombre, 800, '45–90 min · envío local'
FROM public.farmacia f
JOIN public.ciudad c ON c.id_ciudad = f.id_ciudad
ON CONFLICT (id_farmacia, nombre) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Cargos, roles y usuario técnico de auditoría (antes de actualizar precios/stock
--    para compatibilidad total con los triggers del Trabajo 3)
-- ----------------------------------------------------------------------------
INSERT INTO public.cargo (id_cargo, nombre, descripcion, sueldo_base) VALUES
  (1, 'Atención en sucursal', 'Atención de caja y preparación de pedidos', 3200.00),
  (2, 'Jefatura de sucursal', 'Responsable operativo de sucursal', 4800.00)
ON CONFLICT (id_cargo) DO UPDATE SET nombre = EXCLUDED.nombre;

INSERT INTO public.rol (id_rol, nombre_rol, descripcion) VALUES
  (1, 'Consulta', 'Consulta de inventario e indicadores'),
  (2, 'Responsable', 'Operación y registro en bitácoras')
ON CONFLICT (id_rol) DO UPDATE SET nombre_rol = EXCLUDED.nombre_rol;

INSERT INTO public.empleado (id_empleado, id_cargo, id_farmacia, nombre_completo, fecha_ingreso) VALUES
  (1,     2, 1, 'Operador Sistema VitaFarma', CURRENT_DATE),
  (30004, 2, 1, 'Jefatura Centro',            CURRENT_DATE),
  (30005, 1, 1, 'Caja Centro',                CURRENT_DATE),
  (30009, 2, 2, 'Jefatura Norte',             CURRENT_DATE),
  (30010, 1, 2, 'Caja Norte',                 CURRENT_DATE),
  (30011, 2, 3, 'Jefatura Sur',               CURRENT_DATE),
  (30012, 1, 3, 'Caja Sur',                   CURRENT_DATE)
ON CONFLICT (id_empleado) DO UPDATE
  SET id_cargo = EXCLUDED.id_cargo,
      id_farmacia = EXCLUDED.id_farmacia,
      nombre_completo = EXCLUDED.nombre_completo;

INSERT INTO public.usuario (id_usuario, id_rol, id_empleado, nombre_usuario, contrasena, estado) VALUES
  (1, 2, 1, 'vitafarma_api', 'auth_externo_supabase', 'activo')
ON CONFLICT (id_usuario) DO NOTHING;

-- Fijar actor de transacción por si t3_registrar_cambio_precio / t3_registrar_cambio_stock están activos
SELECT set_config(
  'vitafarma.id_usuario',
  (SELECT id_usuario::text FROM public.usuario ORDER BY id_usuario LIMIT 1),
  true
);

-- ----------------------------------------------------------------------------
-- 3. Catálogo base: categorías, laboratorio, proveedores y 12 productos
-- ----------------------------------------------------------------------------
INSERT INTO public.categoria (id_categoria, nombre, descripcion) VALUES
  (1, 'Medicamentos', 'Analgésicos, antipiréticos y medicamentos de mostrador'),
  (2, 'Insumos', 'Material de curación, diagnóstico y bioseguridad'),
  (3, 'Cuidado personal', 'Higiene dermatológica y protección diaria')
ON CONFLICT (id_categoria) DO UPDATE
  SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion;

INSERT INTO public.laboratorio (id_laboratorio, nombre, telefono, pais_origen) VALUES
  (1, 'VitaFarma Labs', '4-4201000', 'Bolivia')
ON CONFLICT (id_laboratorio) DO NOTHING;

INSERT INTO public.proveedor (id_proveedor, nombre, telefono, direccion) VALUES
  (1, 'Distribuidora Médica Central', '4-4211100', 'Cochabamba'),
  (2, 'Insumos Andinos S.R.L.', '4-6422200', 'Sucre')
ON CONFLICT (id_proveedor) DO NOTHING;

INSERT INTO public.producto (codigo_producto, id_categoria, nombre, descripcion, presentacion, precio_compra, precio_venta) VALUES
  (101, 1, 'Paracetamol',      'Tabletas 500 mg para alivio de dolor y fiebre', 'Caja',    3.50,  6.00),
  (102, 2, 'Gasas estériles',  'Paquete de gasas estériles de algodón',         'Paquete', 4.00,  7.00),
  (103, 3, 'Jabón neutro',     'Jabón neutro dermatológico pH balanceado',      'Barra',   4.80,  8.00),
  (104, 2, 'Venda elástica',   'Venda elástica compresiva con broches',         'Rollo',   2.80,  5.00),
  (105, 2, 'Algodón',          'Algodón hidrófilo en bolsa sellada',            'Bolsa',   3.20,  6.00),
  (106, 2, 'Guantes',          'Guantes de nitrilo azul sin polvo',             'Caja',    4.20,  7.00),
  (107, 2, 'Termómetro',       'Termómetro digital de lectura rápida',          'Unidad',  4.80,  8.00),
  (108, 2, 'Cinta médica',     'Cinta microporosa hipoalergénica',              'Rollo',   2.80,  5.00),
  (109, 3, 'Crema de manos',   'Crema hidratante reparadora diaria',            'Tubo',    3.60,  6.00),
  (110, 2, 'Mascarillas',      'Mascarillas quirúrgicas tricapa',               'Caja',    4.00,  7.00),
  (111, 3, 'Protector solar',  'Protector solar FPS 50+ toque seco',            'Frasco',  5.00,  8.00),
  (112, 2, 'Apósitos',         'Apósitos adhesivos flexibles surtidos',         'Caja',    2.80,  5.00)
ON CONFLICT (codigo_producto) DO UPDATE
  SET id_categoria = EXCLUDED.id_categoria,
      nombre = EXCLUDED.nombre,
      descripcion = EXCLUDED.descripcion,
      presentacion = EXCLUDED.presentacion,
      precio_compra = EXCLUDED.precio_compra,
      precio_venta = EXCLUDED.precio_venta;

INSERT INTO public.medicamento (codigo_producto, id_laboratorio, fecha_vencimiento, accion_terapeutica) VALUES
  (101, 1, DATE '2030-12-31', 'Analgésico y antipirético')
ON CONFLICT (codigo_producto) DO NOTHING;

INSERT INTO public.producto_proveedor (codigo_producto, id_proveedor, precio_acordado) VALUES
  (101, 1, 3.50),
  (102, 2, 4.00)
ON CONFLICT (codigo_producto, id_proveedor) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Lotes vigentes y stock inicial por sucursal
-- ----------------------------------------------------------------------------
INSERT INTO public.lote (id_lote, codigo_producto, codigo_alfanumerico, fecha_fabricacion, fecha_vencimiento) VALUES
  (1, 101, 'VF-2026-101A', CURRENT_DATE - 60, CURRENT_DATE + 540),
  (2, 102, 'VF-2026-102A', CURRENT_DATE - 30, CURRENT_DATE + 365)
ON CONFLICT (id_lote) DO NOTHING;

INSERT INTO public.stock (id_farmacia, codigo_producto, id_lote, cantidad) VALUES
  -- Sucursal Centro (1)
  (1, 101, 1, 28), (1, 102, 2, 18), (1, 103, NULL, 15), (1, 104, NULL, 24),
  (1, 105, NULL, 20), (1, 106, NULL, 16), (1, 107, NULL, 10), (1, 108, NULL, 30),
  (1, 109, NULL, 14), (1, 110, NULL, 25), (1, 111, NULL, 12), (1, 112, NULL, 22),
  -- Sucursal Norte (2)
  (2, 101, 1, 24), (2, 102, 2, 12), (2, 103, NULL, 10), (2, 104, NULL, 16),
  (2, 105, NULL, 12), (2, 106, NULL, 14), (2, 107, NULL,  8), (2, 108, NULL, 18),
  (2, 109, NULL, 10), (2, 110, NULL, 15), (2, 111, NULL, 10), (2, 112, NULL, 14),
  -- Sucursal Sur (3)
  (3, 101, 1, 18), (3, 102, 2, 10), (3, 103, NULL,  8), (3, 104, NULL, 14),
  (3, 105, NULL, 10), (3, 106, NULL, 10), (3, 107, NULL,  6), (3, 108, NULL, 12),
  (3, 109, NULL,  8), (3, 110, NULL, 12), (3, 111, NULL,  8), (3, 112, NULL, 10)
ON CONFLICT (id_farmacia, codigo_producto) DO UPDATE
  SET id_lote = EXCLUDED.id_lote,
      cantidad = EXCLUDED.cantidad;

-- ----------------------------------------------------------------------------
-- 4. Cliente mostrador por defecto en las 3 sucursales
-- ----------------------------------------------------------------------------
INSERT INTO public.cliente (id_cliente, nombres, apellidos) VALUES
  (1, 'Cliente', 'Mostrador')
ON CONFLICT (id_cliente) DO NOTHING;

INSERT INTO public.cliente_sucursal (id_farmacia, id_cliente) VALUES
  (1, 1), (2, 1), (3, 1)
ON CONFLICT (id_farmacia, id_cliente) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Re-sincronizar secuencia de IDs encima de todos los datos cargados
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 6. Siguiente paso: crea las cuentas en Supabase -> Authentication -> Users
--    y luego ejecuta `2026112903_vincular_cuentas_supabase.sql` para vincular
--    automáticamente los 2 supervisores, 3 jefes, 3 cajeros y el cliente.
-- ----------------------------------------------------------------------------

COMMIT;
