import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common'
import { commerceConnection } from '../dist/modules/access/public.js'
import {
  adminReferences, createLaboratory, deleteCustomer, deleteProductRecord, listCustomers,
  parseDiscountInput, parsePayrollInput, updateProductRecord,
} from '../dist/modules/sales/commerce/admin.js'
import { changeOrder, ownOrders, payOrder } from '../dist/modules/sales/commerce/orders.js'
import { addCounterCustomer, addProduct, branchCustomers } from '../dist/modules/sales/commerce/records.js'
import { counterSale, registerSale } from '../dist/modules/sales/commerce/sales.js'
import { CommerceStaff } from '../dist/modules/staff/commerce/commerce-staff.service.js'
import { cancelStockShipment, createStockShipment, lockInventory, resolveStockShipment } from '../dist/modules/sales/commerce/stock.js'
import { optionalCi, optionalNit, optionalProductImage } from '../dist/modules/sales/commerce/validation.js'

test('ownOrders loads linked sales in one batched query without N+1 roundtrips', async () => {
  const queries = []
  const db = {
    async query(sql, params) {
      queries.push({ sql, params })
      if (sql.includes('WITH vencidos')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM public.pedido p')) {
        return {
          rows: [
            {
              id: 1, farmacia: 1, modalidad: 'retiro', estado: 'entregado', fecha: '2026-11-22T10:00:00Z',
              vence: null, asignado: 'staff-1', totalCentavos: '1200', envioCentavos: 0,
              cliente_sub: 'cust-1', codigo_retiro: '123456', direccion: null, venta: 101,
              items: [{ codigo: 101, nombre: 'Paracetamol', cantidad: 2, precioCentavos: 600 }],
            },
            {
              id: 2, farmacia: 1, modalidad: 'retiro', estado: 'entregado', fecha: '2026-11-22T11:00:00Z',
              vence: null, asignado: 'staff-1', totalCentavos: '500', envioCentavos: 0,
              cliente_sub: 'cust-1', codigo_retiro: '654321', direccion: null, venta: 102,
              items: [{ codigo: 108, nombre: 'Cinta médica', cantidad: 1, precioCentavos: 500 }],
            },
          ],
        }
      }
      if (sql.includes('FROM public.venta_comercio v') && sql.includes('v.id_venta = ANY')) {
        assert.deepEqual(params, [[101, 102]])
        return {
          rows: [
            { id: 101, farmacia: 1, farmaciaNombre: 'Sucursal Centro', farmaciaDireccion: 'Av. Principal', farmaciaCiudad: 'Cochabamba', clienteNombre: 'Ana Pérez', fecha: '2026-11-22T10:05:00Z', canal: 'online', totalCentavos: '1200', empleado: 'staff-1', pedido: 1, revertida: false, items: [] },
            { id: 102, farmacia: 1, farmaciaNombre: 'Sucursal Centro', farmaciaDireccion: 'Av. Principal', farmaciaCiudad: 'Cochabamba', clienteNombre: 'Ana Pérez', fecha: '2026-11-22T11:05:00Z', canal: 'online', totalCentavos: '500', empleado: 'staff-1', pedido: 2, revertida: false, items: [] },
          ],
        }
      }
      assert.fail('Unexpected query: ' + sql)
    },
  }

  const orders = await ownOrders(db, 'cust-1')
  assert.equal(orders.length, 2)
  assert.equal(orders[0].venta.id, 101)
  assert.equal(orders[1].venta.id, 102)
  assert.equal('empleado' in orders[0].venta, false)
  assert.equal(queries.filter(q => q.sql.includes('FROM public.venta_comercio')).length, 1)
})

