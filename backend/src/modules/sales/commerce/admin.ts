import { randomBytes } from 'node:crypto'
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common'
import type { PoolClient } from 'pg'
import { setAuditActorIfAvailable } from './stock.js'
import { civilDate, id, optionalCi, optionalNit, optionalProductImage, optionalText, text } from './validation.js'

const branchDate = "(CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date"

function moneyCents(value: unknown, allowZero = true) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (allowZero ? 0 : 1) || value > 999_999_999) {
    throw new BadRequestException()
  }
  return value
}

function optionalMoneyCents(value: unknown) {
  if (value === undefined || value === null || value === '') return null
  return moneyCents(value, true)
}

function percentage(value: unknown) {
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0 || num > 100) {
    throw new BadRequestException()
  }
  return Math.round(num * 100) / 100
}

function userStatus(value: unknown): 'ACTIVO' | 'INACTIVO' {
  if (value !== 'ACTIVO' && value !== 'INACTIVO') throw new BadRequestException()
  return value
}

function optionalEmail(value: unknown) {
  const email = optionalText(value, 150)
  if (email !== null && !/^[^\s@]+@[^\s@]+$/u.test(email)) throw new BadRequestException()
  return email
}

export async function adminReferences(db: PoolClient, branchId: number, supervisorSub: string | null) {
  const categorias = await db.query('SELECT id_categoria AS id, nombre FROM public.categoria ORDER BY nombre, id_categoria')
  const laboratorios = await db.query('SELECT id_laboratorio AS id, nombre, pais_origen AS "paisOrigen", telefono FROM public.laboratorio ORDER BY nombre, id_laboratorio')
  const cargos = await db.query('SELECT id_cargo AS id, nombre, round(COALESCE(sueldo_base,0)*100)::bigint AS "sueldoBaseCentavos" FROM public.cargo ORDER BY nombre, id_cargo')
  const roles = await db.query('SELECT id_rol AS id, nombre_rol AS nombre, descripcion FROM public.rol ORDER BY id_rol')
  const ciudades = supervisorSub
    ? await db.query(`SELECT c.id_ciudad AS id, c.nombre, d.nombre AS departamento
        FROM public.ciudad c
        JOIN public.ciudad_departamento cd ON cd.id_ciudad = c.id_ciudad
        JOIN public.departamento d ON d.id_departamento = cd.id_departamento
        JOIN public.supervisor_departamento sp ON sp.id_departamento = d.id_departamento
        WHERE sp.subject = $1
        ORDER BY c.nombre, c.id_ciudad`, [supervisorSub])
    : await db.query(`SELECT c.id_ciudad AS id, c.nombre, d.nombre AS departamento
        FROM public.farmacia f
        JOIN public.ciudad c ON c.id_ciudad = f.id_ciudad
        LEFT JOIN public.ciudad_departamento cd ON cd.id_ciudad = c.id_ciudad
        LEFT JOIN public.departamento d ON d.id_departamento = cd.id_departamento
        WHERE f.id_farmacia = $1`, [branchId])
  const empleados = await db.query(`SELECT e.id_empleado AS id, e.nombre_completo AS nombre, e.id_farmacia AS farmacia,
      e.id_cargo AS "cargoId", ca.nombre AS "cargoNombre",
      round(COALESCE(ca.sueldo_base, 0) * 100)::bigint AS "sueldoBaseCargoCentavos"
    FROM public.empleado e
    LEFT JOIN public.cargo ca ON ca.id_cargo = e.id_cargo
    WHERE e.id_farmacia = $1
    ORDER BY e.nombre_completo, e.id_empleado`, [branchId])
  return {
    categorias: categorias.rows,
    laboratorios: laboratorios.rows,
    cargos: cargos.rows.map(r => ({ ...r, sueldoBaseCentavos: Number(r.sueldoBaseCentavos) })),
    roles: roles.rows,
    ciudades: ciudades.rows,
    empleados: empleados.rows.map(r => ({ ...r, sueldoBaseCargoCentavos: Number(r.sueldoBaseCargoCentavos) })),
  }
}

/* ── 0. LABORATORIOS (public.laboratorio) ── */

export async function createLaboratory(db: PoolClient, body: Record<string, unknown>) {
  const nombre = text(body.nombre, 100)
  const paisOrigen = optionalText(body.paisOrigen, 50)
  const telefono = optionalText(body.telefono, 20)
  const existing = await db.query<{ id: number }>(
    'SELECT id_laboratorio AS id FROM public.laboratorio WHERE lower(trim(nombre)) = lower($1) LIMIT 1',
    [nombre],
  )
  if (existing.rowCount) throw new ConflictException('Ya existe un laboratorio con ese nombre.')
  const { rows } = await db.query<{ id: number; nombre: string; paisOrigen: string | null; telefono: string | null }>(
    `INSERT INTO public.laboratorio(id_laboratorio, nombre, telefono, pais_origen)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3)
     RETURNING id_laboratorio AS id, nombre, pais_origen AS "paisOrigen", telefono`,
    [nombre, telefono, paisOrigen],
  )
  return rows[0]
}

/* ── 1. CLIENTES (public.cliente + public.cliente_sucursal) ── */

