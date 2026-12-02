import { ConflictException, NotFoundException } from '@nestjs/common'
import type { PoolClient } from 'pg'
import { lockInventory, lockOperation, setAuditActorIfAvailable } from './stock.js'
import { amount, offset, pageSize, type Item, type Line } from './validation.js'

export type Channel = 'online' | 'presencial'

const knownAcademicTriggers = new Set([
  't3_validar_stock_venta',
  't3_descontar_stock_venta',
  't3_registrar_venta',
  't3_registrar_cambio_stock',
])

interface SaleData {
  farmacia: number
  cliente: number | null
  empleado: number
  sub: string
  lines: Line[]
  total: number
  pedido?: number
  operacion?: string
  solicitud?: string
}

const saleProjection = `v.id_venta AS id, v.id_farmacia AS farmacia,
  f.nombre AS "farmaciaNombre", f.direccion AS "farmaciaDireccion", ci.nombre AS "farmaciaCiudad",
  NULLIF(trim(concat_ws(' ', cl.nombres, cl.apellidos)), '') AS "clienteNombre",
  cl.ci AS "clienteCi", cl.nit AS "clienteNit",
  v.fecha, v.canal,
  v.total_centavos::text AS "totalCentavos", v.empleado_sub AS empleado, v.id_pedido AS pedido,
  (v.revertida IS NOT NULL) AS revertida,
  (SELECT jsonb_agg(jsonb_build_object('codigo', i.codigo_producto, 'nombre', i.nombre,
      'cantidad', i.cantidad, 'precioCentavos', i.precio_centavos) ORDER BY i.codigo_producto)
    FROM public.venta_comercio_linea i WHERE i.id_venta=v.id_venta) AS items`

const saleJoins = `FROM public.venta_comercio v
  LEFT JOIN public.farmacia f ON f.id_farmacia=v.id_farmacia
  LEFT JOIN public.ciudad ci ON ci.id_ciudad=f.id_ciudad
  LEFT JOIN public.venta vt ON vt.id_venta=v.id_venta
  LEFT JOIN public.cliente cl ON cl.id_cliente=vt.id_cliente`

function saleResponse(row: Record<string, unknown>) {
  const { pedido, ...sale } = row
  return { ...sale, totalCentavos: Number(sale.totalCentavos), ...(pedido ? { pedido } : {}) }
}

function formatSale(row: Record<string, unknown>, customerView: boolean) {
  const result = saleResponse(row)
  return customerView ? Object.fromEntries(Object.entries(result).filter(([key]) => key !== 'empleado')) : result
}

export async function sale(db: PoolClient, id: number, customerView = false) {
  const { rows } = await db.query(`SELECT ${saleProjection} ${saleJoins} WHERE v.id_venta=$1`, [id])
  if (!rows.length) throw new NotFoundException()
  return formatSale(rows[0], customerView)
}

export async function salesByIds(db: PoolClient, ids: number[], customerView = false) {
  const unique = [...new Set(ids)]
  const result = new Map<number, Record<string, unknown>>()
  if (!unique.length) return result
  const { rows } = await db.query(`SELECT ${saleProjection} ${saleJoins} WHERE v.id_venta = ANY($1::integer[])`, [unique])
  for (const row of rows) result.set(Number(row.id), formatSale(row, customerView))
  return result
}