test('lockInventory acquires all stock locks and reads post-lock reservations in two batched queries', async () => {
  const queries = []
  const db = {
    async query(sql, params) {
      queries.push({ sql, params })
      if (sql.includes('FOR UPDATE OF s FOR SHARE OF p')) {
        assert.deepEqual(params, [1, [101, 108]])
        return {
          rows: [
            { codigo: 101, cantidad: 5, lote: 1, nombre: 'Paracetamol', precio: '600', vendible: true },
            { codigo: 108, cantidad: 4, lote: null, nombre: 'Cinta médica', precio: '500', vendible: true },
          ],
        }
      }
      if (sql.includes('GROUP BY i.codigo_producto')) {
        return { rows: [{ codigo: 101, cantidad: 2 }] }
      }
      assert.fail('Unexpected query: ' + sql)
    },
  }

  const lines = await lockInventory(db, 1, [{ codigo: 101, cantidad: 3 }, { codigo: 108, cantidad: 2 }])
  assert.equal(queries.length, 2)
  assert.deepEqual(lines, [
    { codigo: 101, cantidad: 3, nombre: 'Paracetamol', precioCentavos: 600, lote: 1 },
    { codigo: 108, cantidad: 2, nombre: 'Cinta médica', precioCentavos: 500, lote: null },
  ])

  await assert.rejects(
    () => lockInventory(db, 1, [{ codigo: 101, cantidad: 4 }, { codigo: 108, cantidad: 1 }]),
    ConflictException,
  )
})

test('payOrder inserts multiple order lines in a single unnest batch query', async () => {
  const queries = []
  const db = {
    async query(sql, params) {
      queries.push({ sql, params })
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
      if (sql.includes('SELECT id_pedido AS id, cliente_sub, solicitud FROM public.pedido')) return { rows: [] }
      if (sql.includes('FOR UPDATE OF s FOR SHARE OF p')) {
        return {
          rows: [
            { codigo: 101, cantidad: 10, lote: null, nombre: 'Paracetamol', precio: '600', vendible: true },
            { codigo: 104, cantidad: 10, lote: null, nombre: 'Venda elástica', precio: '500', vendible: true },
          ],
        }
      }
      if (sql.includes('GROUP BY i.codigo_producto')) return { rows: [] }
      if (sql.includes('INSERT INTO public.pedido(')) return { rows: [{ id: 77 }] }
      if (sql.includes('INSERT INTO public.pedido_linea')) return { rows: [] }
      if (sql.includes('INSERT INTO public.evento_pedido')) return { rows: [] }
      if (sql.includes('FROM public.pedido p WHERE p.id_pedido=$1')) {
        return {
          rows: [{
            id: 77, farmacia: 1, modalidad: 'retiro', estado: 'confirmado', fecha: '2026-11-22T12:00:00Z',
            vence: '2026-11-23T12:00:00Z', asignado: null, totalCentavos: '1700', envioCentavos: 0,
            cliente_sub: 'cust-1', codigo_retiro: '999888', direccion: null, venta: null,
            items: [
              { codigo: 101, nombre: 'Paracetamol', cantidad: 2, precioCentavos: 600 },
              { codigo: 104, nombre: 'Venda elástica', cantidad: 1, precioCentavos: 500 },
            ],
          }],
        }
      }
      assert.fail('Unexpected query: ' + sql)
    },
  }

  const order = await payOrder(db, 'cust-1', 1, {
    operacion: '00000000-0000-4000-8000-000000000099',
    solicitud: 'fp',
    farmacia: 1,
    modalidad: 'retiro',
    zona: null,
    direccion: null,
    items: [{ codigo: 101, cantidad: 2 }, { codigo: 104, cantidad: 1 }],
    expected: 1700,
  })
  assert.equal(order.id, 77)
  const lineInserts = queries.filter(q => q.sql.includes('INSERT INTO public.pedido_linea'))
  assert.equal(lineInserts.length, 1)
  assert.deepEqual(lineInserts[0].params, [77, [101, 104], ['Paracetamol', 'Venda elástica'], [2, 1], [600, 500]])
})