export async function listCustomers(db: PoolClient, branchId: number, isSupervisor: boolean, query: string) {
  const where = isSupervisor
    ? `($1::text = '' OR position(lower($1::text) in lower(concat_ws(' ', c.id_cliente, c.nombres, c.apellidos, c.ci, c.nit, c.telefono, c.correo))) > 0)`
    : `(EXISTS (SELECT 1 FROM public.cliente_sucursal cs WHERE cs.id_cliente=c.id_cliente AND cs.id_farmacia=$1::int)
        OR EXISTS (SELECT 1 FROM public.pedido p WHERE p.id_cliente=c.id_cliente AND p.id_farmacia=$1::int)
        OR EXISTS (SELECT 1 FROM public.venta v JOIN public.empleado e ON e.id_empleado=v.id_empleado WHERE v.id_cliente=c.id_cliente AND e.id_farmacia=$1::int))
      AND ($2::text = '' OR position(lower($2::text) in lower(concat_ws(' ', c.id_cliente, c.nombres, c.apellidos, c.ci, c.nit, c.telefono, c.correo))) > 0)`
  const params = isSupervisor ? [query] : [branchId, query]
  const { rows } = await db.query(`SELECT c.id_cliente AS id,
      COALESCE(c.nombres, '') AS nombres, COALESCE(c.apellidos, '') AS apellidos,
      c.ci, c.nit, c.telefono, c.direccion, c.correo,
      (SELECT count(*)::int FROM public.venta v WHERE v.id_cliente=c.id_cliente) AS "ventasCount"
    FROM public.cliente c
    WHERE ${where}
    ORDER BY c.id_cliente DESC LIMIT 120`, params)
  return rows
}

export interface CustomerInput {
  farmacia: number
  nombres: string
  apellidos: string
  ci: string | null
  nit: string | null
  telefono: string | null
  direccion: string | null
  correo: string | null
}

export function parseCustomerInput(body: Record<string, unknown>, requireBranch = true): CustomerInput {
  return {
    farmacia: requireBranch ? id(body.farmacia) : 0,
    nombres: text(body.nombres, 100),
    apellidos: text(body.apellidos, 100),
    ci: optionalCi(body.ci),
    nit: optionalNit(body.nit),
    telefono: optionalText(body.telefono, 20),
    direccion: optionalText(body.direccion, 200),
    correo: optionalEmail(body.correo),
  }
}

export async function createCustomer(db: PoolClient, input: CustomerInput) {
  if (input.ci) {
    const dup = await db.query('SELECT 1 FROM public.cliente WHERE ci = $1 LIMIT 1', [input.ci])
    if (dup.rowCount) throw new ConflictException('Ya existe un cliente registrado con ese CI.')
  }
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO public.cliente(id_cliente, nombres, apellidos, ci, nit, telefono, direccion, correo)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3, $4, $5, $6, $7)
     RETURNING id_cliente AS id`,
    [input.nombres, input.apellidos, input.ci, input.nit, input.telefono, input.direccion, input.correo],
  )
  const customerId = rows[0].id
  await db.query(
    'INSERT INTO public.cliente_sucursal(id_farmacia, id_cliente) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [input.farmacia, customerId],
  )
  return {
    id: customerId,
    nombres: input.nombres,
    apellidos: input.apellidos,
    ci: input.ci,
    nit: input.nit,
    telefono: input.telefono,
    direccion: input.direccion,
    correo: input.correo,
    ventasCount: 0,
  }
}

async function ensureCustomerInBranch(db: PoolClient, customerId: number, branchId: number, isSupervisor: boolean) {
  if (isSupervisor) {
    const exists = await db.query('SELECT 1 FROM public.cliente WHERE id_cliente=$1 FOR UPDATE', [customerId])
    if (!exists.rowCount) throw new NotFoundException()
    return
  }
  const allowed = await db.query(
    `SELECT 1 FROM public.cliente c
     WHERE c.id_cliente=$1 AND (
       EXISTS (SELECT 1 FROM public.cliente_sucursal cs WHERE cs.id_cliente=c.id_cliente AND cs.id_farmacia=$2)
       OR EXISTS (SELECT 1 FROM public.pedido p WHERE p.id_cliente=c.id_cliente AND p.id_farmacia=$2)
       OR EXISTS (SELECT 1 FROM public.venta v JOIN public.empleado e ON e.id_empleado=v.id_empleado WHERE v.id_cliente=c.id_cliente AND e.id_farmacia=$2)
     ) FOR UPDATE OF c`,
    [customerId, branchId],
  )
  if (!allowed.rowCount) throw new NotFoundException()
}

export async function updateCustomer(db: PoolClient, customerId: number, branchId: number, isSupervisor: boolean, input: CustomerInput) {
  await ensureCustomerInBranch(db, customerId, branchId, isSupervisor)
  if (input.ci) {
    const dup = await db.query('SELECT 1 FROM public.cliente WHERE ci = $1 AND id_cliente <> $2 LIMIT 1', [input.ci, customerId])
    if (dup.rowCount) throw new ConflictException('Ya existe otro cliente registrado con ese CI.')
  }
  const { rows } = await db.query(
    `UPDATE public.cliente
     SET nombres=$2, apellidos=$3, ci=$4, nit=$5, telefono=$6, direccion=$7, correo=$8
     WHERE id_cliente=$1
     RETURNING id_cliente AS id, COALESCE(nombres,'') AS nombres, COALESCE(apellidos,'') AS apellidos, ci, nit, telefono, direccion, correo`,
    [customerId, input.nombres, input.apellidos, input.ci, input.nit, input.telefono, input.direccion, input.correo],
  )
  return rows[0]
}

export async function getCustomerProfile(db: PoolClient, customerId: number) {
  const { rows } = await db.query(
    `SELECT id_cliente AS id, COALESCE(nombres,'') AS nombres, COALESCE(apellidos,'') AS apellidos,
       ci, nit, telefono, direccion, correo
     FROM public.cliente WHERE id_cliente=$1`,
    [customerId],
  )
  if (!rows.length) throw new NotFoundException()
  return rows[0]
}

export async function updateCustomerProfile(db: PoolClient, customerId: number, sub: string, body: Record<string, unknown>) {
  const nombres = text(body.nombres, 100)
  const apellidos = optionalText(body.apellidos, 100) ?? ''
  const ci = optionalCi(body.ci)
  const nit = optionalNit(body.nit)
  const telefono = optionalText(body.telefono, 20)
  const direccion = optionalText(body.direccion, 200)
  if (ci) {
    const dup = await db.query('SELECT 1 FROM public.cliente WHERE ci = $1 AND id_cliente <> $2 LIMIT 1', [ci, customerId])
    if (dup.rowCount) throw new ConflictException('Ya existe otra cuenta registrada con ese CI.')
  }
  const { rows } = await db.query(
    `UPDATE public.cliente
     SET nombres=$2, apellidos=$3, ci=$4, nit=$5, telefono=$6, direccion=$7
     WHERE id_cliente=$1
     RETURNING id_cliente AS id, COALESCE(nombres,'') AS nombres, COALESCE(apellidos,'') AS apellidos, ci, nit, telefono, direccion, correo`,
    [customerId, nombres, apellidos || null, ci, nit, telefono, direccion],
  )
  if (!rows.length) throw new NotFoundException()
  const fullName = `${nombres} ${apellidos}`.trim().slice(0, 150)
  await db.query('UPDATE public.identidad_comercio SET nombre=$2 WHERE subject=$1', [sub, fullName])
  return rows[0]
}

export async function deleteCustomer(db: PoolClient, customerId: number, branchId: number, isSupervisor: boolean) {
  await ensureCustomerInBranch(db, customerId, branchId, isSupervisor)
  const referenced = await db.query(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM public.venta WHERE id_cliente=$1)
       OR EXISTS (SELECT 1 FROM public.pedido WHERE id_cliente=$1)
       OR EXISTS (SELECT 1 FROM public.identidad_comercio WHERE id_cliente=$1)`,
    [customerId],
  )
  if (referenced.rowCount) throw new ConflictException()
  await db.query('DELETE FROM public.cliente_sucursal WHERE id_cliente=$1', [customerId])
  await db.query('DELETE FROM public.cliente WHERE id_cliente=$1', [customerId])
  return { id: customerId, eliminado: true }
}

