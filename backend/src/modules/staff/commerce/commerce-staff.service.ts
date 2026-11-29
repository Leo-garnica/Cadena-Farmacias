import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import type { PoolClient } from 'pg'
import { CommerceAccess, type CommerceRole, type StaffRole } from './commerce-access.js'
import { CommerceDatabase } from './commerce-database.js'

type Identity = { tipo: 'cliente' | 'personal' | 'solicitante'; nombre: string; id_cliente: number | null }
type RequestStatus = 'pendiente' | 'aprobada' | 'rechazada'
type RequestRow = {
  id: number
  subject: string
  branch: number
  role: StaffRole
  status: RequestStatus
}

function approvingRole(role: StaffRole): CommerceRole {
  return role === 'jefe' ? 'supervisor' : 'jefe'
}

@Injectable()
export class CommerceStaff {
  constructor(
    @Inject(CommerceAccess) private readonly access: CommerceAccess,
    @Inject(CommerceDatabase) private readonly database: CommerceDatabase,
  ) {}

  identity(subject: string) {
    return this.database.transaction(async db => {
      const row = (await db.query<Identity>(
        'SELECT tipo, nombre, id_cliente FROM public.identidad_comercio WHERE subject = $1', [subject],
      )).rows[0]
      const sucursales = await this.access.branches(db, subject)
      const tipo = !row || row.tipo === 'solicitante' ? 'sin_registro' : row.tipo
      return { tipo, nombre: row?.nombre ?? null, sucursales }
    })
  }

  registerCustomer(subject: string, name: string, email: string) {
    return this.database.transaction(async db => {
      const profile = await this.lockProfile(db, subject, name, email)
      if (profile.tipo === 'cliente') return { id: profile.id_cliente }
      if (profile.tipo === 'personal' || (await db.query(
        "SELECT 1 FROM public.solicitud_personal WHERE subject = $1 AND estado = 'pendiente'", [subject],
      )).rowCount) throw new ConflictException()
      const personal = await db.query<{ id_cliente: number }>(`INSERT INTO public.cliente (id_cliente, nombres, correo)
        VALUES (nextval('public.comercio_identificador_seq'), $1, $2) RETURNING id_cliente`, [name, email])
      const id = personal.rows[0].id_cliente
      await db.query("UPDATE public.identidad_comercio SET tipo = 'cliente', id_cliente = $2, nombre = $3, correo = $4 WHERE subject = $1",
        [subject, id, name, email])
      return { id }
    })
  }

  requestStaff(subject: string, name: string, email: string, branch: number, role: StaffRole) {
    return this.database.transaction(async db => {
      const profile = await this.lockProfile(db, subject, name, email)
      if (profile.tipo === 'cliente' || (await db.query(
        'SELECT 1 FROM public.supervisor_departamento WHERE subject = $1', [subject],
      )).rowCount) throw new ForbiddenException()
      if (!(await db.query(`SELECT 1 FROM public.farmacia f
        JOIN public.ciudad_departamento cd ON cd.id_ciudad = f.id_ciudad WHERE f.id_farmacia = $1`, [branch])).rowCount) {
        throw new NotFoundException()
      }
      const current = await db.query<{ rol: StaffRole }>(
        'SELECT rol FROM public.personal_sucursal WHERE subject = $1 AND id_farmacia = $2 AND activo', [subject, branch],
      )
      if (current.rows[0]?.rol === 'jefe' || current.rows[0]?.rol === role) throw new ConflictException()
      const existing = await db.query<RequestRow>(`SELECT id_solicitud AS id, rol AS role FROM public.solicitud_personal
        WHERE subject = $1 AND id_farmacia = $2 AND estado = 'pendiente'`, [subject, branch])
      if (existing.rows[0]) {
        if (existing.rows[0].role !== role) throw new ConflictException()
        return { id: existing.rows[0].id, estado: 'pendiente' }
      }
      if (profile.tipo === 'solicitante') await db.query(
        'UPDATE public.identidad_comercio SET nombre = $2, correo = $3 WHERE subject = $1', [subject, name, email],
      )
      const response = await db.query<{ id: number }>(
        'INSERT INTO public.solicitud_personal (subject, id_farmacia, rol) VALUES ($1, $2, $3) RETURNING id_solicitud AS id',
        [subject, branch, role],
      )
      return { id: response.rows[0].id, estado: 'pendiente' }
    })
  }

  requests(subject: string) {
    return this.database.transaction(async db => {
      const branches = await this.access.branches(db, subject)
      const forSupervisor = branches.filter(branch => branch.rol === 'supervisor').map(branch => branch.id)
      const forManager = branches.filter(branch => branch.rol === 'jefe').map(branch => branch.id)
      const { rows } = await db.query(`SELECT r.id_solicitud AS id, i.nombre, i.correo, r.id_farmacia AS sucursal,
        r.rol, r.estado, r.creado_en AS "creadaEn"
        FROM public.solicitud_personal r JOIN public.identidad_comercio i ON i.subject = r.subject
        WHERE (r.subject = $1 OR
          (r.estado = 'pendiente' AND (
            (r.rol = 'jefe' AND r.id_farmacia = ANY($2::int[])) OR
            (r.rol = 'empleado' AND r.id_farmacia = ANY($3::int[]))
          )))
        ORDER BY (r.estado = 'pendiente') DESC, r.creado_en DESC, r.id_solicitud DESC LIMIT 100`,
      [subject, forSupervisor, forManager])
      return { solicitudes: rows }
    })
  }