test('commerceConnection validates remote Supabase TLS pooler URLs and rejects privileged roles', () => {
  const valid = commerceConnection({
    SUPABASE_URL: 'https://izwlomjiggiftmkxjdts.supabase.co',
    VITAFARMA_COMMERCE_DATABASE_URL: 'postgresql://vf_gestion.izwlomjiggiftmkxjdts:secret@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=verify-full&pgbouncer=true',
  })
  assert.equal(valid?.mode, 'remote')
  assert.equal(valid?.database, 'postgres')
  assert.equal(valid?.port, 6543)
  assert.deepEqual(valid?.ssl, { rejectUnauthorized: true })

  // Privileged user or insecure TLS must be rejected
  assert.equal(commerceConnection({
    SUPABASE_URL: 'https://izwlomjiggiftmkxjdts.supabase.co',
    VITAFARMA_COMMERCE_DATABASE_URL: 'postgresql://postgres.izwlomjiggiftmkxjdts:secret@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=verify-full',
  }), null)
  assert.equal(commerceConnection({
    SUPABASE_URL: 'https://izwlomjiggiftmkxjdts.supabase.co',
    VITAFARMA_COMMERCE_DATABASE_URL: 'postgresql://vf_gestion:secret@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require',
  }), null)
})

test('registerSale cooperates with academic Trabajo 3 triggers without double-deducting stock', async () => {
  const queries = []
  const db = {
    async query(sql, params) {
      queries.push({ sql, params })
      if (sql.includes('FROM pg_trigger')) {
        return {
          rows: [
            { tgname: 't3_validar_stock_venta' },
            { tgname: 't3_descontar_stock_venta' },
            { tgname: 't3_registrar_venta' },
            { tgname: 't3_registrar_cambio_stock' },
          ],
          rowCount: 4,
        }
      }
      if (sql.includes('FROM public.empleado')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('FROM public.usuario WHERE id_empleado=$1')) return { rows: [{ id_usuario: 7 }], rowCount: 1 }
      if (sql.includes("set_config('vitafarma.id_usuario'")) return { rows: [{}], rowCount: 1 }
      if (sql.includes('INSERT INTO public.venta(')) return { rows: [{ id_venta: 5001 }], rowCount: 1 }
      if (sql.includes('INSERT INTO public.venta_comercio ')) return { rows: [], rowCount: 1 }
      if (sql.includes('INSERT INTO public.detalle_venta')) return { rows: [], rowCount: 1 }
      if (sql.includes('INSERT INTO public.venta_comercio_linea')) return { rows: [], rowCount: 1 }
      if (sql.includes('INSERT INTO public.movimiento_stock')) return { rows: [], rowCount: 1 }
      assert.fail('Unexpected query (must not manually UPDATE public.stock when trigger is active): ' + sql)
    },
  }

  const saleId = await registerSale(db, {
    farmacia: 1,
    cliente: 1,
    empleado: 30005,
    sub: '00000000-0000-4000-8000-000000000005',
    lines: [{ codigo: 101, nombre: 'Paracetamol', cantidad: 2, precioCentavos: 600, lote: 1 }],
    total: 1200,
    operacion: '00000000-0000-4000-8000-0000000000aa',
    solicitud: 'fp',
  })
  assert.equal(saleId, 5001)
  assert.equal(queries.filter(q => q.sql.includes("set_config('vitafarma.id_usuario'")).length, 1)
  assert.equal(queries.filter(q => q.sql.includes('UPDATE public.stock')).length, 0)

  // Unknown third-party triggers must still be rejected
  await assert.rejects(
    () => registerSale(
      { async query() { return { rows: [{ tgname: 'unknown_custom_trigger' }], rowCount: 1 } } },
      { farmacia: 1, cliente: 1, empleado: 1, sub: 'u', lines: [], total: 0 },
    ),
    ConflictException,
  )
})

test('jefe solo gestiona pedidos: no puede tomar pedidos ni reasignarlos a otro jefe', async () => {
  const lockedOrderRow = {
    id: 50, cliente_sub: 'cust-1', cliente_id: 1, farmacia: 1, modalidad: 'retiro',
    estado: 'confirmado', asignado: null, codigo_retiro: '123456', venta: null, total_centavos: '600', vigente: true,
  }
  const db = {
    async query(sql) {
      if (sql.includes('FROM public.pedido WHERE id_pedido=$1 FOR UPDATE')) return { rows: [lockedOrderRow], rowCount: 1 }
      assert.fail('Unexpected query: ' + sql)
    },
  }
  const access = {
    async requireBranch(_db, _sub, _branch, roles) {
      if (roles.includes('jefe')) return { id: 1, nombre: 'Sucursal Centro', departamento: 'Cochabamba', rol: 'jefe', empleadoId: 30004 }
      throw new ForbiddenException()
    },
  }

  await assert.rejects(
    () => changeOrder(db, access, 'jefe-1', 50, { accion: 'tomar', codigoRetiro: null, motivo: null, empleadoSub: null }),
    ForbiddenException,
  )
})