/* ── 2. DESCUENTOS (public.descuento) ── */

export async function listDiscounts(db: PoolClient, query: string) {
  const { rows } = await db.query(`SELECT d.id_descuento AS id,
      d.codigo_producto AS "codigoProducto",
      COALESCE(p.nombre, 'Producto ' || d.codigo_producto) AS "productoNombre",
      p.presentacion,
      round(COALESCE(p.precio_venta, 0) * 100)::bigint AS "precioVentaCentavos",
      COALESCE(d.descripcion, '') AS descripcion,
      COALESCE(d.porcentaje, 0)::float8 AS porcentaje,
      to_char(d.fecha_inicio, 'YYYY-MM-DD') AS "fechaInicio",
      to_char(d.fecha_fin, 'YYYY-MM-DD') AS "fechaFin",
      CASE
        WHEN d.fecha_inicio > ${branchDate} THEN 'programado'
        WHEN d.fecha_fin < ${branchDate} THEN 'vencido'
        ELSE 'vigente'
      END AS estado
    FROM public.descuento d
    LEFT JOIN public.producto p ON p.codigo_producto = d.codigo_producto
    WHERE ($1::text='' OR position(lower($1::text) in lower(concat_ws(' ', d.id_descuento, d.codigo_producto, p.nombre, d.descripcion))) > 0)
    ORDER BY (d.fecha_inicio <= ${branchDate} AND d.fecha_fin >= ${branchDate}) DESC, d.fecha_inicio DESC, d.id_descuento DESC
    LIMIT 120`, [query])
  return rows.map(r => ({ ...r, precioVentaCentavos: Number(r.precioVentaCentavos), porcentaje: Number(r.porcentaje) }))
}

export interface DiscountInput {
  farmacia: number
  codigoProducto: number
  descripcion: string
  porcentaje: number
  fechaInicio: string
  fechaFin: string
}

export function parseDiscountInput(body: Record<string, unknown>): DiscountInput {
  const fechaInicio = civilDate(String(body.fechaInicio ?? ''))
  const fechaFin = civilDate(String(body.fechaFin ?? ''))
  if (!fechaInicio || !fechaFin || fechaFin < fechaInicio) throw new BadRequestException()
  return {
    farmacia: id(body.farmacia),
    codigoProducto: id(body.codigoProducto),
    descripcion: text(body.descripcion, 200),
    porcentaje: percentage(body.porcentaje),
    fechaInicio,
    fechaFin,
  }
}

