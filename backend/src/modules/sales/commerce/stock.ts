import { ConflictException, NotFoundException } from '@nestjs/common'
import type { PoolClient } from 'pg'
import { offset, pageSize, type Item, type Line } from './validation.js'

const activeStates = "('confirmado', 'en_preparacion', 'listo')"
const branchDate = "(CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date"
const activeDiscount = `COALESCE((
  SELECT max(d.porcentaje) FROM public.descuento d WHERE d.codigo_producto=p.codigo_producto
    AND ${branchDate} BETWEEN d.fecha_inicio AND d.fecha_fin AND d.porcentaje BETWEEN 0 AND 100
),0)`
const price = `round(p.precio_venta * (100 - ${activeDiscount}))::bigint`
const sellable = `(s.id_lote IS NULL OR (l.codigo_producto=p.codigo_producto AND (l.fecha_vencimiento IS NULL OR l.fecha_vencimiento >= ${branchDate})))`

export async function lockOperation(db: PoolClient, key: string) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 928))', [key])
}

export async function setAuditActorIfAvailable(db: PoolClient, empleadoId?: number | null) {
  let actorId: number | null = null
  if (empleadoId) {
    const byEmp = await db.query<{ id_usuario: number }>(
      'SELECT id_usuario FROM public.usuario WHERE id_empleado=$1 LIMIT 1', [empleadoId],
    )
    actorId = byEmp.rows[0]?.id_usuario ?? null
  }
  if (actorId === null && process.env.VITAFARMA_T3_USER_ID && /^\d+$/u.test(process.env.VITAFARMA_T3_USER_ID)) {
    actorId = Number(process.env.VITAFARMA_T3_USER_ID)
  }
  if (actorId === null) {
    const fallback = await db.query<{ id_usuario: number }>('SELECT id_usuario FROM public.usuario ORDER BY id_usuario LIMIT 1')
    actorId = fallback.rows[0]?.id_usuario ?? null
  }
  if (actorId !== null) {
    await db.query("SELECT set_config('vitafarma.id_usuario', $1::text, true)", [actorId])
  }
}

export async function branches(db: PoolClient) {
  const { rows } = await db.query(`SELECT f.id_farmacia AS id, f.nombre, c.nombre AS ciudad, f.direccion
    FROM public.farmacia f LEFT JOIN public.ciudad c USING (id_ciudad)
    ORDER BY f.nombre NULLS LAST, f.id_farmacia`)
  return rows
}

export async function catalog(db: PoolClient, farmacia: number, query: string, first?: string) {
  if (!(await db.query('SELECT FROM public.farmacia WHERE id_farmacia=$1', [farmacia])).rowCount) throw new NotFoundException()
  const { rows } = await db.query(`
    SELECT p.codigo_producto AS codigo, COALESCE(p.nombre, 'Producto ' || p.codigo_producto) AS nombre,
      p.presentacion, ${price} AS "precioCentavos",
      round(p.precio_venta * 100)::bigint AS "precioOriginalCentavos",
      (${activeDiscount})::float8 AS "descuentoPorcentaje",
      pi.imagen_url AS "imagenUrl",
      to_char(l.fecha_vencimiento, 'YYYY-MM-DD') AS "fechaVencimiento",
      CASE WHEN ${sellable}
        THEN greatest(0, COALESCE(s.cantidad, 0) - COALESCE(r.cantidad, 0)) ELSE 0 END AS disponible
    FROM public.producto p
    LEFT JOIN public.stock s ON s.codigo_producto=p.codigo_producto AND s.id_farmacia=$1
    LEFT JOIN public.lote l ON l.id_lote=s.id_lote
    LEFT JOIN public.producto_imagen pi ON pi.codigo_producto=p.codigo_producto
    LEFT JOIN LATERAL (
      SELECT sum(i.cantidad)::integer AS cantidad
      FROM public.pedido_linea i JOIN public.pedido b ON b.id_pedido=i.id_pedido
      WHERE b.id_farmacia=$1 AND i.codigo_producto=p.codigo_producto AND b.estado IN ${activeStates} AND b.vence > clock_timestamp()
    ) r ON true
    WHERE p.precio_venta > 0 AND
      ($2::text='' OR position(lower($2::text) in lower(concat(p.nombre, ' ', p.codigo_producto, ' ', p.presentacion))) > 0)
    ORDER BY p.codigo_producto LIMIT $3 OFFSET $4`, [farmacia, query, pageSize, offset(first)])
  return rows.map(row => ({
    ...row,
    precioCentavos: Number(row.precioCentavos),
    precioOriginalCentavos: Number(row.precioOriginalCentavos),
    descuentoPorcentaje: Number(row.descuentoPorcentaje ?? 0),
  }))
}