test('envio_stock: supervisor crea envío pendiente sin alterar stock y jefe confirma recepción acreditando stock', async () => {
  const queries = []
  const db = {
    async query(sql, params) {
      queries.push({ sql, params })
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
      if (sql.includes('SELECT id_envio, enviado_por, solicitud FROM public.envio_stock')) return { rows: [] }
      if (sql.includes('FROM public.producto WHERE codigo_producto=$1 FOR SHARE')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('INSERT INTO public.envio_stock')) return { rows: [{ id_envio: 91 }], rowCount: 1 }
      if (sql.includes('FROM public.envio_stock e') && sql.includes('WHERE e.id_envio=$1')) {
        const resolved = queries.some(q => q.sql.includes('UPDATE public.envio_stock'))
        return {
          rows: [{
            id: 91, farmacia: 1, codigo: 101, productoNombre: 'Paracetamol', presentacion: 'Caja',
            cantidad: 20, motivo: 'Reposición semanal', estado: resolved ? 'recibido' : 'pendiente',
            fechaEnvio: '2026-11-29T18:00:00Z', enviadoPor: 'sup-1', enviadoPorNombre: 'Supervisión',
            resueltoPor: resolved ? 'jefe-1' : null, resueltoPorNombre: resolved ? 'Jefatura Centro' : null,
            fechaResolucion: resolved ? '2026-11-29T18:10:00Z' : null, observacion: resolved ? 'Recibido conforme' : null,
          }],
          rowCount: 1,
        }
      }
      if (sql.includes('FROM public.envio_stock WHERE id_envio=$1 FOR UPDATE')) {
        return { rows: [{ id_envio: 91, id_farmacia: 1, codigo_producto: 101, cantidad: 20, motivo: 'Reposición semanal', estado: 'pendiente' }], rowCount: 1 }
      }
      if (sql.includes('FROM public.usuario')) return { rows: [{ id_usuario: 7 }], rowCount: 1 }
      if (sql.includes("set_config('vitafarma.id_usuario'")) return { rows: [{}], rowCount: 1 }
      if (sql.includes('INSERT INTO public.stock(')) return { rows: [], rowCount: 0 }
      if (sql.includes('SELECT cantidad FROM public.stock')) return { rows: [{ cantidad: 8 }], rowCount: 1 }
      if (sql.includes('UPDATE public.stock SET cantidad=$3')) {
        assert.deepEqual(params, [1, 101, 28])
        return { rows: [], rowCount: 1 }
      }
      if (sql.includes('INSERT INTO public.movimiento_stock')) return { rows: [], rowCount: 1 }
      if (sql.includes('UPDATE public.envio_stock')) return { rows: [], rowCount: 1 }
      assert.fail('Unexpected query: ' + sql)
    },
  }

  const created = await createStockShipment(db, 'sup-1', {
    operacion: '00000000-0000-4000-8000-0000000000bb',
    solicitud: 'fp-ship',
    farmacia: 1,
    codigo: 101,
    cantidad: 20,
    motivo: 'Reposición semanal',
  })
  assert.equal(created.estado, 'pendiente')
  assert.equal(queries.filter(q => q.sql.includes('UPDATE public.stock')).length, 0)

  const received = await resolveStockShipment(db, 'jefe-1', 30004, 91, 'recibido', 'Recibido conforme')
  assert.equal(received.estado, 'recibido')
  assert.equal(queries.filter(q => q.sql.includes('UPDATE public.stock')).length, 1)
  assert.equal(queries.filter(q => q.sql.includes('INSERT INTO public.movimiento_stock')).length, 1)
})