export async function createDiscount(db: PoolClient, input: DiscountInput) {
  if (!(await db.query('SELECT 1 FROM public.producto WHERE codigo_producto=$1', [input.codigoProducto])).rowCount) {
    throw new NotFoundException()
  }
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO public.descuento(id_descuento, codigo_producto, descripcion, porcentaje, fecha_inicio, fecha_fin)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3, $4::date, $5::date)
     RETURNING id_descuento AS id`,
    [input.codigoProducto, input.descripcion, input.porcentaje, input.fechaInicio, input.fechaFin],
  )
  return (await listDiscounts(db, String(rows[0].id))).find(d => d.id === rows[0].id) ?? { id: rows[0].id }
}

export async function updateDiscount(db: PoolClient, discountId: number, input: DiscountInput) {
  if (!(await db.query('SELECT 1 FROM public.producto WHERE codigo_producto=$1', [input.codigoProducto])).rowCount) {
    throw new NotFoundException()
  }
  const updated = await db.query(
    `UPDATE public.descuento
     SET codigo_producto=$2, descripcion=$3, porcentaje=$4, fecha_inicio=$5::date, fecha_fin=$6::date
     WHERE id_descuento=$1`,
    [discountId, input.codigoProducto, input.descripcion, input.porcentaje, input.fechaInicio, input.fechaFin],
  )
  if (!updated.rowCount) throw new NotFoundException()
  return (await listDiscounts(db, String(discountId))).find(d => d.id === discountId) ?? { id: discountId }
}

export async function deleteDiscount(db: PoolClient, discountId: number) {
  const deleted = await db.query('DELETE FROM public.descuento WHERE id_descuento=$1', [discountId])
  if (!deleted.rowCount) throw new NotFoundException()
  return { id: discountId, eliminado: true }
}

/* ── 3. PLANILLAS SALARIALES (public.salario) ── */

export async function listPayrolls(db: PoolClient, branchId: number, query: string) {
  const { rows } = await db.query(`SELECT s.id_salario AS id,
      s.id_empleado AS "empleadoId",
      COALESCE(e.nombre_completo, 'Empleado ' || s.id_empleado) AS "empleadoNombre",
      ca.nombre AS "cargoNombre",
      e.id_farmacia AS farmacia,
      round(COALESCE(s.sueldo_base, 0) * 100)::bigint AS "sueldoBaseCentavos",
      round(COALESCE(s.monto_antiguedad, 0) * 100)::bigint AS "antiguedadCentavos",
      round(COALESCE(s.bonos, 0) * 100)::bigint AS "bonosCentavos",
      round(COALESCE(s.descuentos, 0) * 100)::bigint AS "descuentosCentavos",
      round(COALESCE(s.total_cobrar, 0) * 100)::bigint AS "totalCobrarCentavos",
      to_char(s.fecha_elaboracion, 'YYYY-MM-DD') AS "fechaElaboracion",
      to_char(s.fecha_cobro, 'YYYY-MM-DD') AS "fechaCobro"
    FROM public.salario s
    JOIN public.empleado e ON e.id_empleado = s.id_empleado
    LEFT JOIN public.cargo ca ON ca.id_cargo = e.id_cargo
    WHERE e.id_farmacia = $1::int
      AND ($2::text='' OR position(lower($2::text) in lower(concat_ws(' ', s.id_salario, e.nombre_completo, ca.nombre))) > 0)
    ORDER BY s.fecha_elaboracion DESC NULLS LAST, s.id_salario DESC
    LIMIT 120`, [branchId, query])
  return rows.map(r => ({
    ...r,
    sueldoBaseCentavos: Number(r.sueldoBaseCentavos),
    antiguedadCentavos: Number(r.antiguedadCentavos),
    bonosCentavos: Number(r.bonosCentavos),
    descuentosCentavos: Number(r.descuentosCentavos),
    totalCobrarCentavos: Number(r.totalCobrarCentavos),
  }))
}

export interface PayrollInput {
  farmacia: number
  empleadoId: number
  sueldoBaseCentavos: number
  antiguedadCentavos: number
  bonosCentavos: number
  descuentosCentavos: number
  totalCobrarCentavos: number
  fechaElaboracion: string
  fechaCobro: string | null
}

export function parsePayrollInput(body: Record<string, unknown>): PayrollInput {
  const sueldoBaseCentavos = moneyCents(body.sueldoBaseCentavos, true)
  const antiguedadCentavos = moneyCents(body.antiguedadCentavos, true)
  const bonosCentavos = moneyCents(body.bonosCentavos, true)
  const descuentosCentavos = moneyCents(body.descuentosCentavos, true)
  const totalCobrarCentavos = sueldoBaseCentavos + antiguedadCentavos + bonosCentavos - descuentosCentavos
  if (totalCobrarCentavos < 0) throw new BadRequestException()
  const fechaElaboracion = civilDate(String(body.fechaElaboracion ?? ''))
  if (!fechaElaboracion) throw new BadRequestException()
  const fechaCobro = civilDate(body.fechaCobro == null ? '' : String(body.fechaCobro))
  if (fechaCobro && fechaCobro < fechaElaboracion) throw new BadRequestException()
  return {
    farmacia: id(body.farmacia),
    empleadoId: id(body.empleadoId),
    sueldoBaseCentavos,
    antiguedadCentavos,
    bonosCentavos,
    descuentosCentavos,
    totalCobrarCentavos,
    fechaElaboracion,
    fechaCobro,
  }
}

export async function createPayroll(db: PoolClient, input: PayrollInput) {
  const emp = await db.query('SELECT 1 FROM public.empleado WHERE id_empleado=$1 AND id_farmacia=$2 FOR SHARE', [input.empleadoId, input.farmacia])
  if (!emp.rowCount) throw new NotFoundException()
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO public.salario(id_salario, id_empleado, sueldo_base, monto_antiguedad, bonos, descuentos, total_cobrar, fecha_elaboracion, fecha_cobro)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2::numeric/100, $3::numeric/100, $4::numeric/100, $5::numeric/100, $6::numeric/100, $7::date, $8::date)
     RETURNING id_salario AS id`,
    [
      input.empleadoId, input.sueldoBaseCentavos, input.antiguedadCentavos,
      input.bonosCentavos, input.descuentosCentavos, input.totalCobrarCentavos,
      input.fechaElaboracion, input.fechaCobro,
    ],
  )
  return (await listPayrolls(db, input.farmacia, String(rows[0].id))).find(p => p.id === rows[0].id) ?? { id: rows[0].id }
}

