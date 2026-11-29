import { ForbiddenException, Injectable } from '@nestjs/common'
import type { PoolClient } from 'pg'

export type StaffRole = 'jefe' | 'empleado'
export type CommerceRole = StaffRole | 'supervisor'

interface BranchAccess {
  id: number
  nombre: string
  departamento: string
  rol: CommerceRole
  empleadoId: number | null
}

const supervisorBranches = `
  SELECT f.id_farmacia AS id, f.nombre, d.nombre AS departamento,
    'supervisor' AS rol, NULL::int AS "empleadoId"
  FROM public.supervisor_departamento sp
  JOIN public.departamento d ON d.id_departamento = sp.id_departamento
  JOIN public.ciudad_departamento cd ON cd.id_departamento = d.id_departamento
  JOIN public.farmacia f ON f.id_ciudad = cd.id_ciudad
  WHERE sp.subject = $1`
const employeeBranches = `
  SELECT f.id_farmacia AS id, f.nombre, d.nombre AS departamento,
    s.rol AS rol, s.id_empleado AS "empleadoId"
  FROM public.personal_sucursal s
  JOIN public.farmacia f ON f.id_farmacia = s.id_farmacia
  JOIN public.empleado e ON e.id_empleado = s.id_empleado AND e.id_farmacia = s.id_farmacia
  JOIN public.ciudad_departamento cd ON cd.id_ciudad = f.id_ciudad
  JOIN public.departamento d ON d.id_departamento = cd.id_departamento
  WHERE s.subject = $1 AND s.activo`

@Injectable()
export class CommerceAccess {
  async branches(db: PoolClient, subject: string) {
    return (await db.query<BranchAccess>(
      supervisorBranches + ' UNION ALL ' + employeeBranches + ' ORDER BY id, rol', [subject],
    )).rows
  }

  async requireBranch(db: PoolClient, subject: string, branch: number, roles: readonly CommerceRole[]) {
    if (roles.includes('supervisor')) {
      const result = await db.query<BranchAccess>(
        supervisorBranches + ' AND f.id_farmacia = $2 FOR SHARE OF f', [subject, branch],
      )
      if (result.rows[0]) return result.rows[0]
    }
    const result = await db.query<BranchAccess>(
      employeeBranches + ' AND f.id_farmacia = $2 AND s.rol = ANY($3::text[]) FOR SHARE OF s, e, f', [subject, branch, roles],
    )
    if (!result.rows[0]) throw new ForbiddenException()
    return result.rows[0]
  }

  async requireClient(db: PoolClient, subject: string) {
    const result = await db.query<{ id_cliente: number }>(
      "SELECT id_cliente FROM public.identidad_comercio WHERE subject = $1 AND tipo = 'cliente' FOR SHARE", [subject],
    )
    if (!result.rows[0]) throw new ForbiddenException()
    return result.rows[0].id_cliente
  }
}