test('admin: valida planillas salariales, descuentos, borrado protegido de clientes y auditoría de cambio de precio', async () => {
  const payroll = parsePayrollInput({
    farmacia: 1, empleadoId: 30005, sueldoBaseCentavos: 350000, antiguedadCentavos: 25000,
    bonosCentavos: 15000, descuentosCentavos: 10000, fechaElaboracion: '2026-11-30', fechaCobro: '2026-12-01',
  })
  assert.equal(payroll.totalCobrarCentavos, 380000)

  assert.throws(() => parsePayrollInput({
    farmacia: 1, empleadoId: 30005, sueldoBaseCentavos: 10000, antiguedadCentavos: 0,
    bonosCentavos: 0, descuentosCentavos: 20000, fechaElaboracion: '2026-11-30',
  }), BadRequestException)

  assert.throws(() => parseDiscountInput({
    farmacia: 1, codigoProducto: 101, descripcion: 'Promo', porcentaje: 120,
    fechaInicio: '2026-12-01', fechaFin: '2026-12-10',
  }), BadRequestException)

  assert.throws(() => parseDiscountInput({
    farmacia: 1, codigoProducto: 101, descripcion: 'Promo', porcentaje: 15,
    fechaInicio: '2026-12-10', fechaFin: '2026-12-01',
  }), BadRequestException)

  // Cliente con ventas existentes no puede eliminarse (409 Conflict)
  await assert.rejects(() => deleteCustomer({
    async query(sql) {
      if (sql.includes('FROM public.cliente WHERE id_cliente=$1')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('FROM public.venta WHERE id_cliente=$1')) return { rows: [{}], rowCount: 1 }
      assert.fail('Unexpected query: ' + sql)
    },
  }, 1, 1, true), ConflictException)

  // Editar precio fija vitafarma.id_usuario antes del UPDATE para el trigger t3_registrar_cambio_precio
  const priceQueries = []
  await updateProductRecord({
    async query(sql, params) {
      priceQueries.push({ sql, params })
      if (sql.includes('FROM public.categoria')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('FROM public.usuario ORDER BY id_usuario')) return { rows: [{ id_usuario: 7 }], rowCount: 1 }
      if (sql.includes("set_config('vitafarma.id_usuario'")) return { rows: [{}], rowCount: 1 }
      if (sql.includes('UPDATE public.producto')) return { rows: [], rowCount: 1 }
      if (sql.includes('FROM public.producto p')) {
        return { rows: [{ codigo: 101, nombre: 'Paracetamol', presentacion: 'Caja', descripcion: null, categoriaId: 1, categoriaNombre: 'Medicamentos', precioCompraCentavos: 400, precioVentaCentavos: 750, stock: 8, medicamento: null }], rowCount: 1 }
      }
      assert.fail('Unexpected query: ' + sql)
    },
  }, 101, 1, { nombre: 'Paracetamol', presentacion: 'Caja', categoriaId: 1, precioVentaCentavos: 750, precioCompraCentavos: 400 })
  const actorIdx = priceQueries.findIndex(q => q.sql.includes("set_config('vitafarma.id_usuario'"))
  const updateIdx = priceQueries.findIndex(q => q.sql.includes('UPDATE public.producto'))
  assert.ok(actorIdx >= 0 && updateIdx > actorIdx)
  assert.ok(!priceQueries[updateIdx].sql.includes('$6::bigint'), 'No debe mezclar casts bigint/numeric en $6')
})

test('admin: listCustomers usa todos los parámetros SQL ($1..$N) y adminReferences ejecuta consultas secuenciales en PoolClient', async () => {
  const seen = []
  let inFlight = 0
  const db = {
    async query(sql, params = []) {
      assert.equal(inFlight, 0, 'No se deben ejecutar consultas concurrentes sobre un mismo PoolClient')
      inFlight += 1
      await Promise.resolve()
      inFlight -= 1
      // Verifica que todo parámetro $1..$N pasado en params aparezca realmente en el SQL (evita error PostgreSQL 42P18)
      for (let i = 1; i <= params.length; i += 1) {
        assert.match(sql, new RegExp(`\\$${i}\\b`), `Parámetro $${i} sin usar en SQL: ${sql}`)
      }
      seen.push({ sql, params })
      return { rows: [], rowCount: 0 }
    },
  }

  await listCustomers(db, 1, true, '')
  await listCustomers(db, 1, false, 'ana')
  await adminReferences(db, 1, 'sup-1')
  assert.equal(seen[0].params.length, 1)
  assert.equal(seen[1].params.length, 2)
  assert.equal(seen.length, 8)
})