export async function updatePayroll(db: PoolClient, payrollId: number, input: PayrollInput) {
  const emp = await db.query('SELECT 1 FROM public.empleado WHERE id_empleado=$1 AND id_farmacia=$2 FOR SHARE', [input.empleadoId, input.farmacia])
  if (!emp.rowCount) throw new NotFoundException()
  const updated = await db.query(
    `UPDATE public.salario s
     SET id_empleado=$2, sueldo_base=$3::numeric/100, monto_antiguedad=$4::numeric/100,
       bonos=$5::numeric/100, descuentos=$6::numeric/100, total_cobrar=$7::numeric/100,
       fecha_elaboracion=$8::date, fecha_cobro=$9::date
     FROM public.empleado e
     WHERE s.id_salario=$1 AND e.id_empleado=s.id_empleado AND e.id_farmacia=$10`,
    [
      payrollId, input.empleadoId, input.sueldoBaseCentavos, input.antiguedadCentavos,
      input.bonosCentavos, input.descuentosCentavos, input.totalCobrarCentavos,
      input.fechaElaboracion, input.fechaCobro, input.farmacia,
    ],
  )
  if (!updated.rowCount) throw new NotFoundException()
  return (await listPayrolls(db, input.farmacia, String(payrollId))).find(p => p.id === payrollId) ?? { id: payrollId }
}

export async function deletePayroll(db: PoolClient, payrollId: number, branchId: number) {
  const deleted = await db.query(
    `DELETE FROM public.salario s
     USING public.empleado e
     WHERE s.id_salario=$1 AND e.id_empleado=s.id_empleado AND e.id_farmacia=$2`,
    [payrollId, branchId],
  )
  if (!deleted.rowCount) throw new NotFoundException()
  return { id: payrollId, eliminado: true }
}

/* ── 4. USUARIOS DEL SISTEMA (public.usuario + public.rol — sin exponer contrasena) ── */

export async function listSystemUsers(db: PoolClient, branchId: number, query: string) {
  const { rows } = await db.query(`SELECT u.id_usuario AS id,
      u.nombre_usuario AS "nombreUsuario",
      u.id_empleado AS "empleadoId",
      COALESCE(e.nombre_completo, 'Empleado ' || u.id_empleado) AS "empleadoNombre",
      u.id_rol AS "rolId",
      COALESCE(r.nombre_rol, 'Rol ' || u.id_rol) AS "rolNombre",
      u.estado
    FROM public.usuario u
    JOIN public.empleado e ON e.id_empleado = u.id_empleado
    LEFT JOIN public.rol r ON r.id_rol = u.id_rol
    WHERE e.id_farmacia = $1::int
      AND ($2::text='' OR position(lower($2::text) in lower(concat_ws(' ', u.id_usuario, u.nombre_usuario, e.nombre_completo, r.nombre_rol))) > 0)
    ORDER BY u.id_usuario DESC LIMIT 120`, [branchId, query])
  return rows
}

export interface SystemUserInput {
  farmacia: number
  empleadoId: number
  rolId: number
  nombreUsuario: string
  estado: 'ACTIVO' | 'INACTIVO'
}

export function parseSystemUserInput(body: Record<string, unknown>): SystemUserInput {
  const nombreUsuario = text(body.nombreUsuario, 50)
  if (nombreUsuario.length < 3 || /\s/u.test(nombreUsuario)) throw new BadRequestException()
  return {
    farmacia: id(body.farmacia),
    empleadoId: id(body.empleadoId),
    rolId: id(body.rolId),
    nombreUsuario,
    estado: userStatus(body.estado),
  }
}