export async function deliveryZones(db: PoolClient, farmacia: number) {
  return (await db.query(`SELECT id_zona AS id, nombre, envio_centavos AS "envioCentavos", plazo
    FROM public.zona_envio WHERE id_farmacia=$1 ORDER BY id_zona`, [farmacia])).rows
}

export async function deliveryFee(db: PoolClient, farmacia: number, zone: number) {
  const { rows } = await db.query<{ envio_centavos: number }>(
    'SELECT envio_centavos FROM public.zona_envio WHERE id_farmacia=$1 AND id_zona=$2', [farmacia, zone],
  )
  if (!rows.length) throw new ConflictException()
  return rows[0].envio_centavos
}

// All reservations, sales and adjustments lock the same physical rows before checking availability.
async function reserved(db: PoolClient, farmacia: number, codigo: number, exclude?: number) {
  const { rows } = await db.query<{ cantidad: number }>(`
    SELECT COALESCE(sum(i.cantidad), 0)::integer AS cantidad
    FROM public.pedido p JOIN public.pedido_linea i ON i.id_pedido=p.id_pedido
    WHERE p.id_farmacia=$1 AND i.codigo_producto=$2 AND p.estado IN ${activeStates} AND p.vence > clock_timestamp()
      AND ($3::integer IS NULL OR p.id_pedido <> $3::integer)`, [farmacia, codigo, exclude ?? null])
  return rows[0].cantidad
}

export async function lockInventory(db: PoolClient, farmacia: number, items: Item[], exclude?: number): Promise<Line[]> {
  const codes = items.map(item => item.codigo)
  const { rows } = await db.query<{
    codigo: number; cantidad: number | null; lote: number | null; nombre: string; precio: string; vendible: boolean
  }>(`SELECT s.codigo_producto AS codigo, s.cantidad, s.id_lote AS lote,
    COALESCE(p.nombre, 'Producto ' || p.codigo_producto) AS nombre,
    ${price} AS precio, ${sellable} AS vendible
    FROM public.stock s JOIN public.producto p USING (codigo_producto)
    LEFT JOIN public.lote l ON l.id_lote=s.id_lote
    WHERE s.id_farmacia=$1 AND s.codigo_producto = ANY($2::integer[]) AND p.precio_venta > 0
    ORDER BY s.codigo_producto
    FOR UPDATE OF s FOR SHARE OF p`, [farmacia, codes])
  if (rows.length !== items.length) throw new ConflictException()
  // Read active reservations in a separate statement after all stock locks are acquired so READ COMMITTED sees newly committed holds.
  const reservedRows = (await db.query<{ codigo: number; cantidad: number }>(`
    SELECT i.codigo_producto AS codigo, COALESCE(sum(i.cantidad), 0)::integer AS cantidad
    FROM public.pedido p JOIN public.pedido_linea i ON i.id_pedido=p.id_pedido
    WHERE p.id_farmacia=$1 AND i.codigo_producto = ANY($2::integer[]) AND p.estado IN ${activeStates} AND p.vence > clock_timestamp()
      AND ($3::integer IS NULL OR p.id_pedido <> $3::integer)
    GROUP BY i.codigo_producto`, [farmacia, codes, exclude ?? null])).rows
  const reservedByCode = new Map(reservedRows.map(row => [row.codigo, row.cantidad]))
  const stockByCode = new Map(rows.map(row => [row.codigo, row]))
  return items.map(item => {
    const row = stockByCode.get(item.codigo)
    if (!row?.vendible || row.cantidad === null ||
        row.cantidad - (reservedByCode.get(item.codigo) ?? 0) < item.cantidad) throw new ConflictException()
    return { ...item, nombre: row.nombre, precioCentavos: Number(row.precio), lote: row.lote }
  })
}

