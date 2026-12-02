import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common'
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

  registerCustomer(
    subject: string,
    name: string,
    email: string,
    extra: { apellidos?: string | null; ci?: string | null; nit?: string | null; telefono?: string | null; direccion?: string | null } = {},
  ) {
    return this.database.transaction(async db => {
      const profile = await this.lockProfile(db, subject, name, email)
      if (profile.tipo === 'cliente') return { id: profile.id_cliente }
      if (profile.tipo === 'personal' || (await db.query(
        "SELECT 1 FROM public.solicitud_personal WHERE subject = $1 AND estado = 'pendiente'", [subject],
      )).rowCount) throw new ConflictException()
      const ci = extra.ci ?? null
      const nit = extra.nit ?? null
      if (ci) {
        const dup = await db.query('SELECT 1 FROM public.cliente WHERE ci = $1 LIMIT 1', [ci])
        if (dup.rowCount) throw new ConflictException('Ya existe un cliente registrado con ese CI.')
      }
      const fullName = `${name} ${extra.apellidos ?? ''}`.trim().slice(0, 150)
      const personal = await db.query<{ id_cliente: number }>(`INSERT INTO public.cliente
        (id_cliente, nombres, apellidos, ci, nit, telefono, direccion, correo)
        VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3, $4, $5, $6, $7) RETURNING id_cliente`,
      [name, extra.apellidos ?? null, ci, nit, extra.telefono ?? null, extra.direccion ?? null, email])
      const id = personal.rows[0].id_cliente
      await db.query("UPDATE public.identidad_comercio SET tipo = 'cliente', id_cliente = $2, nombre = $3, correo = $4 WHERE subject = $1",
        [subject, id, fullName, email])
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
        s.rol, s.id_farmacia AS sucursal, s.id_empleado AS "empleadoId", s.activo,
        (s.activo AND s.rol = $3) AS "sePuedeDesactivar",
        (s.rol = $3) AS "sePuedeGestionar",
        (SELECT jsonb_build_object(
            'id', t.id_turno,
            'nombre', COALESCE(t.nombre, 'Turno ' || t.id_turno),
            'horaInicio', to_char(t.hora_inicio, 'HH24:MI'),
            'horaFin', to_char(t.hora_fin, 'HH24:MI'),
            'fechaInicio', to_char(at.fecha_inicio, 'YYYY-MM-DD'),
            'fechaFin', to_char(at.fecha_fin, 'YYYY-MM-DD')
          )
          FROM public.asignacion_turno at
          JOIN public.turno t ON t.id_turno = at.id_turno
          WHERE at.id_empleado = s.id_empleado
            AND (at.fecha_fin IS NULL OR at.fecha_fin >= (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date)
          ORDER BY (at.fecha_inicio <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date) DESC,
            at.fecha_inicio DESC, at.id_asignacion_turno DESC
          LIMIT 1) AS turno
        FROM public.personal_sucursal s JOIN public.identidad_comercio i ON i.subject = s.subject
        WHERE s.id_farmacia = $1 AND s.rol = ANY($2::text[])
        ORDER BY i.nombre, s.subject LIMIT 150`,
      [branch, actor.rol === 'supervisor' ? ['jefe', 'empleado'] : ['empleado'], actor.rol === 'supervisor' ? 'jefe' : 'empleado'])
      return { personal: rows }
    })
  }

  branchShifts(subject: string, branch: number) {
    return this.database.transaction(async db => {
      const actor = await this.access.requireBranch(db, subject, branch, ['supervisor', 'jefe'])
      const turnos = (await db.query(`SELECT id_turno AS id,
        COALESCE(nombre, 'Turno ' || id_turno) AS nombre,
        to_char(hora_inicio, 'HH24:MI') AS "horaInicio",
        to_char(hora_fin, 'HH24:MI') AS "horaFin"
        FROM public.turno ORDER BY hora_inicio NULLS LAST, id_turno`)).rows
      const asignaciones = (await db.query(`SELECT at.id_asignacion_turno AS id,
        s.subject AS "empleadoSub", i.nombre AS "empleadoNombre", s.rol AS "empleadoRol",
        t.id_turno AS "turnoId", COALESCE(t.nombre, 'Turno ' || t.id_turno) AS "turnoNombre",
        to_char(t.hora_inicio, 'HH24:MI') AS "horaInicio",
        to_char(t.hora_fin, 'HH24:MI') AS "horaFin",
        to_char(at.fecha_inicio, 'YYYY-MM-DD') AS "fechaInicio",
        to_char(at.fecha_fin, 'YYYY-MM-DD') AS "fechaFin",
        CASE
          WHEN at.fecha_inicio > (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date THEN 'programado'
          WHEN at.fecha_fin IS NOT NULL AND at.fecha_fin < (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date THEN 'finalizado'
          ELSE 'vigente'
        END AS estado,
        (at.fecha_inicio <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date
          AND (at.fecha_fin IS NULL OR at.fecha_fin >= (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz')::date)) AS vigente
        FROM public.asignacion_turno at
        JOIN public.personal_sucursal s ON s.id_empleado = at.id_empleado
        JOIN public.identidad_comercio i ON i.subject = s.subject
        JOIN public.turno t ON t.id_turno = at.id_turno
        WHERE s.id_farmacia = $1 AND s.rol = ANY($2::text[])
        ORDER BY vigente DESC, at.fecha_inicio DESC, i.nombre
        LIMIT 150`, [branch, actor.rol === 'supervisor' ? ['jefe', 'empleado'] : ['empleado']])).rows
      return { turnos, asignaciones }
    })
  }

  deleteShift(subject: string, assignmentId: number) {
    return this.database.transaction(async db => {
      const target = (await db.query<{ id_farmacia: number; rol: StaffRole | null }>(
        `SELECT e.id_farmacia, s.rol
         FROM public.asignacion_turno at
         JOIN public.empleado e ON e.id_empleado = at.id_empleado
         LEFT JOIN public.personal_sucursal s ON s.id_empleado = at.id_empleado
         WHERE at.id_asignacion_turno = $1
         FOR UPDATE OF at`, [assignmentId],
      )).rows[0]
      if (!target) throw new NotFoundException()
      const actor = await this.access.requireBranch(db, subject, target.id_farmacia, ['jefe', 'supervisor'])
      if (actor.rol === 'jefe' && target.rol === 'jefe') throw new ForbiddenException()
      await db.query('DELETE FROM public.asignacion_turno WHERE id_asignacion_turno = $1', [assignmentId])
      return { id: assignmentId, eliminado: true }
    })
  }

  assignShift(subject: string, branch: number, empleadoSub: string, turnoId: number, fechaInicio: string, fechaFin: string | null) {
    if (fechaFin && fechaFin < fechaInicio) throw new BadRequestException()
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, subject, branch, ['jefe'])
      const target = (await db.query<{ id_empleado: number; nombre: string; rol: StaffRole }>(
        `SELECT s.id_empleado, i.nombre, s.rol
         FROM public.personal_sucursal s JOIN public.identidad_comercio i ON i.subject = s.subject
         WHERE s.subject = $1 AND s.id_farmacia = $2 AND s.rol = 'empleado' AND s.activo
         FOR SHARE OF s`, [empleadoSub, branch],
      )).rows[0]
      if (!target) throw new NotFoundException()
      const shift = (await db.query<{ id: number; nombre: string; horaInicio: string; horaFin: string }>(
        `SELECT id_turno AS id, COALESCE(nombre, 'Turno ' || id_turno) AS nombre,
          to_char(hora_inicio, 'HH24:MI') AS "horaInicio", to_char(hora_fin, 'HH24:MI') AS "horaFin"
         FROM public.turno WHERE id_turno = $1`, [turnoId],
      )).rows[0]
      if (!shift) throw new NotFoundException()

      // Cerrar cualquier turno anterior abierto que se solape con la nueva fecha de inicio
      await db.query(
        `UPDATE public.asignacion_turno
         SET fecha_fin = ($2::date - 1)
         WHERE id_empleado = $1 AND fecha_inicio < $2::date AND (fecha_fin IS NULL OR fecha_fin >= $2::date)`,
        [target.id_empleado, fechaInicio],
      )
      const existingSameDay = (await db.query<{ id_asignacion_turno: number }>(
        `SELECT id_asignacion_turno FROM public.asignacion_turno
         WHERE id_empleado = $1 AND fecha_inicio = $2::date
         ORDER BY id_asignacion_turno DESC LIMIT 1 FOR UPDATE`, [target.id_empleado, fechaInicio],
      )).rows[0]

      let id: number
      if (existingSameDay) {
        id = existingSameDay.id_asignacion_turno
        await db.query(
          'UPDATE public.asignacion_turno SET id_turno = $2, fecha_fin = $3::date WHERE id_asignacion_turno = $1',
          [id, turnoId, fechaFin],
        )
      } else {
        id = (await db.query<{ id: number }>(
          `INSERT INTO public.asignacion_turno (id_asignacion_turno, id_empleado, id_turno, fecha_inicio, fecha_fin)
           VALUES (nextval('public.comercio_identificador_seq'), $1, $2, $3::date, $4::date)
           RETURNING id_asignacion_turno AS id`,
          [target.id_empleado, turnoId, fechaInicio, fechaFin],
        )).rows[0].id
      }
      return {
        id,
        empleadoSub,
        empleadoNombre: target.nombre,
        empleadoRol: target.rol,
        turnoId: shift.id,
        turnoNombre: shift.nombre,
        horaInicio: shift.horaInicio,
        horaFin: shift.horaFin,
        fechaInicio,
        fechaFin,
      }
    })
  }

  setStaffActive(subject: string, branch: number, target: string, activo: boolean) {
    return this.database.transaction(async db => {
      const previous = (await db.query<{ rol: StaffRole; activo: boolean }>(
        'SELECT rol, activo FROM public.personal_sucursal WHERE subject = $1 AND id_farmacia = $2 FOR UPDATE',
        [target, branch],
      )).rows[0]
      if (!previous) throw new NotFoundException()
      await this.access.requireBranch(db, subject, branch, [approvingRole(previous.rol)])
      if (subject === target) throw new ForbiddenException()
      if (previous.activo === activo) throw new ConflictException()
      await db.query(
        `UPDATE public.personal_sucursal SET activo = $4, actualizado_en = clock_timestamp()
         WHERE subject = $1 AND id_farmacia = $2 AND rol = $3`,
        [target, branch, previous.rol, activo],
      )
      await this.logEvent(db, subject, target, branch, activo ? 'reactivada' : 'desactivada')
      return { sub: target, sucursal: branch, activo }
    })
  }

  deleteStaff(subject: string, branch: number, target: string) {
    return this.database.transaction(async db => {
      const previous = (await db.query<{ rol: StaffRole; id_empleado: number }>(
        'SELECT rol, id_empleado FROM public.personal_sucursal WHERE subject = $1 AND id_farmacia = $2 FOR UPDATE',
        [target, branch],
      )).rows[0]
      if (!previous) throw new NotFoundException()
      await this.access.requireBranch(db, subject, branch, [approvingRole(previous.rol)])
      if (subject === target) throw new ForbiddenException()

      await db.query('DELETE FROM public.asignacion_turno WHERE id_empleado = $1', [previous.id_empleado])
      await db.query('DELETE FROM public.personal_sucursal WHERE subject = $1 AND id_farmacia = $2', [target, branch])
      await db.query('DELETE FROM public.solicitud_personal WHERE subject = $1 AND id_farmacia = $2', [target, branch])

      const otherBranches = await db.query(
        `SELECT 1 WHERE EXISTS (SELECT 1 FROM public.personal_sucursal WHERE subject = $1)
           OR EXISTS (SELECT 1 FROM public.supervisor_departamento WHERE subject = $1)`,
        [target],
      )
      if (otherBranches.rowCount) {
        await this.logEvent(db, subject, target, branch, 'eliminada')
        return { sub: target, sucursal: branch, eliminado: true, historicoConservado: true }
      }

      const historyRefs = await db.query(
        `SELECT 1 WHERE EXISTS (SELECT 1 FROM public.venta WHERE id_empleado = $1)
           OR EXISTS (SELECT 1 FROM public.salario WHERE id_empleado = $1)
           OR EXISTS (SELECT 1 FROM public.pedido WHERE asignado = $2 OR cliente_sub = $2)
           OR EXISTS (SELECT 1 FROM public.venta_comercio WHERE empleado_sub = $2 OR cliente_sub = $2)
           OR EXISTS (SELECT 1 FROM public.movimiento_stock WHERE actor = $2)
           OR EXISTS (SELECT 1 FROM public.envio_stock WHERE enviado_por = $2 OR resuelto_por = $2)
           OR EXISTS (SELECT 1 FROM public.alta_producto_comercio WHERE actor = $2)
           OR EXISTS (SELECT 1 FROM public.personal_sucursal WHERE aprobado_por = $2)
           OR EXISTS (SELECT 1 FROM public.solicitud_personal WHERE resuelto_por = $2)`,
        [previous.id_empleado, target],
      )

      if (historyRefs.rowCount) {
        await db.query("UPDATE public.identidad_comercio SET tipo = 'solicitante' WHERE subject = $1 AND tipo = 'personal'", [target])
        await this.logEvent(db, subject, target, branch, 'eliminada')
        return { sub: target, sucursal: branch, eliminado: true, historicoConservado: true }
      }

      await db.query('DELETE FROM public.evento_personal WHERE actor = $1 OR objetivo = $1', [target])
      await db.query('DELETE FROM public.solicitud_personal WHERE subject = $1', [target])
      await db.query('DELETE FROM public.usuario WHERE id_empleado = $1', [previous.id_empleado])
      await db.query('DELETE FROM public.identidad_comercio WHERE subject = $1', [target])
      await db.query('DELETE FROM public.empleado WHERE id_empleado = $1', [previous.id_empleado])
      return { sub: target, sucursal: branch, eliminado: true, historicoConservado: false }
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