export async function registerSale(db: PoolClient, data: SaleData) {
  const { farmacia, cliente, empleado, sub, lines, total, pedido, operacion, solicitud } = data
  // Detect installed triggers on sale/stock tables: cooperate cleanly with academic Trabajo 3 triggers,
  // avoiding double stock deduction while rejecting unrecognized third-party triggers.
  const activeTriggers = (await db.query<{ tgname: string }>(`
    SELECT tgname FROM pg_trigger
    WHERE NOT tgisinternal AND tgenabled IN ('O','A')
      AND tgrelid IN ('public.venta'::regclass, 'public.detalle_venta'::regclass, 'public.stock'::regclass)`)).rows
  if (activeTriggers.some(row => !knownAcademicTriggers.has(row.tgname))) throw new ConflictException()
  const autoStockByTrigger = activeTriggers.some(row => row.tgname === 't3_descontar_stock_venta')
  const auditByTrigger = activeTriggers.some(row => row.tgname === 't3_registrar_venta' || row.tgname === 't3_registrar_cambio_stock')

  const branch = await db.query('SELECT FROM public.empleado WHERE id_empleado=$1 AND id_farmacia=$2 FOR SHARE', [empleado, farmacia])
  if (!branch.rowCount) throw new NotFoundException()
  if (auditByTrigger) await setAuditActorIfAvailable(db, empleado)

  const { rows } = await db.query<{ id_venta: number }>(`
    INSERT INTO public.venta(id_venta,id_cliente,id_empleado,fecha_hora,total_cobrado)
    VALUES (nextval('public.comercio_identificador_seq'),$1,$2,(CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date,$3::numeric/100)
    RETURNING id_venta`, [cliente, empleado, total])
  const id = rows[0].id_venta
  await db.query(`INSERT INTO public.venta_comercio (id_venta,id_farmacia,empleado_sub,canal,total_centavos,id_pedido,operacion,solicitud)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, farmacia, sub, pedido ? 'online' : 'presencial', total,
    pedido ?? null, operacion ?? null, solicitud ?? null])
  for (const line of lines) {
    const { codigo, nombre, cantidad, precioCentavos } = line
    await db.query(`INSERT INTO public.detalle_venta(id_detalle,codigo_producto,id_venta,cantidad,precio_historico)
      VALUES(nextval('public.comercio_identificador_seq'),$1,$2,$3,$4::numeric/100)`, [codigo, id, cantidad, precioCentavos])
    await db.query(`INSERT INTO public.venta_comercio_linea(id_venta,codigo_producto,nombre,cantidad,precio_centavos,id_lote) VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, codigo, nombre, cantidad, precioCentavos, line.lote ?? null])
    if (!autoStockByTrigger) {
      const updated = await db.query(`UPDATE public.stock SET cantidad=cantidad-$3
        WHERE id_farmacia=$1 AND codigo_producto=$2 AND cantidad >= $3`, [farmacia, codigo, cantidad])
      if (updated.rowCount !== 1) throw new ConflictException()
    }
    await db.query(`INSERT INTO public.movimiento_stock(id_farmacia,codigo_producto,cantidad,motivo,actor,id_venta)
      VALUES ($1,$2,$3,$4,$5,$6)`, [farmacia, codigo, -cantidad,
      pedido ? 'Venta online' : 'Venta presencial', sub, id])
  }
  return id
}

export async function returnSale(db: PoolClient, id: number, branch: number, sub: string) {
  const eligible = await db.query(`UPDATE public.venta_comercio SET revertida=clock_timestamp()
    WHERE id_venta=$1 AND id_farmacia=$2 AND canal='online' AND revertida IS NULL`, [id, branch])
  if (eligible.rowCount !== 1) throw new ConflictException()
  await setAuditActorIfAvailable(db, null)
  const { rows } = await db.query<{ codigo: number; cantidad: number; lote: number | null }>(
    'SELECT codigo_producto AS codigo, cantidad, id_lote AS lote FROM public.venta_comercio_linea WHERE id_venta=$1 ORDER BY codigo_producto', [id],
  )
  for (const { codigo, cantidad, lote } of rows) {
    // The manager confirms physical receipt. Reintegrate only into the same, valid lot.
    const updated = await db.query(`UPDATE public.stock s SET cantidad=COALESCE(s.cantidad,0)+$3
      WHERE s.id_farmacia=$1 AND s.codigo_producto=$2 AND s.id_lote IS NOT DISTINCT FROM $4::integer
        AND COALESCE(s.cantidad,0) <= 2147483647-$3
        AND (s.id_lote IS NULL OR EXISTS (SELECT FROM public.lote l WHERE l.id_lote=s.id_lote
          AND l.codigo_producto=s.codigo_producto AND (l.fecha_vencimiento IS NULL OR
            l.fecha_vencimiento >= (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date)))`, [branch, codigo, cantidad, lote])
    if (updated.rowCount !== 1) throw new ConflictException()
    await db.query(`INSERT INTO public.movimiento_stock(id_farmacia,codigo_producto,cantidad,motivo,actor,id_venta)
      VALUES ($1,$2,$3,'Devolución confirmada de pedido',$4,$5)`, [branch, codigo, cantidad, sub, id])
  }
}