export async function stockMovements(db: PoolClient, farmacia: number, first?: string) {
  return (await db.query(`SELECT m.id_movimiento AS id, m.id_farmacia AS farmacia, m.codigo_producto AS codigo,
    COALESCE(p.nombre, 'Producto ' || m.codigo_producto) AS "productoNombre",
    m.cantidad, m.motivo, m.fecha, m.actor
    FROM public.movimiento_stock m
    LEFT JOIN public.producto p ON p.codigo_producto=m.codigo_producto
    WHERE m.id_farmacia=$1 ORDER BY m.fecha DESC, m.id_movimiento DESC LIMIT $2 OFFSET $3`, [farmacia, pageSize, offset(first)])).rows
}

const shipmentProjection = `e.id_envio AS id, e.id_farmacia AS farmacia, e.codigo_producto AS codigo,
  COALESCE(p.nombre, 'Producto ' || e.codigo_producto) AS "productoNombre", p.presentacion,
  e.cantidad, e.motivo, e.estado, e.fecha_envio AS "fechaEnvio",
  to_char(e.fecha_vencimiento, 'YYYY-MM-DD') AS "fechaVencimiento",
  e.codigo_lote AS "codigoLote",
  e.enviado_por AS "enviadoPor", sender.nombre AS "enviadoPorNombre",
  e.resuelto_por AS "resueltoPor", resolver.nombre AS "resueltoPorNombre",
  e.fecha_resolucion AS "fechaResolucion", e.observacion`

const shipmentJoins = `FROM public.envio_stock e
  LEFT JOIN public.producto p ON p.codigo_producto=e.codigo_producto
  LEFT JOIN public.identidad_comercio sender ON sender.subject=e.enviado_por
  LEFT JOIN public.identidad_comercio resolver ON resolver.subject=e.resuelto_por`

export async function stockShipments(db: PoolClient, farmacia: number, estado: string | null, first?: string) {
  return (await db.query(`SELECT ${shipmentProjection} ${shipmentJoins}
    WHERE e.id_farmacia=$1 AND ($2::text IS NULL OR e.estado=$2)
    ORDER BY (e.estado = 'pendiente') DESC, e.fecha_envio DESC, e.id_envio DESC
    LIMIT $3 OFFSET $4`, [farmacia, estado, pageSize, offset(first)])).rows
}

export async function stockShipmentById(db: PoolClient, id: number) {
  const { rows } = await db.query(`SELECT ${shipmentProjection} ${shipmentJoins} WHERE e.id_envio=$1`, [id])
  if (!rows.length) throw new NotFoundException()
  return rows[0]
}

async function assignBatchToStock(
  db: PoolClient,
  farmacia: number,
  codigo: number,
  fechaVencimiento: string | null,
  codigoLote: string | null,
) {
  if (!fechaVencimiento) return
  const lotCode = (codigoLote?.trim() || `LOT-${codigo}-${fechaVencimiento.replace(/-/g, '')}`).slice(0, 50)
  const { rows } = await db.query<{ id_lote: number }>(
    `INSERT INTO public.lote(id_lote, codigo_producto, codigo_alfanumerico, fecha_fabricacion, fecha_vencimiento)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2, ${branchDate}, $3::date)
     RETURNING id_lote`,
    [codigo, lotCode, fechaVencimiento],
  )
  await db.query(
    'UPDATE public.stock SET id_lote=$3 WHERE id_farmacia=$1 AND codigo_producto=$2',
    [farmacia, codigo, rows[0].id_lote],
  )
  await db.query(
    'UPDATE public.medicamento SET fecha_vencimiento=$2::date WHERE codigo_producto=$1',
    [codigo, fechaVencimiento],
  )
}

