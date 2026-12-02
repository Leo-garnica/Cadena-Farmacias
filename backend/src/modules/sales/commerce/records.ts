import { ConflictException, NotFoundException } from '@nestjs/common'
import type { PoolClient } from 'pg'
import { lockOperation } from './stock.js'
import { offset, pageSize } from './validation.js'

export async function branchCustomers(db: PoolClient, _branch: number, query: string, first?: string) {
  return (await db.query(`SELECT c.id_cliente AS id,
      trim(concat_ws(' ', c.nombres, c.apellidos)) AS nombre,
      c.ci, c.nit, c.telefono, c.correo
    FROM public.cliente c
    WHERE ($1::text = ''
      OR c.ci = $1::text
      OR c.nit = $1::text
      OR position(lower($1::text) in lower(concat_ws(' ', c.nombres, c.apellidos, c.ci, c.nit, c.telefono, c.correo, c.id_cliente))) > 0)
    ORDER BY (c.ci = $1::text OR c.nit = $1::text) DESC, nombre, c.id_cliente
    LIMIT $2 OFFSET $3`, [query, pageSize, offset(first)])).rows
}

export interface CounterCustomerInput {
  nombres: string
  apellidos: string
  ci: string | null
  nit: string | null
  telefono: string | null
}

export async function addCounterCustomer(db: PoolClient, branch: number, input: CounterCustomerInput) {
  if (input.ci) {
    const dup = await db.query('SELECT 1 FROM public.cliente WHERE ci = $1 LIMIT 1', [input.ci])
    if (dup.rowCount) throw new ConflictException('Ya existe un cliente registrado con ese CI.')
  }
  const { rows } = await db.query<{ id: number; nombre: string; ci: string | null; nit: string | null; telefono: string | null }>(`
    INSERT INTO public.cliente(id_cliente, nombres, apellidos, ci, nit, telefono)
    VALUES(nextval('public.comercio_identificador_seq'), $1, $2, $3, $4, $5)
    RETURNING id_cliente AS id, trim(concat_ws(' ', nombres, apellidos)) AS nombre, ci, nit, telefono`,
  [input.nombres, input.apellidos, input.ci, input.nit, input.telefono])
  await db.query('INSERT INTO public.cliente_sucursal(id_farmacia,id_cliente) VALUES($1,$2) ON CONFLICT DO NOTHING', [branch, rows[0].id])
  return rows[0]
}

export async function categories(db: PoolClient) {
  return (await db.query('SELECT id_categoria AS id,nombre FROM public.categoria ORDER BY nombre,id_categoria')).rows
}

interface ProductInput {
  operacion: string
  solicitud: string
  farmacia: number
  categoria: number
  nombre: string
  presentacion: string
  precioCentavos: number
  laboratorioId?: number | null
  accionTerapeutica?: string | null
  imagenUrl?: string | null
}

export async function addProduct(db: PoolClient, sub: string, input: ProductInput) {
  const {
    operacion, solicitud, farmacia, categoria, nombre, presentacion, precioCentavos,
    laboratorioId = null, accionTerapeutica = null, imagenUrl = null,
  } = input
  await lockOperation(db, operacion)
  const previous = (await db.query<{ actor: string; solicitud: string; codigo: number }>(
    'SELECT actor,solicitud,codigo_producto AS codigo FROM public.alta_producto_comercio WHERE operacion=$1', [operacion],
  )).rows[0]
  if (previous) {
    if (previous.actor !== sub || previous.solicitud !== solicitud) throw new ConflictException()
    return { codigo: previous.codigo, nombre, presentacion, precioCentavos, disponible: 0, imagenUrl }
  }
  if (!(await db.query('SELECT FROM public.categoria WHERE id_categoria=$1 FOR SHARE', [categoria])).rowCount) {
    throw new NotFoundException()
  }
  if (laboratorioId !== null && !(await db.query('SELECT FROM public.laboratorio WHERE id_laboratorio=$1 FOR SHARE', [laboratorioId])).rowCount) {
    throw new NotFoundException()
  }
  const { rows } = await db.query<{ codigo: number }>(`
    INSERT INTO public.producto(codigo_producto,id_categoria,nombre,presentacion,precio_venta)
    VALUES(nextval('public.comercio_identificador_seq'),$1,$2,$3,$4::numeric/100) RETURNING codigo_producto AS codigo`,
  [categoria, nombre, presentacion, precioCentavos])
  const { codigo } = rows[0]
  if (laboratorioId !== null || accionTerapeutica !== null) {
    await db.query(
      `INSERT INTO public.medicamento(codigo_producto, id_laboratorio, accion_terapeutica)
       VALUES ($1, $2, $3)`,
      [codigo, laboratorioId, accionTerapeutica],
    )
  }
  if (imagenUrl) {
    await db.query(
      `INSERT INTO public.producto_imagen(codigo_producto, imagen_url)
       VALUES ($1, $2)
       ON CONFLICT (codigo_producto) DO UPDATE SET imagen_url=EXCLUDED.imagen_url, actualizado_en=clock_timestamp()`,
      [codigo, imagenUrl],
    )
  }
  await db.query('INSERT INTO public.stock(id_farmacia,codigo_producto,cantidad) VALUES($1,$2,0)', [farmacia, codigo])
  await db.query('INSERT INTO public.alta_producto_comercio(operacion,actor,solicitud,codigo_producto,id_farmacia) VALUES($1,$2,$3,$4,$5)',
    [operacion, sub, solicitud, codigo, farmacia])
  return { codigo, nombre, presentacion, precioCentavos, disponible: 0, imagenUrl }
}