export async function createSystemUser(db: PoolClient, input: SystemUserInput) {
  const emp = await db.query('SELECT 1 FROM public.empleado WHERE id_empleado=$1 AND id_farmacia=$2 FOR SHARE', [input.empleadoId, input.farmacia])
  if (!emp.rowCount) throw new NotFoundException()
  if (!(await db.query('SELECT 1 FROM public.rol WHERE id_rol=$1', [input.rolId])).rowCount) throw new NotFoundException()
  const placeholderHash = '!' + randomBytes(48).toString('hex')
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO public.usuario(id_usuario, id_rol, id_empleado, nombre_usuario, contrasena, estado)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3, $4, $5)
     RETURNING id_usuario AS id`,
    [input.rolId, input.empleadoId, input.nombreUsuario, placeholderHash, input.estado],
  )
  return (await listSystemUsers(db, input.farmacia, String(rows[0].id))).find(u => u.id === rows[0].id) ?? { id: rows[0].id }
}

export async function updateSystemUser(db: PoolClient, userId: number, input: SystemUserInput) {
  const emp = await db.query('SELECT 1 FROM public.empleado WHERE id_empleado=$1 AND id_farmacia=$2 FOR SHARE', [input.empleadoId, input.farmacia])
  if (!emp.rowCount) throw new NotFoundException()
  if (!(await db.query('SELECT 1 FROM public.rol WHERE id_rol=$1', [input.rolId])).rowCount) throw new NotFoundException()
  const updated = await db.query(
    `UPDATE public.usuario u
     SET id_rol=$2, id_empleado=$3, nombre_usuario=$4, estado=$5
     FROM public.empleado e
     WHERE u.id_usuario=$1 AND e.id_empleado=u.id_empleado AND e.id_farmacia=$6`,
    [userId, input.rolId, input.empleadoId, input.nombreUsuario, input.estado, input.farmacia],
  )
  if (!updated.rowCount) throw new NotFoundException()
  return (await listSystemUsers(db, input.farmacia, String(userId))).find(u => u.id === userId) ?? { id: userId }
}

export async function deleteSystemUser(db: PoolClient, userId: number, branchId: number) {
  const deleted = await db.query(
    `DELETE FROM public.usuario u
     USING public.empleado e
     WHERE u.id_usuario=$1 AND e.id_empleado=u.id_empleado AND e.id_farmacia=$2`,
    [userId, branchId],
  )
  if (!deleted.rowCount) throw new NotFoundException()
  return { id: userId, eliminado: true }
}

/* ── 5. PRODUCTOS (edición + trigger bitacora_precio) y MEDICAMENTOS (P1) ── */

export async function listAdminProducts(db: PoolClient, branchId: number, query: string) {
  const { rows } = await db.query(`SELECT p.codigo_producto AS codigo,
      COALESCE(p.nombre, 'Producto ' || p.codigo_producto) AS nombre,
      p.presentacion,
      p.descripcion,
      p.id_categoria AS "categoriaId",
      cat.nombre AS "categoriaNombre",
      CASE WHEN p.precio_compra IS NULL THEN NULL ELSE round(p.precio_compra * 100)::bigint END AS "precioCompraCentavos",
      round(COALESCE(p.precio_venta, 0) * 100)::bigint AS "precioVentaCentavos",
      COALESCE(s.cantidad, 0)::int AS stock,
      to_char(l.fecha_vencimiento, 'YYYY-MM-DD') AS "loteVencimiento",
      l.codigo_alfanumerico AS "loteCodigo",
      pi.imagen_url AS "imagenUrl",
      CASE WHEN m.codigo_producto IS NOT NULL THEN jsonb_build_object(
        'laboratorioId', m.id_laboratorio,
        'laboratorioNombre', lab.nombre,
        'fechaVencimiento', to_char(m.fecha_vencimiento, 'YYYY-MM-DD'),
        'accionTerapeutica', m.accion_terapeutica
      ) ELSE NULL END AS medicamento
    FROM public.producto p
    LEFT JOIN public.categoria cat ON cat.id_categoria = p.id_categoria
    LEFT JOIN public.stock s ON s.codigo_producto = p.codigo_producto AND s.id_farmacia = $1::int
    LEFT JOIN public.lote l ON l.id_lote = s.id_lote
    LEFT JOIN public.producto_imagen pi ON pi.codigo_producto = p.codigo_producto
    LEFT JOIN public.medicamento m ON m.codigo_producto = p.codigo_producto
    LEFT JOIN public.laboratorio lab ON lab.id_laboratorio = m.id_laboratorio
    WHERE ($2::text='' OR position(lower($2::text) in lower(concat_ws(' ', p.codigo_producto, p.nombre, p.presentacion, cat.nombre))) > 0)
    ORDER BY p.codigo_producto ASC LIMIT 120`, [branchId, query])
  return rows.map(r => ({
    ...r,
    precioCompraCentavos: r.precioCompraCentavos === null ? null : Number(r.precioCompraCentavos),
    precioVentaCentavos: Number(r.precioVentaCentavos),
  }))
}

export async function updateProductRecord(db: PoolClient, codigo: number, branchId: number, body: Record<string, unknown>) {
  const nombre = text(body.nombre, 100)
  const presentacion = text(body.presentacion, 100)
  const categoriaId = id(body.categoriaId)
  const precioVentaCentavos = moneyCents(body.precioVentaCentavos, false)
  const precioCompraCentavos = optionalMoneyCents(body.precioCompraCentavos)
  const descripcion = optionalText(body.descripcion, 200)
  const hasImageField = Object.prototype.hasOwnProperty.call(body, 'imagenUrl')
  const imagenUrl = hasImageField ? optionalProductImage(body.imagenUrl) : undefined
  if (!(await db.query('SELECT 1 FROM public.categoria WHERE id_categoria=$1', [categoriaId])).rowCount) {
    throw new NotFoundException()
  }
  // Configurar el actor de auditoría para el trigger `t3_registrar_cambio_precio` del Trabajo 3
  await setAuditActorIfAvailable(db, null)
  const updated = await db.query(
    `UPDATE public.producto
     SET nombre=$2, presentacion=$3, id_categoria=$4, precio_venta=$5::numeric/100,
       precio_compra=CASE WHEN $6::numeric IS NULL THEN precio_compra ELSE $6::numeric/100 END,
       descripcion=$7
     WHERE codigo_producto=$1`,
    [codigo, nombre, presentacion, categoriaId, precioVentaCentavos, precioCompraCentavos, descripcion],
  )
  if (!updated.rowCount) throw new NotFoundException()
  if (hasImageField) {
    if (imagenUrl) {
      await db.query(
        `INSERT INTO public.producto_imagen(codigo_producto, imagen_url)
         VALUES ($1, $2)
         ON CONFLICT (codigo_producto) DO UPDATE SET imagen_url=EXCLUDED.imagen_url, actualizado_en=clock_timestamp()`,
        [codigo, imagenUrl],
      )
    } else {
      await db.query('DELETE FROM public.producto_imagen WHERE codigo_producto=$1', [codigo])
    }
  }
  return (await listAdminProducts(db, branchId, String(codigo))).find(p => p.codigo === codigo) ?? { codigo }
}

export async function deleteProductRecord(db: PoolClient, codigo: number) {
  const exists = await db.query('SELECT 1 FROM public.producto WHERE codigo_producto=$1 FOR UPDATE', [codigo])
  if (!exists.rowCount) throw new NotFoundException()
  const referenced = await db.query(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM public.detalle_venta WHERE codigo_producto=$1)
       OR EXISTS (SELECT 1 FROM public.pedido_linea WHERE codigo_producto=$1)
       OR EXISTS (SELECT 1 FROM public.venta_comercio_linea WHERE codigo_producto=$1)
       OR EXISTS (SELECT 1 FROM public.producto_proveedor WHERE codigo_producto=$1)
       OR EXISTS (SELECT 1 FROM public.composicion WHERE codigo_producto=$1)`,
    [codigo],
  )
  if (referenced.rowCount) {
    throw new ConflictException('Este producto ya tiene ventas, pedidos o referencias históricas; no se puede borrar, pero puedes vaciar su stock a 0.')
  }
  await db.query('DELETE FROM public.descuento WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.envio_stock WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.movimiento_stock WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.stock WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.lote WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.medicamento WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.producto_imagen WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.alta_producto_comercio WHERE codigo_producto=$1', [codigo])
  await db.query('DELETE FROM public.producto WHERE codigo_producto=$1', [codigo])
  return { codigo, eliminado: true }
}