test('qa: valida CI (6-8 dígitos), NIT (5-12 dígitos), imágenes seguras, laboratorios, vencimiento de lote y borrado de producto/envío', async () => {
  // CI: 6 a 8 dígitos exactos
  assert.equal(optionalCi('7845123'), '7845123')
  assert.equal(optionalCi('123456'), '123456')
  assert.equal(optionalCi('12345678'), '12345678')
  assert.equal(optionalCi(''), null)
  assert.throws(() => optionalCi('12345'), BadRequestException)
  assert.throws(() => optionalCi('123456789'), BadRequestException)
  assert.throws(() => optionalCi('784512A'), BadRequestException)

  // NIT: 5 a 12 dígitos exactos
  assert.equal(optionalNit('12345'), '12345')
  assert.equal(optionalNit('102030401512'), '102030401512')
  assert.equal(optionalNit(''), null)
  assert.throws(() => optionalNit('1234'), BadRequestException)
  assert.throws(() => optionalNit('1234567890123'), BadRequestException)

  // Imágenes permitidas (WebP/PNG base64) vs bloqueadas (SVG/JS)
  const webpSample = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='
  assert.equal(optionalProductImage(webpSample), webpSample)
  assert.throws(() => optionalProductImage('data:image/svg+xml;base64,PHN2Zz4='), BadRequestException)
  assert.throws(() => optionalProductImage('javascript:alert(1)'), BadRequestException)

  // Crear laboratorio + rechazar duplicado
  const lab = await createLaboratory({
    async query(sql) {
      if (sql.includes('FROM public.laboratorio WHERE lower')) return { rows: [], rowCount: 0 }
      if (sql.includes('INSERT INTO public.laboratorio')) return { rows: [{ id: 100020, nombre: 'Laboratorios Bagó', paisOrigen: 'Bolivia', telefono: null }], rowCount: 1 }
      assert.fail('Unexpected query: ' + sql)
    },
  }, { nombre: 'Laboratorios Bagó', paisOrigen: 'Bolivia' })
  assert.equal(lab.nombre, 'Laboratorios Bagó')

  await assert.rejects(() => createLaboratory({
    async query() { return { rows: [{ id: 100020 }], rowCount: 1 } },
  }, { nombre: 'laboratorios bagó' }), ConflictException)

  // Nuevo producto con laboratorio, acción terapéutica e imagen WebP
  const prodQueries = []
  const createdProd = await addProduct({
    async query(sql, params) {
      prodQueries.push({ sql, params })
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
      if (sql.includes('FROM public.alta_producto_comercio')) return { rows: [] }
      if (sql.includes('FROM public.categoria')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('FROM public.laboratorio')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('INSERT INTO public.producto(')) return { rows: [{ codigo: 100555 }], rowCount: 1 }
      return { rows: [], rowCount: 1 }
    },
  }, 'sup-1', {
    operacion: '00000000-0000-4000-8000-0000000000cc',
    solicitud: 'fp-prod',
    farmacia: 1,
    categoria: 1,
    nombre: 'Ibuprofeno 400 mg',
    presentacion: 'Caja',
    precioCentavos: 1850,
    laboratorioId: 100020,
    accionTerapeutica: 'Antiinflamatorio y analgésico',
    imagenUrl: webpSample,
  })
  assert.equal(createdProd.codigo, 100555)
  assert.ok(prodQueries.some(q => q.sql.includes('INSERT INTO public.medicamento')))
  assert.ok(prodQueries.some(q => q.sql.includes('INSERT INTO public.producto_imagen')))

  // Recepción de envío con fecha_vencimiento crea lote y enlaza stock.id_lote
  const shipQueries = []
  await resolveStockShipment({
    async query(sql, params) {
      shipQueries.push({ sql, params })
      if (sql.includes('FROM public.envio_stock WHERE id_envio=$1 FOR UPDATE')) {
        return {
          rows: [{
            id_envio: 95, id_farmacia: 1, codigo_producto: 100555, cantidad: 20, motivo: 'Lote inicial',
            estado: 'pendiente', fecha_vencimiento: '2028-06-30', codigo_lote: 'LOT-IBU-28',
          }],
          rowCount: 1,
        }
      }
      if (sql.includes('FROM public.producto WHERE codigo_producto=$1 FOR SHARE')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('FROM public.usuario')) return { rows: [{ id_usuario: 1 }], rowCount: 1 }
      if (sql.includes("set_config('vitafarma.id_usuario'")) return { rows: [{}], rowCount: 1 }
      if (sql.includes('SELECT cantidad FROM public.stock')) return { rows: [{ cantidad: 0 }], rowCount: 1 }
      if (sql.includes('INSERT INTO public.lote')) return { rows: [{ id_lote: 100800 }], rowCount: 1 }
      if (sql.includes('FROM public.envio_stock e') && sql.includes('WHERE e.id_envio=$1')) {
        return { rows: [{ id: 95, estado: 'recibido', fechaVencimiento: '2028-06-30', codigoLote: 'LOT-IBU-28' }], rowCount: 1 }
      }
      return { rows: [], rowCount: 1 }
    },
  }, 'jefe-1', 30004, 95, 'recibido', null)
  assert.ok(shipQueries.some(q => q.sql.includes('INSERT INTO public.lote')))
  assert.ok(shipQueries.some(q => q.sql.includes('UPDATE public.stock SET id_lote=$3')))

  // Cancelar envío pendiente vs rechazar cancelación de envío ya recibido
  const cancelled = await cancelStockShipment({
    async query(sql) {
      if (sql.includes('SELECT id_envio, estado')) return { rows: [{ id_envio: 96, estado: 'pendiente' }], rowCount: 1 }
      if (sql.includes('DELETE FROM public.envio_stock')) return { rows: [], rowCount: 1 }
      assert.fail('Unexpected query: ' + sql)
    },
  }, 96)
  assert.equal(cancelled.eliminado, true)

  await assert.rejects(() => cancelStockShipment({
    async query() { return { rows: [{ id_envio: 95, estado: 'recibido' }], rowCount: 1 } },
  }, 95), ConflictException)

  // Eliminar producto sin ventas vs proteger producto con ventas
  const delQueries = []
  const deletedProd = await deleteProductRecord({
    async query(sql) {
      delQueries.push(sql)
      if (sql.includes('FROM public.producto WHERE codigo_producto=$1 FOR UPDATE')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('FROM public.detalle_venta')) return { rows: [], rowCount: 0 }
      return { rows: [], rowCount: 1 }
    },
  }, 100555)
  assert.equal(deletedProd.eliminado, true)
  assert.ok(delQueries.some(s => s.includes('DELETE FROM public.producto WHERE')))

  await assert.rejects(() => deleteProductRecord({
    async query(sql) {
      if (sql.includes('FROM public.producto WHERE codigo_producto=$1 FOR UPDATE')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('FROM public.detalle_venta')) return { rows: [{}], rowCount: 1 }
      assert.fail('Unexpected query: ' + sql)
    },
  }, 101), ConflictException)

  // Búsqueda de clientes en caja por CI/NIT usa todos los parámetros y bloquea CI duplicado
  const custRes = await branchCustomers({
    async query(sql, params) {
      for (let i = 1; i <= params.length; i++) assert.match(sql, new RegExp(`\\$${i}\\b`))
      return { rows: [{ id: 1, nombre: 'Ana Pérez', ci: '7845123', nit: '1020304015' }], rowCount: 1 }
    },
  }, 1, '7845123')
  assert.equal(custRes[0].ci, '7845123')

  await assert.rejects(() => addCounterCustomer({
    async query(sql) {
      if (sql.includes('WHERE ci = $1')) return { rows: [{}], rowCount: 1 }
      assert.fail('Unexpected query: ' + sql)
    },
  }, 1, { nombres: 'Ana', apellidos: 'Pérez', ci: '7845123', nit: null, telefono: null }), ConflictException)

  // counterSale permite cobrar a cualquier cliente registrado en public.cliente (p. ej. registrado online con CI/NIT) y lo vincula a la sucursal
  const counterQueries = []
  const counterResult = await counterSale({
    async query(sql, params) {
      counterQueries.push({ sql, params })
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
      if (sql.includes('FROM public.venta_comercio WHERE operacion=$1')) return { rows: [] }
      if (sql.includes('SELECT 1 FROM public.cliente WHERE id_cliente=$1 FOR SHARE')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('INSERT INTO public.cliente_sucursal')) return { rows: [], rowCount: 1 }
      if (sql.includes('FROM public.stock s JOIN public.producto p')) {
        return { rows: [{ codigo: 101, cantidad: 5, lote: 10, nombre: 'Paracetamol', precio: '600', vendible: true }], rowCount: 1 }
      }
      if (sql.includes('FROM public.pedido p JOIN public.pedido_linea i')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM pg_trigger')) return { rows: [] }
      if (sql.includes('FROM public.empleado WHERE id_empleado=$1')) return { rows: [{}], rowCount: 1 }
      if (sql.includes('INSERT INTO public.venta(')) return { rows: [{ id_venta: 777 }], rowCount: 1 }
      if (sql.includes('UPDATE public.stock SET cantidad=cantidad-$3')) return { rows: [], rowCount: 1 }
      if (sql.includes('FROM public.venta_comercio v')) {
        return {
          rows: [{
            id: 777, farmacia: 1, clienteNombre: 'Ana Pérez', clienteCi: '7845123', clienteNit: '1020304015',
            fecha: '2026-12-02T10:00:00Z', canal: 'presencial', totalCentavos: '600', empleado: 'emp-1',
            items: [{ codigo: 101, nombre: 'Paracetamol', cantidad: 1, precioCentavos: 600 }],
          }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 1 }
    },
  }, {
    operacion: '00000000-0000-4000-8000-0000000000dd',
    solicitud: 'fp-counter',
    farmacia: 1,
    cliente: 1,
    empleado: 30005,
    sub: 'emp-1',
    items: [{ codigo: 101, cantidad: 1 }],
    expected: 600,
  })
  assert.equal(counterResult.id, 777)
  assert.equal(counterResult.clienteCi, '7845123')
  assert.ok(counterQueries.some(q => q.sql.includes('SELECT 1 FROM public.cliente WHERE id_cliente=$1 FOR SHARE')))
  assert.ok(counterQueries.some(q => q.sql.includes('INSERT INTO public.cliente_sucursal')))

  // deleteStaff nunca consulta la columna inexistente venta_comercio.cliente_sub y borra limpio sin histórico
  const staffDeleteQueries = []
  const fakeStaffAccess = {
    async requireBranch() { return { id: 1, nombre: 'Sucursal Centro', departamento: 'Cochabamba', rol: 'jefe', empleadoId: 30004 } },
  }
  const fakeStaffDb = {
    async transaction(fn) {
      return fn({
        async query(sql, params) {
          staffDeleteQueries.push({ sql, params })
          assert.ok(!sql.includes('venta_comercio WHERE empleado_sub = $2 OR cliente_sub'), 'venta_comercio no tiene columna cliente_sub')
          if (sql.includes('SELECT rol, id_empleado FROM public.personal_sucursal')) {
            return { rows: [{ rol: 'empleado', id_empleado: 30099 }], rowCount: 1 }
          }
          if (sql.includes('FROM public.supervisor_departamento')) return { rows: [], rowCount: 0 }
          if (sql.includes('FROM public.venta WHERE id_empleado = $1')) return { rows: [], rowCount: 0 }
          return { rows: [], rowCount: 1 }
        },
      })
    },
  }
  const staffService = new CommerceStaff(fakeStaffAccess, fakeStaffDb)
  const staffDeleted = await staffService.deleteStaff('jefe-1', 1, 'emp-del-1')
  assert.equal(staffDeleted.eliminado, true)
  assert.equal(staffDeleted.historicoConservado, false)
  assert.ok(staffDeleteQueries.some(q => q.sql.includes('DELETE FROM public.empleado WHERE id_empleado = $1')))
})