interface ShipmentInput {
  operacion: string
  farmacia: number
  codigo: number
  cantidad: number
  motivo: string
  solicitud: string
  fechaVencimiento?: string | null
  codigoLote?: string | null
}

export async function createStockShipment(db: PoolClient, sub: string, data: ShipmentInput) {
  const { operacion, farmacia, codigo, cantidad, motivo, solicitud, fechaVencimiento = null, codigoLote = null } = data
  await lockOperation(db, operacion)
  const previous = (await db.query<{ id_envio: number; enviado_por: string; solicitud: string }>(
    'SELECT id_envio, enviado_por, solicitud FROM public.envio_stock WHERE operacion=$1', [operacion],
  )).rows[0]
  if (previous) {
    if (previous.enviado_por !== sub || previous.solicitud !== solicitud) throw new ConflictException()
    return stockShipmentById(db, previous.id_envio)
  }
  if (!(await db.query('SELECT FROM public.producto WHERE codigo_producto=$1 FOR SHARE', [codigo])).rowCount) {
    throw new NotFoundException()
  }
  const { rows } = await db.query<{ id_envio: number }>(`INSERT INTO public.envio_stock
    (operacion, solicitud, id_farmacia, codigo_producto, cantidad, motivo, estado, enviado_por, fecha_vencimiento, codigo_lote)
    VALUES ($1,$2,$3,$4,$5,$6,'pendiente',$7,$8::date,$9) RETURNING id_envio`,
  [operacion, solicitud, farmacia, codigo, cantidad, motivo, sub, fechaVencimiento, codigoLote])
  return stockShipmentById(db, rows[0].id_envio)
}

export async function cancelStockShipment(db: PoolClient, shipmentId: number) {
  const { rows } = await db.query<{ id_envio: number; estado: string }>(
    'SELECT id_envio, estado FROM public.envio_stock WHERE id_envio=$1 FOR UPDATE',
    [shipmentId],
  )
  const shipment = rows[0]
  if (!shipment) throw new NotFoundException()
  if (shipment.estado !== 'pendiente') throw new ConflictException()
  await db.query('DELETE FROM public.envio_stock WHERE id_envio=$1', [shipmentId])
  return { id: shipmentId, eliminado: true }
}

export async function resolveStockShipment(
  db: PoolClient,
  sub: string,
  empleadoId: number | null,
  shipmentId: number,
  estado: 'recibido' | 'rechazado',
  observacion: string | null,
) {
  const { rows } = await db.query<{
    id_envio: number
    id_farmacia: number
    codigo_producto: number
    cantidad: number
    motivo: string
    estado: string
    fecha_vencimiento: string | null
    codigo_lote: string | null
  }>(`SELECT id_envio, id_farmacia, codigo_producto, cantidad, motivo, estado,
      to_char(fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento, codigo_lote
    FROM public.envio_stock WHERE id_envio=$1 FOR UPDATE`, [shipmentId])
  const shipment = rows[0]
  if (!shipment) throw new NotFoundException()
  if (shipment.estado !== 'pendiente') throw new ConflictException()
  if (estado === 'recibido') {
    if (!(await db.query('SELECT FROM public.producto WHERE codigo_producto=$1 FOR SHARE', [shipment.codigo_producto])).rowCount) {
      throw new NotFoundException()
    }
    await setAuditActorIfAvailable(db, empleadoId)
    await db.query(`INSERT INTO public.stock(id_farmacia,codigo_producto,cantidad) VALUES ($1,$2,0)
      ON CONFLICT (id_farmacia,codigo_producto) DO NOTHING`, [shipment.id_farmacia, shipment.codigo_producto])
    const current = (await db.query<{ cantidad: number | null }>(
      'SELECT cantidad FROM public.stock WHERE id_farmacia=$1 AND codigo_producto=$2 FOR UPDATE',
      [shipment.id_farmacia, shipment.codigo_producto],
    )).rows[0]
    const balance = (current?.cantidad ?? 0) + shipment.cantidad
    if (balance > 2_147_483_647) throw new ConflictException()
    await db.query('UPDATE public.stock SET cantidad=$3 WHERE id_farmacia=$1 AND codigo_producto=$2',
      [shipment.id_farmacia, shipment.codigo_producto, balance])
    if (shipment.fecha_vencimiento) {
      await assignBatchToStock(db, shipment.id_farmacia, shipment.codigo_producto, shipment.fecha_vencimiento, shipment.codigo_lote)
    }
    const movementNote = `Recepción envío #${shipment.id_envio}: ${shipment.motivo}`.slice(0, 200)
    await db.query(`INSERT INTO public.movimiento_stock(id_farmacia,codigo_producto,cantidad,motivo,actor)
      VALUES ($1,$2,$3,$4,$5)`, [shipment.id_farmacia, shipment.codigo_producto, shipment.cantidad, movementNote, sub])
  }
  await db.query(`UPDATE public.envio_stock
    SET estado=$2, resuelto_por=$3, fecha_resolucion=clock_timestamp(), observacion=$4
    WHERE id_envio=$1`, [shipmentId, estado, sub, observacion])
  return stockShipmentById(db, shipmentId)
}