export async function upsertMedicationRecord(db: PoolClient, codigo: number, branchId: number, body: Record<string, unknown>) {
  const laboratorioId = id(body.laboratorioId)
  const fechaVencimiento = civilDate(body.fechaVencimiento == null ? '' : String(body.fechaVencimiento))
  const accionTerapeutica = optionalText(body.accionTerapeutica, 100)
  if (!(await db.query('SELECT 1 FROM public.producto WHERE codigo_producto=$1', [codigo])).rowCount) throw new NotFoundException()
  if (!(await db.query('SELECT 1 FROM public.laboratorio WHERE id_laboratorio=$1', [laboratorioId])).rowCount) throw new NotFoundException()
  await db.query(
    `INSERT INTO public.medicamento(codigo_producto, id_laboratorio, fecha_vencimiento, accion_terapeutica)
     VALUES ($1, $2, $3::date, $4)
     ON CONFLICT (codigo_producto) DO UPDATE
     SET id_laboratorio=EXCLUDED.id_laboratorio,
         fecha_vencimiento=COALESCE(EXCLUDED.fecha_vencimiento, public.medicamento.fecha_vencimiento),
         accion_terapeutica=EXCLUDED.accion_terapeutica`,
    [codigo, laboratorioId, fechaVencimiento, accionTerapeutica],
  )
  return (await listAdminProducts(db, branchId, String(codigo))).find(p => p.codigo === codigo) ?? { codigo }
}

export async function deleteMedicationRecord(db: PoolClient, codigo: number) {
  const deleted = await db.query('DELETE FROM public.medicamento WHERE codigo_producto=$1', [codigo])
  if (!deleted.rowCount) throw new NotFoundException()
  return { codigo, eliminado: true }
}

/* ── 6. EMPLEADOS Y SUCURSALES (P1) ── */

export async function listEmployeesAdmin(db: PoolClient, branchId: number, query: string) {
  const { rows } = await db.query(`SELECT e.id_empleado AS id,
      COALESCE(e.nombre_completo, 'Empleado ' || e.id_empleado) AS "nombreCompleto",
      e.id_cargo AS "cargoId",
      ca.nombre AS "cargoNombre",
      e.id_farmacia AS farmacia,
      f.nombre AS "farmaciaNombre",
      e.direccion, e.telefono,
      to_char(e.fecha_nacimiento, 'YYYY-MM-DD') AS "fechaNacimiento",
      to_char(e.fecha_ingreso, 'YYYY-MM-DD') AS "fechaIngreso",
      e.titulo_profesional AS "tituloProfesional"
    FROM public.empleado e
    LEFT JOIN public.cargo ca ON ca.id_cargo = e.id_cargo
    LEFT JOIN public.farmacia f ON f.id_farmacia = e.id_farmacia
    WHERE e.id_farmacia = $1::int
      AND ($2::text='' OR position(lower($2::text) in lower(concat_ws(' ', e.id_empleado, e.nombre_completo, ca.nombre, e.telefono))) > 0)
    ORDER BY e.nombre_completo, e.id_empleado LIMIT 120`, [branchId, query])
  return rows
}

export interface EmployeeInput {
  farmacia: number
  nombreCompleto: string
  cargoId: number
  direccion: string | null
  telefono: string | null
  fechaNacimiento: string | null
  fechaIngreso: string | null
  tituloProfesional: string | null
}

export function parseEmployeeInput(body: Record<string, unknown>): EmployeeInput {
  return {
    farmacia: id(body.farmacia),
    nombreCompleto: text(body.nombreCompleto, 150),
    cargoId: id(body.cargoId),
    direccion: optionalText(body.direccion, 200),
    telefono: optionalText(body.telefono, 20),
    fechaNacimiento: civilDate(body.fechaNacimiento == null ? '' : String(body.fechaNacimiento)),
    fechaIngreso: civilDate(body.fechaIngreso == null ? '' : String(body.fechaIngreso)),
    tituloProfesional: optionalText(body.tituloProfesional, 100),
  }
}