interface Checkout {
  operacion: string
  solicitud: string
  farmacia: number
  cliente: number | null
  empleado: number
  sub: string
  items: Item[]
  expected: number | null
}

export async function counterSale(db: PoolClient, data: Checkout) {
  const { operacion, solicitud, farmacia, cliente, empleado, sub, items, expected } = data
  await lockOperation(db, operacion)
  const { rows } = await db.query('SELECT id_venta AS id, empleado_sub, solicitud FROM public.venta_comercio WHERE operacion=$1', [operacion])
  if (rows[0]) {
    if (rows[0].empleado_sub !== sub || rows[0].solicitud !== solicitud) throw new ConflictException()
    return sale(db, rows[0].id)
  }
  if (cliente !== null) {
    if (!(await db.query('SELECT 1 FROM public.cliente WHERE id_cliente=$1 FOR SHARE', [cliente])).rowCount) {
      throw new NotFoundException()
    }
    await db.query(
      'INSERT INTO public.cliente_sucursal(id_farmacia, id_cliente) VALUES ($1, $2) ON CONFLICT (id_farmacia, id_cliente) DO NOTHING',
      [farmacia, cliente],
    )
  }
  const lines = await lockInventory(db, farmacia, items)
  const total = amount(lines)
  if (expected !== null && total !== expected) throw new ConflictException()
  return sale(db, await registerSale(db, { farmacia, cliente, empleado, sub, lines, total, operacion, solicitud }))
}

interface HistoryFilters {
  branches: number[]
  from: string | null
  to: string | null
  channel: Channel | null
  status: 'vigente' | 'revertida' | null
  first?: string
}

export async function history(db: PoolClient, filters: HistoryFilters) {
  const { branches, from, to, channel, status, first } = filters
  const params = [branches, from, to, channel]
  const slice = `v.id_farmacia=ANY($1::integer[]) AND ($2::date IS NULL OR v.fecha >= ($2::date::timestamp AT TIME ZONE 'America/La_Paz'))
    AND ($3::date IS NULL OR v.fecha < (($3::date + 1)::timestamp AT TIME ZONE 'America/La_Paz'))
    AND ($4::text IS NULL OR v.canal=$4)`
  const sales = (await db.query(`SELECT ${saleProjection}, e.nombre_completo AS "empleadoNombre"
    ${saleJoins}
    LEFT JOIN public.empleado e ON e.id_empleado=vt.id_empleado
    WHERE ${slice} AND ($5::boolean IS NULL OR (v.revertida IS NOT NULL) = $5)
    ORDER BY v.fecha DESC, v.id_venta DESC LIMIT $6 OFFSET $7`, [
    ...params, status === null ? null : status === 'revertida', pageSize, offset(first),
  ])).rows
  const ranking = (await db.query(`SELECT f.id_farmacia AS farmacia, f.nombre,
    COALESCE(sum(v.total_centavos),0)::text AS "totalCentavos", COUNT(v.id_venta)::int AS ventas,
    COALESCE(sum(u.cantidad),0)::text AS unidades
    FROM public.farmacia f LEFT JOIN public.venta_comercio v ON v.id_farmacia=f.id_farmacia AND v.revertida IS NULL AND ${slice}
    LEFT JOIN LATERAL (SELECT sum(cantidad) AS cantidad FROM public.venta_comercio_linea WHERE id_venta=v.id_venta) u ON true
    WHERE f.id_farmacia=ANY($1::integer[]) GROUP BY f.id_farmacia,f.nombre
    ORDER BY COALESCE(sum(v.total_centavos),0) DESC,f.id_farmacia`, params)).rows
  return {
    ventas: sales.map(saleResponse),
    ranking: ranking.map(row => ({ ...row, totalCentavos: Number(row.totalCentavos), unidades: Number(row.unidades) })),
  }
}