interface Adjustment {
  operacion: string
  farmacia: number
  codigo: number
  cantidad: number
  motivo: string
  solicitud: string
  fechaVencimiento?: string | null
  codigoLote?: string | null
}

export async function adjustStock(db: PoolClient, sub: string, data: Adjustment) {
  const { operacion, farmacia, codigo, cantidad, motivo, solicitud, fechaVencimiento = null, codigoLote = null } = data
  await lockOperation(db, operacion)
  const previous = (await db.query(`SELECT id_movimiento AS id, id_farmacia AS farmacia, codigo_producto AS codigo,
    cantidad, motivo, fecha, actor, solicitud
    FROM public.movimiento_stock WHERE operacion=$1`, [operacion])).rows[0]
  if (previous) {
    const { solicitud: original, ...movement } = previous
    if (movement.actor !== sub || original !== solicitud) throw new ConflictException()
    return movement
  }
  if (!(await db.query('SELECT FROM public.producto WHERE codigo_producto=$1 FOR SHARE', [codigo])).rowCount) {
    throw new NotFoundException()
  }
  await setAuditActorIfAvailable(db, null)
  // Insert a zero row for an unstocked product so concurrent first adjustments share a lock.
  await db.query(`INSERT INTO public.stock(id_farmacia,codigo_producto,cantidad) VALUES ($1,$2,0)
    ON CONFLICT (id_farmacia,codigo_producto) DO NOTHING`, [farmacia, codigo])
  const { rows } = await db.query(`SELECT cantidad FROM public.stock WHERE id_farmacia=$1 AND codigo_producto=$2
    FOR UPDATE`, [farmacia, codigo])
  const balance = (rows[0].cantidad ?? 0) + cantidad
  if (balance > 2_147_483_647 || balance < await reserved(db, farmacia, codigo)) throw new ConflictException()
  await db.query('UPDATE public.stock SET cantidad=$3 WHERE id_farmacia=$1 AND codigo_producto=$2',
    [farmacia, codigo, balance])
  if (cantidad > 0 && fechaVencimiento) {
    await assignBatchToStock(db, farmacia, codigo, fechaVencimiento, codigoLote)
  }
  return (await db.query(`INSERT INTO public.movimiento_stock(id_farmacia,codigo_producto,cantidad,motivo,actor,operacion,solicitud)
    VALUES ($1,$2,$3,$4,$5,$6,$7)
    RETURNING id_movimiento AS id, id_farmacia AS farmacia, codigo_producto AS codigo, cantidad, motivo, fecha, actor`,
  [farmacia, codigo, cantidad, motivo, sub, operacion, solicitud])).rows[0]
}