  resolve(subject: string, id: number, status: Exclude<RequestStatus, 'pendiente'>) {
    return this.database.transaction(async db => {
      const initial = (await db.query<RequestRow>(
        'SELECT id_solicitud AS id, subject, id_farmacia AS branch, rol AS role, estado AS status FROM public.solicitud_personal WHERE id_solicitud = $1',
        [id],
      )).rows[0]
      if (!initial) throw new NotFoundException()
      await this.access.requireBranch(db, subject, initial.branch, [approvingRole(initial.role)])
      if (initial.subject === subject) throw new ForbiddenException()
      const profile = (await db.query<Identity>(
        'SELECT tipo, nombre, id_cliente FROM public.identidad_comercio WHERE subject = $1 FOR UPDATE', [initial.subject],
      )).rows[0]
      const locked = (await db.query<RequestRow>(
        'SELECT id_solicitud AS id, subject, id_farmacia AS branch, rol AS role, estado AS status FROM public.solicitud_personal WHERE id_solicitud = $1 FOR UPDATE',
        [id],
      )).rows[0]
      if (!locked || locked.status !== 'pendiente' || profile.tipo === 'cliente') throw new ConflictException()
      if (status === 'aprobada') await this.assign(db, subject, locked, profile.nombre)
      await db.query(
        'UPDATE public.solicitud_personal SET estado = $2, resuelto_en = clock_timestamp(), resuelto_por = $3 WHERE id_solicitud = $1',
        [id, status, subject],
      )
      await this.logEvent(db, subject, locked.subject, locked.branch, status)
      return { id, estado: status }
    })
  }

  staffList(subject: string, branch: number) {
    return this.database.transaction(async db => {
      const actor = await this.access.requireBranch(db, subject, branch, ['supervisor', 'jefe'])
      const { rows } = await db.query(`SELECT s.subject AS sub, i.nombre, i.correo,
        s.rol, s.id_farmacia AS sucursal, s.activo,
        (s.activo AND s.rol = $3) AS "sePuedeDesactivar"
        FROM public.personal_sucursal s JOIN public.identidad_comercio i ON i.subject = s.subject
        WHERE s.id_farmacia = $1 AND s.rol = ANY($2::text[])
        ORDER BY i.nombre, s.subject LIMIT 150`,
      [branch, actor.rol === 'supervisor' ? ['jefe', 'empleado'] : ['empleado'], actor.rol === 'supervisor' ? 'jefe' : 'empleado'])
      return { personal: rows }
    })
  }

  deactivate(subject: string, branch: number, target: string) {
    return this.database.transaction(async db => {
      const previous = (await db.query<{ rol: StaffRole }>(
        'SELECT rol FROM public.personal_sucursal WHERE subject = $1 AND id_farmacia = $2', [target, branch],
      )).rows[0]
      if (!previous) throw new NotFoundException()
      await this.access.requireBranch(db, subject, branch, [approvingRole(previous.rol)])
      if (subject === target) throw new ForbiddenException()
      const result = await db.query(`UPDATE public.personal_sucursal SET activo = false, actualizado_en = clock_timestamp()
        WHERE subject = $1 AND id_farmacia = $2 AND rol = $3 AND activo`, [target, branch, previous.rol])
      if (!result.rowCount) throw new ConflictException()
      await this.logEvent(db, subject, target, branch, 'desactivada')
      return { sub: target, sucursal: branch, activo: false }
    })
  }

  private async lockProfile(db: PoolClient, subject: string, name: string, email: string) {
    await db.query(`INSERT INTO public.identidad_comercio (subject, tipo, nombre, correo)
      VALUES ($1, 'solicitante', $2, $3) ON CONFLICT (subject) DO NOTHING`, [subject, name, email])
    const result = await db.query<Identity>(
      'SELECT tipo, nombre, id_cliente FROM public.identidad_comercio WHERE subject = $1 FOR UPDATE', [subject],
    )
    return result.rows[0]
  }

  private async assign(db: PoolClient, actor: string, request: RequestRow, name: string) {
    const values = [request.subject, request.branch, request.role, actor]
    const grant = await db.query(`UPDATE public.personal_sucursal SET rol = $3, activo = true, aprobado_por = $4, actualizado_en = clock_timestamp()
      WHERE subject = $1 AND id_farmacia = $2 AND (rol <> 'jefe' OR $3 = 'jefe')`, values)
    if (!grant.rowCount) {
      const employee = (await db.query<{ id_empleado: number }>(`INSERT INTO public.empleado
        (id_empleado, id_cargo, id_farmacia, nombre_completo, fecha_ingreso)
        VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3, CURRENT_DATE) RETURNING id_empleado`,
      [request.role === 'jefe' ? 2 : 1, request.branch, name])).rows[0].id_empleado
      await db.query(`INSERT INTO public.personal_sucursal (subject, id_farmacia, rol, aprobado_por, id_empleado)
        VALUES ($1, $2, $3, $4, $5)`, [...values, employee])
    }
    await db.query("UPDATE public.identidad_comercio SET tipo = 'personal' WHERE subject = $1", [request.subject])
  }

  private async logEvent(db: PoolClient, actor: string, target: string, branch: number, action: string) {
    await db.query('INSERT INTO public.evento_personal (actor, objetivo, id_farmacia, accion) VALUES ($1, $2, $3, $4)',
      [actor, target, branch, action])
  }
}