export async function createEmployeeAdmin(db: PoolClient, input: EmployeeInput) {
  if (!(await db.query('SELECT 1 FROM public.cargo WHERE id_cargo=$1', [input.cargoId])).rowCount) throw new NotFoundException()
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO public.empleado(id_empleado, id_cargo, id_farmacia, nombre_completo, direccion, fecha_nacimiento, fecha_ingreso, telefono, titulo_profesional)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3, $4, $5::date, COALESCE($6::date, CURRENT_DATE), $7, $8)
     RETURNING id_empleado AS id`,
    [input.cargoId, input.farmacia, input.nombreCompleto, input.direccion, input.fechaNacimiento, input.fechaIngreso, input.telefono, input.tituloProfesional],
  )
  return (await listEmployeesAdmin(db, input.farmacia, String(rows[0].id))).find(e => e.id === rows[0].id) ?? { id: rows[0].id }
}

export async function updateEmployeeAdmin(
  db: PoolClient,
  employeeId: number,
  actorBranch: number,
  allowedBranches: number[],
  input: EmployeeInput,
) {
  if (!(await db.query('SELECT 1 FROM public.cargo WHERE id_cargo=$1', [input.cargoId])).rowCount) throw new NotFoundException()
  const current = (await db.query<{ id_farmacia: number }>(
    'SELECT id_farmacia FROM public.empleado WHERE id_empleado=$1 FOR UPDATE', [employeeId],
  )).rows[0]
  if (!current || current.id_farmacia !== actorBranch) throw new NotFoundException()
  if (!allowedBranches.includes(input.farmacia)) throw new ConflictException()
  if (current.id_farmacia !== input.farmacia) {
    const hasSales = await db.query('SELECT 1 FROM public.venta WHERE id_empleado=$1 LIMIT 1', [employeeId])
    if (hasSales.rowCount) throw new ConflictException()
  }
  await db.query(
    `UPDATE public.empleado
     SET id_cargo=$2, id_farmacia=$3, nombre_completo=$4, direccion=$5,
       fecha_nacimiento=$6::date, fecha_ingreso=$7::date, telefono=$8, titulo_profesional=$9
     WHERE id_empleado=$1`,
    [
      employeeId, input.cargoId, input.farmacia, input.nombreCompleto, input.direccion,
      input.fechaNacimiento, input.fechaIngreso, input.telefono, input.tituloProfesional,
    ],
  )
  return (await listEmployeesAdmin(db, input.farmacia, String(employeeId))).find(e => e.id === employeeId) ?? { id: employeeId }
}

export async function listBranchesAdmin(db: PoolClient, supervisorSub: string) {
  const { rows } = await db.query(`SELECT f.id_farmacia AS id,
      COALESCE(f.nombre, 'Sucursal ' || f.id_farmacia) AS nombre,
      f.id_ciudad AS "ciudadId",
      c.nombre AS "ciudadNombre",
      d.nombre AS departamento,
      f.direccion, f.telefono
    FROM public.farmacia f
    JOIN public.ciudad c ON c.id_ciudad = f.id_ciudad
    JOIN public.ciudad_departamento cd ON cd.id_ciudad = c.id_ciudad
    JOIN public.departamento d ON d.id_departamento = cd.id_departamento
    JOIN public.supervisor_departamento sp ON sp.id_departamento = d.id_departamento
    WHERE sp.subject = $1
    ORDER BY f.id_farmacia`, [supervisorSub])
  return rows
}

export async function createBranchAdmin(db: PoolClient, supervisorSub: string, body: Record<string, unknown>) {
  const nombre = text(body.nombre, 100)
  const ciudadId = id(body.ciudadId)
  const direccion = optionalText(body.direccion, 200)
  const telefono = optionalText(body.telefono, 20)
  const validCity = await db.query(
    `SELECT 1 FROM public.ciudad_departamento cd
     JOIN public.supervisor_departamento sp ON sp.id_departamento = cd.id_departamento
     WHERE cd.id_ciudad = $1 AND sp.subject = $2`,
    [ciudadId, supervisorSub],
  )
  if (!validCity.rowCount) throw new NotFoundException()
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO public.farmacia(id_farmacia, id_ciudad, nombre, direccion, telefono)
     VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3, $4)
     RETURNING id_farmacia AS id`,
    [ciudadId, nombre, direccion, telefono],
  )
  return (await listBranchesAdmin(db, supervisorSub)).find(b => b.id === rows[0].id) ?? { id: rows[0].id }
}

export async function updateBranchAdmin(db: PoolClient, supervisorSub: string, branchId: number, body: Record<string, unknown>) {
  const nombre = text(body.nombre, 100)
  const ciudadId = id(body.ciudadId)
  const direccion = optionalText(body.direccion, 200)
  const telefono = optionalText(body.telefono, 20)
  const validCity = await db.query(
    `SELECT 1 FROM public.ciudad_departamento cd
     JOIN public.supervisor_departamento sp ON sp.id_departamento = cd.id_departamento
     WHERE cd.id_ciudad = $1 AND sp.subject = $2`,
    [ciudadId, supervisorSub],
  )
  if (!validCity.rowCount) throw new NotFoundException()
  const updated = await db.query(
    'UPDATE public.farmacia SET id_ciudad=$2, nombre=$3, direccion=$4, telefono=$5 WHERE id_farmacia=$1',
    [branchId, ciudadId, nombre, direccion, telefono],
  )
  if (!updated.rowCount) throw new NotFoundException()
  return (await listBranchesAdmin(db, supervisorSub)).find(b => b.id === branchId) ?? { id: branchId }
}
