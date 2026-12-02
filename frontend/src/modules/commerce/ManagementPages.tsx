import { useMemo, useState, type FormEvent } from 'react'
import { CheckCircle2, Clock3, FlaskConical, PackagePlus, Pencil, Pill, Plus, RotateCcw, Send, Trash2, XCircle } from 'lucide-react'
import { Button } from '../../shared/ui/Button'
import {
  dateLabel, money, query, roles, send, useAction, useOperationId, useResource,
  type AdminProduct, type AdminReferences, type AssignedShift, type BranchShiftsResponse,
  type Product, type Sale, type SalesHistory, type StaffApplication, type StaffBranch,
  type StaffMember, type StockMovement, type StockShipment,
} from './api'
import { ProductImagePicker } from './ProductImagePicker'
import { Message } from './shared'
import { Receipt } from './Receipt'

function todayBoliviaIso() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const year = parts.find(p => p.type === 'year')?.value ?? '2026'
  const month = parts.find(p => p.type === 'month')?.value ?? '01'
  const day = parts.find(p => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

const shipmentStatusLabel: Record<StockShipment['estado'], string> = {
  pendiente: 'Pendiente de recepción',
  recibido: 'Recibido en stock',
  rechazado: 'Rechazado',
}

export function AccessDesk({ branch, userId }: { branch: StaffBranch; userId: string }) {
  const applications = useResource<{ solicitudes: StaffApplication[] }>('/accesos/solicitudes', { scope: userId, poll: 10000 })
  const team = useResource<{ personal: StaffMember[] }>('/accesos/personal' + query({ sucursal: branch.id }), { scope: userId })
  const shifts = useResource<BranchShiftsResponse>('/accesos/turnos' + query({ sucursal: branch.id }), { scope: userId })
  const action = useAction()
  const shiftAction = useAction()
  const [status, setStatus] = useState('')
  const [staffActionTarget, setStaffActionTarget] = useState<{ member: StaffMember; mode: 'deactivate' | 'reactivate' | 'delete' } | null>(null)
  const [deletingShift, setDeletingShift] = useState<AssignedShift | null>(null)
  const pending = useMemo(
    () => applications.data?.solicitudes.filter(item => item.sucursal === branch.id && item.estado === 'pendiente'),
    [applications.data, branch.id],
  )
  const { activeEmployees, activeManagers, assignableEmployees } = useMemo(() => {
    let employees = 0
    let managers = 0
    const assignable: StaffMember[] = []
    for (const person of team.data?.personal ?? []) {
      if (!person.activo) continue
      if (person.rol === 'empleado') {
        employees++
        assignable.push(person)
      } else if (person.rol === 'jefe') {
        managers++
      }
    }
    return { activeEmployees: employees, activeManagers: managers, assignableEmployees: assignable }
  }, [team.data])

  function resolve(id: number, estado: 'aprobada' | 'rechazada') {
    void action.run(async () => {
      await send(`/accesos/solicitudes/${id}`, { estado }, 'PATCH')
      setStatus(estado === 'aprobada' ? 'Solicitud aprobada.' : 'Solicitud rechazada.')
      applications.refresh(); team.refresh(); shifts.refresh()
    })
  }

  function assignShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const fechaFinRaw = String(values.get('fechaFin') ?? '').trim()
    void shiftAction.run(async () => {
      const created = await send<{ empleadoNombre: string; turnoNombre: string; horaInicio: string; horaFin: string }>(
        '/accesos/turnos/asignar',
        {
          sucursal: branch.id,
          empleadoSub: String(values.get('empleadoSub') ?? ''),
          turnoId: Number(values.get('turnoId')),
          fechaInicio: String(values.get('fechaInicio') ?? ''),
          ...(fechaFinRaw ? { fechaFin: fechaFinRaw } : {}),
        },
      )
      setStatus(`Turno asignado: ${created.empleadoNombre} · ${created.turnoNombre} (${created.horaInicio} – ${created.horaFin}).`)
      form.reset()
      team.refresh()
      shifts.refresh()
    }, 'Revisa que la fecha de fin no sea anterior a la fecha de inicio y que el empleado siga activo.')
  }

  const defaultStartDate = useMemo(todayBoliviaIso, [])

  return <section aria-label="Personal y horarios">
    <header className="commerce-desk-heading"><div>
      <h2>Personal y horarios</h2>
      <p>{branch.rol === 'supervisor'
        ? 'Gestiona el acceso de jefes y supervisa los turnos asignados en esta sucursal.'
        : 'Aprueba empleados, administra accesos y asigna los horarios de entrada y salida de tu equipo.'}</p>
    </div></header>
    <div className="vf-ops-kpi-strip" aria-label="Resumen de personal y horarios">
      <div className="vf-ops-kpi-cell"><span>Solicitudes pendientes</span><strong className="numeric">{pending?.length ?? 0}</strong><small>Por aprobar en sucursal</small></div>
      <div className="vf-ops-kpi-cell"><span>Empleados activos</span><strong className="numeric">{activeEmployees}</strong><small>{branch.rol === 'supervisor' ? `${activeManagers} jefes activos` : 'Equipo operativo'}</small></div>
      <div className="vf-ops-kpi-cell"><span>Turnos vigentes</span><strong className="numeric">{(shifts.data?.asignaciones ?? []).filter(a => (a.estado ?? (a.vigente ? 'vigente' : 'programado')) === 'vigente').length}</strong><small>En curso hoy</small></div>
      <div className="vf-ops-kpi-cell"><span>Turnos programados</span><strong className="numeric">{(shifts.data?.asignaciones ?? []).filter(a => a.estado === 'programado').length}</strong><small>Próximas fechas</small></div>
    </div>
    {status && <Message type="success">{status}</Message>}
    {action.error && <Message type="error">{action.error}</Message>}
    <div className="commerce-desk-grid">
      <div className="commerce-panel">
        <h3>Solicitudes pendientes</h3>
        {applications.loading && <Message>Consultando solicitudes…</Message>}
        {applications.error && <Message type="error" retry={applications.refresh}>{applications.error}</Message>}
        {pending?.length === 0 && <Message>No hay solicitudes pendientes en esta sucursal.</Message>}
        <ul className="commerce-lines">
          {pending?.map(item => <li key={item.id}>
            <div><strong>{item.nombre}</strong><small>{item.correo}</small><small>{roles[item.rol]}</small></div>
            <div className="commerce-order-actions">
              <Button disabled={action.busy} onClick={() => resolve(item.id, 'aprobada')}>Aprobar</Button>
              <Button variant="secondary" disabled={action.busy} onClick={() => resolve(item.id, 'rechazada')}>Rechazar</Button>
            </div>
          </li>)}
        </ul>
      </div>
      <div className="commerce-panel">
        <h3>Personal de la sucursal</h3>
        {team.data && <p className="commerce-helper">{activeEmployees} empleados activos{branch.rol === 'supervisor' ? ` · ${activeManagers} jefes activos` : ''}</p>}
        {team.loading && <Message>Consultando personal…</Message>}
        {team.error && <Message type="error" retry={team.refresh}>{team.error}</Message>}
        {team.data?.personal.length === 0 && <Message>Aún no hay cuentas asignadas.</Message>}
        <ul className="commerce-lines">
          {team.data?.personal.map(person => {
            const canManage = person.sePuedeGestionar ?? person.sePuedeDesactivar
            return (
              <li key={person.sub}>
                <div>
                  <strong>{person.nombre}</strong>
                  <small>{roles[person.rol]} · {person.activo ? 'Activo' : 'Desactivado'}</small>
                  <small className="vf-shift-inline">
                    <Clock3 size={13} aria-hidden />
                    {person.turno
                      ? ` ${person.turno.nombre} (${person.turno.horaInicio} – ${person.turno.horaFin})`
                      : ' Sin turno asignado'}
                  </small>
                </div>
                {canManage && (
                  <div className="vf-inline-actions">
                    {person.activo ? (
                      <Button variant="ghost" disabled={action.busy} onClick={() => setStaffActionTarget({ member: person, mode: 'deactivate' })}>
                        Desactivar acceso
                      </Button>
                    ) : (
                      <Button variant="secondary" disabled={action.busy} onClick={() => setStaffActionTarget({ member: person, mode: 'reactivate' })}>
                        <RotateCcw size={14} aria-hidden /> Reactivar acceso
                      </Button>
                    )}
                    <Button variant="ghost" disabled={action.busy} onClick={() => setStaffActionTarget({ member: person, mode: 'delete' })}>
                      <Trash2 size={14} aria-hidden /> Eliminar cuenta
                    </Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {staffActionTarget && <div className="commerce-confirm">
          <p>
            {staffActionTarget.mode === 'deactivate' && <>¿Desactivar a <strong>{staffActionTarget.member.nombre}</strong> en esta sucursal?</>}
            {staffActionTarget.mode === 'reactivate' && <>¿Volver a habilitar el acceso de <strong>{staffActionTarget.member.nombre}</strong> en esta sucursal?</>}
            {staffActionTarget.mode === 'delete' && <>¿Eliminar completamente la cuenta y los turnos de <strong>{staffActionTarget.member.nombre}</strong>?</>}
          </p>
          <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            const { member, mode } = staffActionTarget
            if (mode === 'delete') {
              const res = await send<{ historicoConservado?: boolean }>(
                `/accesos/personal/${member.sub}` + query({ sucursal: branch.id }),
                undefined,
                'DELETE',
              )
              setStatus(
                res.historicoConservado
                  ? `Cuenta de ${member.nombre} eliminada del equipo (se conservaron las facturas históricas para auditoría).`
                  : `Cuenta de ${member.nombre} eliminada completamente de la base de datos.`,
              )
            } else {
              const nextActive = mode === 'reactivate'
              await send(`/accesos/personal/${member.sub}`, { sucursal: branch.id, activo: nextActive }, 'PATCH')
              setStatus(nextActive ? `Acceso de ${member.nombre} reactivado correctamente.` : `Acceso de ${member.nombre} desactivado.`)
            }
            setStaffActionTarget(null)
            team.refresh(); applications.refresh(); shifts.refresh()
          })}>
            {staffActionTarget.mode === 'delete' ? 'Confirmar eliminación' : 'Confirmar'}
          </Button>
          <Button variant="ghost" onClick={() => setStaffActionTarget(null)} disabled={action.busy}>Volver</Button>
        </div>}
      </div>
    </div>

    <section className="commerce-panel commerce-table-panel" aria-labelledby="shifts-section-title">
      <div className="commerce-section-head">
        <h3 id="shifts-section-title"><Clock3 size={19} aria-hidden /> Horarios y turnos del personal</h3>
        <span>Control de entrada y salida por turno</span>
      </div>
      {shifts.loading && <Message>Consultando turnos y asignaciones…</Message>}
      {shifts.error && <Message type="error" retry={shifts.refresh}>{shifts.error}</Message>}
      {!!shifts.data?.turnos.length && <div className="vf-shift-pills" aria-label="Turnos disponibles">
        {shifts.data.turnos.map(turno => (
          <span key={turno.id} className="vf-shift-pill">
            <strong>{turno.nombre}</strong>
            <span>{turno.horaInicio} – {turno.horaFin}</span>
          </span>
        ))}
      </div>}

      {branch.rol === 'jefe' && (
        <form className="commerce-form vf-shift-form" onSubmit={assignShift}>
          <div className="commerce-inline">
            <label>Empleado
              <select name="empleadoSub" defaultValue="" required disabled={!assignableEmployees.length || shiftAction.busy}>
                <option value="">Selecciona un empleado</option>
                {assignableEmployees.map(emp => <option key={emp.sub} value={emp.sub}>{emp.nombre}</option>)}
              </select>
            </label>
            <label>Turno (entrada – salida)
              <select name="turnoId" defaultValue="" required disabled={!shifts.data?.turnos.length || shiftAction.busy}>
                <option value="">Elige un turno</option>
                {shifts.data?.turnos.map(turno => (
                  <option key={turno.id} value={turno.id}>{turno.nombre} ({turno.horaInicio} – {turno.horaFin})</option>
                ))}
              </select>
            </label>
            <label>Desde
              <input name="fechaInicio" type="date" defaultValue={defaultStartDate} required disabled={shiftAction.busy} />
            </label>
            <label><span>Hasta <span className="commerce-helper">(opcional)</span></span>
              <input name="fechaFin" type="date" disabled={shiftAction.busy} />
            </label>
            <Button type="submit" disabled={shiftAction.busy || !assignableEmployees.length || !shifts.data?.turnos.length}>
              {shiftAction.busy ? 'Guardando…' : 'Asignar turno'}
            </Button>
          </div>
          {shiftAction.error && <Message type="error">{shiftAction.error}</Message>}
        </form>
      )}

      {shifts.data?.asignaciones.length === 0 && <Message>Todavía no hay turnos asignados en esta sucursal.</Message>}
      {deletingShift && (
        <div className="commerce-confirm">
          <p>
            ¿Eliminar el turno <strong>{deletingShift.turnoNombre}</strong> ({deletingShift.horaInicio} – {deletingShift.horaFin}) de{' '}
            <strong>{deletingShift.empleadoNombre}</strong>?
          </p>
          <Button
            variant="secondary"
            disabled={shiftAction.busy}
            onClick={() => void shiftAction.run(async () => {
              await send(`/accesos/turnos/${deletingShift.id}`, undefined, 'DELETE')
              setDeletingShift(null)
              setStatus('Turno eliminado correctamente.')
              shifts.refresh()
              team.refresh()
            })}
          >
            Confirmar eliminación
          </Button>
          <Button variant="ghost" disabled={shiftAction.busy} onClick={() => setDeletingShift(null)}>Volver</Button>
        </div>
      )}
      {!!shifts.data?.asignaciones.length && <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de turnos asignados">
        <table className="commerce-table">
          <thead>
            <tr>
              <th>Personal</th>
              {branch.rol === 'supervisor' && <th>Rol</th>}
              <th>Turno</th>
              <th>Entrada</th>
              <th>Salida</th>
              <th>Vigencia</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            {shifts.data.asignaciones.map(row => {
              const stateKey = row.estado ?? (row.vigente ? 'vigente' : 'programado')
              const stateLabel = stateKey === 'vigente' ? 'Vigente' : stateKey === 'programado' ? 'Programado' : 'Finalizado'
              const stateClass = stateKey === 'vigente'
                ? 'commerce-state--listo'
                : stateKey === 'programado'
                  ? 'vf-state-programado'
                  : 'vf-state-finalizado'
              const canDelete = branch.rol === 'supervisor' || (branch.rol === 'jefe' && row.empleadoRol === 'empleado')
              return (
                <tr key={row.id}>
                  <td><strong>{row.empleadoNombre}</strong></td>
                  {branch.rol === 'supervisor' && <td>{roles[row.empleadoRol]}</td>}
                  <td>{row.turnoNombre}</td>
                  <td className="numeric">{row.horaInicio}</td>
                  <td className="numeric">{row.horaFin}</td>
                  <td className="numeric">{row.fechaInicio}{row.fechaFin ? ` al ${row.fechaFin}` : ' en adelante'}</td>
                  <td><span className={`commerce-state ${stateClass}`}>{stateLabel}</span></td>
                  <td>
                    {canDelete && (
                      <Button
                        variant="ghost"
                        disabled={shiftAction.busy}
                        aria-label={`Eliminar turno de ${row.empleadoNombre}`}
                        onClick={() => setDeletingShift(row)}
                      >
                        <Trash2 size={15} aria-hidden /> Eliminar
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>}
    </section>
  </section>
}

export function StockDesk({ branch, userId }: { branch: StaffBranch; userId: string }) {
  const [offset, setOffset] = useState(0)
  const [rejectingId, setRejectingId] = useState<number | null>(null)
  const [cancelingShipment, setCancelingShipment] = useState<StockShipment | null>(null)
  const [editingProduct, setEditingProduct] = useState<AdminProduct | null>(null)
  const [editProdImage, setEditProdImage] = useState<string | null>(null)
  const [editingMed, setEditingMed] = useState<AdminProduct | null>(null)
  const [deletingProduct, setDeletingProduct] = useState<AdminProduct | null>(null)
  const [deleteBlockedProd, setDeleteBlockedProd] = useState<AdminProduct | null>(null)
  const [zeroingProduct, setZeroingProduct] = useState<Product | null>(null)
  const [adjustOp, setAdjustOp] = useState<'salida' | 'entrada'>('salida')

  // Estado de laboratorio e imagen en Nuevo producto y Medicamento
  const [newProdLabId, setNewProdLabId] = useState('')
  const [newProdImage, setNewProdImage] = useState<string | null>(null)
  const [medLabId, setMedLabId] = useState('')
  const [addingLabTarget, setAddingLabTarget] = useState<'newProd' | 'editMed' | null>(null)
  const [newLabName, setNewLabName] = useState('')
  const [newLabCountry, setNewLabCountry] = useState('')

  const movements = useResource<StockMovement[]>('/movimientos' + query({ farmacia: branch.id, offset }), { scope: userId })
  const shipments = useResource<StockShipment[]>('/stock/envios' + query({ farmacia: branch.id }), { scope: userId, poll: 10000 })
  const catalog = useResource<Product[]>('/catalogo' + query({ farmacia: branch.id }), { public: true })
  const categories = useResource<Array<{ id: number; nombre: string }>>(branch.rol === 'supervisor' ? '/categorias' : null, { scope: userId, public: true })
  const adminProducts = useResource<AdminProduct[]>(branch.rol === 'supervisor' ? '/admin/productos' + query({ farmacia: branch.id }) : null, { scope: userId })
  const adminRefs = useResource<AdminReferences>(branch.rol === 'supervisor' ? '/admin/referencias' + query({ farmacia: branch.id }) : null, { scope: userId })
  const adjustment = useAction()
  const shipmentAction = useAction()
  const resolveAction = useAction()
  const newProduct = useAction()
  const productEditAction = useAction()
  const productDeleteAction = useAction()
  const medEditAction = useAction()
  const labAction = useAction()
  const adjustmentKey = useOperationId()
  const shipmentKey = useOperationId()
  const productKey = useOperationId()
  const zeroKey = useOperationId()
  const [status, setStatus] = useState('')

  const pendingShipments = useMemo(
    () => (shipments.data ?? []).filter(item => item.estado === 'pendiente'),
    [shipments.data],
  )
  const resolvedShipments = useMemo(
    () => (shipments.data ?? []).filter(item => item.estado !== 'pendiente'),
    [shipments.data],
  )
  const stockedItems = useMemo(
    () => (catalog.data ?? []).filter(item => item.disponible > 0),
    [catalog.data],
  )

  function saveNewLab() {
    const nombre = newLabName.trim()
    if (!nombre) return
    const target = addingLabTarget
    void labAction.run(async () => {
      const created = await send<{ id: number; nombre: string }>('/admin/laboratorios', {
        farmacia: branch.id,
        nombre,
        paisOrigen: newLabCountry.trim() || null,
      })
      setNewLabName('')
      setNewLabCountry('')
      setAddingLabTarget(null)
      if (target === 'newProd') setNewProdLabId(String(created.id))
      if (target === 'editMed') setMedLabId(String(created.id))
      adminRefs.refresh()
      setStatus(`Laboratorio "${created.nombre}" guardado y disponible en la lista.`)
    }, 'Ya existe un laboratorio con ese nombre o los datos son inválidos.')
  }

  function sendShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const fechaVencimiento = String(values.get('fechaVencimiento') ?? '').trim() || null
    const codigoLote = String(values.get('codigoLote') ?? '').trim() || null
    const body = {
      farmacia: branch.id,
      codigo: Number(values.get('codigo')),
      cantidad: Number(values.get('cantidad')),
      motivo: String(values.get('motivo') ?? '').trim(),
      ...(fechaVencimiento ? { fechaVencimiento } : {}),
      ...(codigoLote ? { codigoLote } : {}),
    }
    void shipmentAction.run(async () => {
      const created = await send<StockShipment>('/stock/envios', { ...body, operacionId: shipmentKey.idFor(body) })
      shipmentKey.finish()
      form.reset()
      shipments.refresh()
      setStatus(`Envío #${created.id} creado (${created.productoNombre} · +${created.cantidad} u.${created.fechaVencimiento ? ` · vence ${created.fechaVencimiento}` : ''}). Quedó pendiente de confirmación del jefe de sucursal.`)
    }, 'No se pudo registrar el envío de stock. Revisa los datos e intenta de nuevo.')
  }

  function resolveShipment(id: number, estado: 'recibido' | 'rechazado', observacion?: string) {
    void resolveAction.run(async () => {
      const updated = await send<StockShipment>(
        `/stock/envios/${id}`,
        { estado, ...(observacion ? { observacion } : {}) },
        'PATCH',
      )
      setRejectingId(null)
      shipments.refresh()
      movements.refresh()
      catalog.refresh()
      setStatus(
        estado === 'recibido'
          ? `Recepción confirmada: envío #${updated.id} (+${updated.cantidad} u. de ${updated.productoNombre}) acreditado al stock.`
          : `Envío #${updated.id} marcado como rechazado.`,
      )
    }, 'Este envío ya fue resuelto anteriormente. La lista se actualizó.')
  }

  function cancelPendingShipment(shipment: StockShipment) {
    void shipmentAction.run(async () => {
      await send(`/stock/envios/${shipment.id}`, undefined, 'DELETE')
      setCancelingShipment(null)
      shipments.refresh()
      setStatus(`Envío pendiente #${shipment.id} cancelado y eliminado.`)
    }, 'El envío ya fue confirmado o rechazado por el jefe y no puede cancelarse.')
  }

  function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const isEntry = values.get('operacion') === 'entrada'
    const fechaVencimiento = isEntry ? (String(values.get('fechaVencimiento') ?? '').trim() || null) : null
    const codigoLote = isEntry ? (String(values.get('codigoLote') ?? '').trim() || null) : null
    const body = {
      farmacia: branch.id,
      codigo: Number(values.get('codigo')),
      cantidad: Number(values.get('cantidad')) * (isEntry ? 1 : -1),
      motivo: String(values.get('motivo') ?? '').trim(),
      ...(fechaVencimiento ? { fechaVencimiento } : {}),
      ...(codigoLote ? { codigoLote } : {}),
    }
    void adjustment.run(async () => {
      await send('/stock', { ...body, operacionId: adjustmentKey.idFor(body) })
      adjustmentKey.finish()
      form.reset()
      setAdjustOp('salida')
      movements.refresh()
      catalog.refresh()
      setStatus('Movimiento de stock registrado.')
    }, 'El ajuste dejaría menos unidades que las reservadas o supera los límites permitidos.')
  }

  function zeroOutStock(codigo: number, nombre: string, disponible: number, motivo: string) {
    const body = {
      farmacia: branch.id,
      codigo,
      cantidad: -disponible,
      motivo: motivo.trim() || 'Retiro por error de ingreso en stock',
    }
    void adjustment.run(async () => {
      await send('/stock', { ...body, operacionId: zeroKey.idFor(body) })
      zeroKey.finish()
      setZeroingProduct(null)
      setDeleteBlockedProd(null)
      movements.refresh()
      catalog.refresh()
      adminProducts.refresh()
      setStatus(`Stock de ${nombre} (#${codigo}) llevado a 0 en esta sucursal.`)
    }, 'No se pudo llevar el stock a 0 porque hay unidades reservadas en pedidos activos.')
  }

  function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const accionTerapeutica = String(values.get('accionTerapeutica') ?? '').trim() || null
    const laboratorioId = newProdLabId ? Number(newProdLabId) : null
    const body = {
      farmacia: branch.id,
      categoria: Number(values.get('categoria')),
      nombre: String(values.get('nombre') ?? '').trim(),
      presentacion: String(values.get('presentacion') ?? '').trim(),
      precioCentavos: Math.round(Number(values.get('precio')) * 100),
      ...(laboratorioId ? { laboratorioId } : {}),
      ...(accionTerapeutica ? { accionTerapeutica } : {}),
      ...(newProdImage ? { imagenUrl: newProdImage } : {}),
    }
    void newProduct.run(async () => {
      const product = await send<{ codigo: number; nombre: string }>('/productos', { ...body, operacionId: productKey.idFor(body) })
      productKey.finish()
      form.reset()
      setNewProdLabId('')
      setNewProdImage(null)
      setAddingLabTarget(null)
      catalog.refresh()
      adminProducts.refresh()
      setStatus(`${product.nombre} · código ${product.codigo}. Ya puedes enviar unidades a la sucursal.`)
    }, 'Revisa los datos del producto, categoría o imagen e intenta nuevamente.')
  }

  function saveProductEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingProduct) return
    const values = new FormData(event.currentTarget)
    const precioCompraRaw = String(values.get('precioCompra') ?? '').trim()
    void productEditAction.run(async () => {
      await send(`/admin/productos/${editingProduct.codigo}`, {
        farmacia: branch.id,
        nombre: String(values.get('nombre') ?? '').trim(),
        presentacion: String(values.get('presentacion') ?? '').trim(),
        categoriaId: Number(values.get('categoriaId')),
        precioVentaCentavos: Math.round(Number(values.get('precioVenta')) * 100),
        precioCompraCentavos: precioCompraRaw ? Math.round(Number(precioCompraRaw) * 100) : null,
        descripcion: String(values.get('descripcion') ?? '').trim() || null,
        imagenUrl: editProdImage,
      }, 'PATCH')
      setEditingProduct(null)
      setEditProdImage(null)
      adminProducts.refresh()
      catalog.refresh()
      setStatus(`Producto #${editingProduct.codigo} actualizado (si cambió el precio, quedó registrado en bitacora_precio).`)
    }, 'No se pudo actualizar el producto. Verifica que el precio de venta sea mayor a 0.')
  }

  function confirmDeleteProduct(prod: AdminProduct) {
    void productDeleteAction.run(async () => {
      try {
        await send(`/admin/productos/${prod.codigo}` + query({ farmacia: branch.id }), undefined, 'DELETE')
        setDeletingProduct(null)
        setDeleteBlockedProd(null)
        adminProducts.refresh()
        catalog.refresh()
        shipments.refresh()
        setStatus(`Producto #${prod.codigo} (${prod.nombre}) eliminado correctamente.`)
      } catch (failure) {
        setDeletingProduct(null)
        if (prod.stock > 0) setDeleteBlockedProd(prod)
        throw failure
      }
    }, 'Este producto ya tiene ventas o pedidos registrados; no puede eliminarse, pero puedes vaciar su stock a 0.')
  }

  function saveMedication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingMed) return
    const values = new FormData(event.currentTarget)
    void medEditAction.run(async () => {
      await send(`/admin/medicamentos/${editingMed.codigo}`, {
        farmacia: branch.id,
        laboratorioId: Number(medLabId || values.get('laboratorioId')),
        accionTerapeutica: String(values.get('accionTerapeutica') ?? '').trim() || null,
      }, 'PUT')
      setEditingMed(null)
      setAddingLabTarget(null)
      adminProducts.refresh()
      setStatus(`Ficha de medicamento guardada para ${editingMed.nombre}.`)
    })
  }

  return <section aria-label="Stock y catálogo">
    <header className="commerce-desk-heading">
      <div>
        <h2>Stock y catálogo</h2>
        <p>{branch.rol === 'supervisor'
          ? 'Envía reposiciones pendientes a la sucursal, da de alta nuevos productos y audita movimientos.'
          : 'Confirma la recepción física de los envíos del supervisor y registra ajustes justificados de inventario.'}</p>
      </div>
      <Button variant="secondary" onClick={() => { shipments.refresh(); movements.refresh(); catalog.refresh() }}>Actualizar</Button>
    </header>
    <div className="vf-ops-kpi-strip" aria-label="Resumen de stock y envíos">
      <div className="vf-ops-kpi-cell"><span>Envíos pendientes</span><strong className="numeric">{pendingShipments.length}</strong><small>Esperando recepción</small></div>
      <div className="vf-ops-kpi-cell"><span>Envíos resueltos</span><strong className="numeric">{resolvedShipments.length}</strong><small>Recibidos o rechazados</small></div>
      <div className="vf-ops-kpi-cell"><span>Productos activos</span><strong className="numeric">{catalog.data?.length ?? 0}</strong><small>En catálogo de sucursal</small></div>
      <div className="vf-ops-kpi-cell"><span>Movimientos</span><strong className="numeric">{movements.data?.length ?? 0}</strong><small>Página actual</small></div>
    </div>
    {status && <Message type="success">{status}</Message>}

    {branch.rol === 'jefe' && (
      <section className="commerce-panel vf-pending-shipments" aria-labelledby="pending-shipments-title">
        <div className="commerce-section-head">
          <h3 id="pending-shipments-title">
            <PackagePlus size={19} aria-hidden /> Envíos pendientes de recepción
            {pendingShipments.length > 0 && <span className="vf-count-badge">{pendingShipments.length}</span>}
          </h3>
          <span>El stock se suma recién cuando confirmas la recepción física</span>
        </div>
        {shipments.loading && <Message>Consultando envíos pendientes…</Message>}
        {shipments.error && <Message type="error" retry={shipments.refresh}>{shipments.error}</Message>}
        {resolveAction.error && <Message type="error">{resolveAction.error}</Message>}
        {!shipments.loading && pendingShipments.length === 0 && (
          <Message>No tienes envíos de reposición pendientes de confirmar en esta sucursal.</Message>
        )}
        {pendingShipments.length > 0 && (
          <ul className="commerce-lines vf-shipment-list">
            {pendingShipments.map(item => (
              <li key={item.id} className="vf-shipment-item">
                <div className="vf-shipment-info">
                  <strong>Envío #{item.id} · {item.productoNombre} ({item.codigo})</strong>
                  <small>
                    Cantidad: <strong>+{item.cantidad} unidades</strong>
                    {item.presentacion ? ` · ${item.presentacion}` : ''}
                    {item.fechaVencimiento ? ` · Vence: ${item.fechaVencimiento}` : ''}
                    {item.codigoLote ? ` · Lote: ${item.codigoLote}` : ''} · Motivo: {item.motivo}
                  </small>
                  <small>Enviado por {item.enviadoPorNombre ?? 'Supervisor'} · {dateLabel(item.fechaEnvio)}</small>
                </div>
                {rejectingId === item.id ? (
                  <form className="commerce-form commerce-confirm vf-shipment-reject" onSubmit={event => {
                    event.preventDefault()
                    const obs = String(new FormData(event.currentTarget).get('observacion') ?? '').trim()
                    resolveShipment(item.id, 'rechazado', obs)
                  }}>
                    <label>Motivo del rechazo / novedad
                      <input name="observacion" minLength={3} maxLength={200} required placeholder="Ej. Lote dañado o cantidad incompleta" />
                    </label>
                    <div className="commerce-order-actions">
                      <Button type="submit" variant="secondary" disabled={resolveAction.busy}>Confirmar rechazo</Button>
                      <Button type="button" variant="ghost" disabled={resolveAction.busy} onClick={() => setRejectingId(null)}>Volver</Button>
                    </div>
                  </form>
                ) : (
                  <div className="commerce-order-actions">
                    <Button disabled={resolveAction.busy} onClick={() => resolveShipment(item.id, 'recibido')}>
                      <CheckCircle2 size={16} aria-hidden /> Confirmar recepción
                    </Button>
                    <Button variant="ghost" disabled={resolveAction.busy} onClick={() => setRejectingId(item.id)}>
                      <XCircle size={16} aria-hidden /> Rechazar
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    )}

    <div className="commerce-desk-grid">
      {branch.rol === 'supervisor' ? (
        <>
          <div className="commerce-panel">
            <h3><Send size={18} aria-hidden /> Enviar stock a sucursal</h3>
            <p className="commerce-helper" style={{ marginBottom: 12 }}>
              Se crea como envío pendiente hasta que el jefe de la sucursal confirme la recepción física.
            </p>
            <form onSubmit={sendShipment} className="commerce-form">
              <label>Producto
                <select name="codigo" defaultValue="" required>
                  <option value="">Selecciona un producto</option>
                  {catalog.data?.map(item => (
                    <option key={item.codigo} value={item.codigo}>
                      {item.nombre} (#{item.codigo}) · {item.disponible} disp.
                    </option>
                  ))}
                </select>
              </label>
              <div className="commerce-inline">
                <label>Unidades a enviar<input name="cantidad" type="number" min={1} max={100000} step={1} required /></label>
                <label>Fecha de vencimiento <span className="commerce-helper">(lote)</span><input name="fechaVencimiento" type="date" /></label>
              </div>
              <div className="commerce-inline">
                <label>Código de lote <span className="commerce-helper">(opcional)</span><input name="codigoLote" maxLength={50} placeholder="Ej. LOT-2026-A" /></label>
                <label>Motivo / referencia de despacho<input name="motivo" minLength={3} maxLength={200} placeholder="Ej. Reposición semanal almacén central" required /></label>
              </div>
              {shipmentAction.error && <Message type="error">{shipmentAction.error}</Message>}
              <Button type="submit" disabled={shipmentAction.busy || !catalog.data?.length}>
                {shipmentAction.busy ? 'Enviando…' : 'Enviar reposición'}
              </Button>
            </form>
          </div>
          <div className="commerce-panel">
            <h3>Nuevo producto</h3>
            <form onSubmit={createProduct} className="commerce-form">
              <div className="commerce-inline">
                <label>Nombre del producto<input name="nombre" required maxLength={90} /></label>
                <label>Presentación<input name="presentacion" required maxLength={100} placeholder="Ej. Caja, Frasco, Tubo" /></label>
              </div>
              <div className="commerce-inline">
                <label>Categoría<select name="categoria" defaultValue="" required><option value="">Elige categoría</option>
                  {categories.data?.map(item => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                </select></label>
                <label>Precio (Bs)<input name="precio" type="number" min={0.01} step={0.01} required /></label>
              </div>
              <div className="commerce-inline">
                <label>Laboratorio <span className="commerce-helper">(lista guardada)</span>
                  <select name="laboratorioId" value={newProdLabId} onChange={e => setNewProdLabId(e.target.value)}>
                    <option value="">Sin laboratorio / No aplica</option>
                    {adminRefs.data?.laboratorios.map(lab => <option key={lab.id} value={lab.id}>{lab.nombre}</option>)}
                  </select>
                </label>
                <label>Acción terapéutica <span className="commerce-helper">(opcional)</span>
                  <input name="accionTerapeutica" maxLength={100} placeholder="Ej. Analgésico y antipirético" />
                </label>
              </div>
              <div className="vf-lab-quick-row">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setAddingLabTarget(prev => prev === 'newProd' ? null : 'newProd')}
                >
                  <FlaskConical size={15} aria-hidden /> {addingLabTarget === 'newProd' ? 'Ocultar nuevo laboratorio' : '+ Nuevo laboratorio'}
                </Button>
              </div>
              {addingLabTarget === 'newProd' && (
                <div className="vf-lab-inline-box">
                  <div className="commerce-inline">
                    <label>Nombre del laboratorio<input value={newLabName} onChange={e => setNewLabName(e.target.value)} maxLength={100} placeholder="Ej. Laboratorios Bagó" /></label>
                    <label>País de origen <span className="commerce-helper">(opcional)</span><input value={newLabCountry} onChange={e => setNewLabCountry(e.target.value)} maxLength={50} placeholder="Ej. Bolivia" /></label>
                  </div>
                  {labAction.error && <Message type="error">{labAction.error}</Message>}
                  <div className="commerce-order-actions">
                    <Button type="button" variant="secondary" disabled={labAction.busy || !newLabName.trim()} onClick={saveNewLab}>
                      <Plus size={14} aria-hidden /> {labAction.busy ? 'Guardando…' : 'Guardar laboratorio'}
                    </Button>
                    <Button type="button" variant="ghost" disabled={labAction.busy} onClick={() => setAddingLabTarget(null)}>Cancelar</Button>
                  </div>
                </div>
              )}
              <ProductImagePicker value={newProdImage} onChange={setNewProdImage} disabled={newProduct.busy} />
              {categories.error && <Message type="error" retry={categories.refresh}>{categories.error}</Message>}
              {newProduct.error && <Message type="error">{newProduct.error}</Message>}
              <Button type="submit" disabled={newProduct.busy || !categories.data?.length}>Guardar producto</Button>
            </form>
          </div>
        </>
      ) : (
        <>
          <div className="commerce-panel">
            <h3>Ajuste manual de inventario</h3>
            <p className="commerce-helper" style={{ marginBottom: 12 }}>
              Registra salidas por merma, vencimiento o correcciones justificadas de conteo físico.
            </p>
            <form onSubmit={adjust} className="commerce-form">
              <label>Producto
                <select name="codigo" defaultValue="" required>
                  <option value="">Selecciona un producto</option>
                  {catalog.data?.map(item => (
                    <option key={item.codigo} value={item.codigo}>
                      {item.nombre} (#{item.codigo}) · {item.disponible} disp.
                    </option>
                  ))}
                </select>
              </label>
              <div className="commerce-inline">
                <label>Tipo de ajuste
                  <select name="operacion" value={adjustOp} onChange={e => setAdjustOp(e.target.value === 'entrada' ? 'entrada' : 'salida')}>
                    <option value="salida">Salida / Merma</option>
                    <option value="entrada">Entrada / Corrección</option>
                  </select>
                </label>
                <label>Unidades<input name="cantidad" type="number" min={1} step={1} max={10000} required /></label>
              </div>
              {adjustOp === 'entrada' && (
                <div className="commerce-inline">
                  <label>Fecha de vencimiento <span className="commerce-helper">(lote)</span><input name="fechaVencimiento" type="date" /></label>
                  <label>Código de lote <span className="commerce-helper">(opcional)</span><input name="codigoLote" maxLength={50} placeholder="Ej. LOT-2026-B" /></label>
                </div>
              )}
              <label>Motivo<input name="motivo" minLength={3} maxLength={200} required /></label>
              {adjustment.error && <Message type="error">{adjustment.error}</Message>}
              <Button type="submit" disabled={adjustment.busy || !catalog.data?.length}>Registrar ajuste</Button>
            </form>
          </div>
          <div className="commerce-panel">
            <h3>Historial de envíos resueltos</h3>
            {resolvedShipments.length === 0 && <Message>Aún no hay envíos recibidos o rechazados en esta sucursal.</Message>}
            {resolvedShipments.length > 0 && (
              <ul className="commerce-lines">
                {resolvedShipments.slice(0, 12).map(item => (
                  <li key={item.id}>
                    <div>
                      <strong>Envío #{item.id} · {item.productoNombre} (+{item.cantidad})</strong>
                      <small>{item.motivo}{item.fechaVencimiento ? ` · Vence ${item.fechaVencimiento}` : ''}{item.observacion ? ` · Obs: ${item.observacion}` : ''}</small>
                      <small>{item.fechaResolucion ? dateLabel(item.fechaResolucion) : dateLabel(item.fechaEnvio)}</small>
                    </div>
                    <span className={`commerce-state ${item.estado === 'recibido' ? 'commerce-state--listo' : 'commerce-state--cancelado'}`}>
                      {shipmentStatusLabel[item.estado]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>

    {branch.rol === 'jefe' && (
      <section className="commerce-panel commerce-table-panel" aria-labelledby="jefe-stocked-title">
        <div className="commerce-section-head">
          <h3 id="jefe-stocked-title">Existencias activas en sucursal</h3>
          <span>Si ingresaste un medicamento por error, puedes retirar su stock a 0 dejando constancia</span>
        </div>
        {zeroingProduct && (
          <form
            className="commerce-form commerce-confirm"
            onSubmit={event => {
              event.preventDefault()
              const motivo = String(new FormData(event.currentTarget).get('motivo') ?? '').trim()
              zeroOutStock(zeroingProduct.codigo, zeroingProduct.nombre, zeroingProduct.disponible, motivo)
            }}
          >
            <p>
              ¿Retirar del stock las <strong>{zeroingProduct.disponible} unidades</strong> de <strong>{zeroingProduct.nombre} (#{zeroingProduct.codigo})</strong> y dejarlo en 0?
            </p>
            <label>Motivo de corrección
              <input name="motivo" minLength={3} maxLength={200} defaultValue="Error de ingreso en stock" required />
            </label>
            <div className="commerce-order-actions">
              <Button type="submit" variant="secondary" disabled={adjustment.busy}>Confirmar retiro a 0</Button>
              <Button type="button" variant="ghost" disabled={adjustment.busy} onClick={() => setZeroingProduct(null)}>Volver</Button>
            </div>
          </form>
        )}
        {stockedItems.length === 0 && <Message>No hay productos con stock mayor a 0 en esta sucursal.</Message>}
        {stockedItems.length > 0 && (
          <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de existencias en sucursal">
            <table className="commerce-table">
              <thead>
                <tr><th>Cód.</th><th>Producto</th><th>Precio</th><th>Stock</th><th>Vencimiento</th><th>Acción</th></tr>
              </thead>
              <tbody>
                {stockedItems.map(item => (
                  <tr key={item.codigo}>
                    <th scope="row" className="numeric">#{item.codigo}</th>
                    <td><strong>{item.nombre}</strong>{item.presentacion && <small className="muted"> · {item.presentacion}</small>}</td>
                    <td className="numeric">{money(item.precioCentavos)}</td>
                    <td className="numeric"><strong>{item.disponible}</strong></td>
                    <td className="numeric">{item.fechaVencimiento ?? <span className="muted">—</span>}</td>
                    <td>
                      <Button variant="ghost" disabled={adjustment.busy} onClick={() => setZeroingProduct(item)}>
                        <Trash2 size={14} aria-hidden /> Quitar de stock
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    )}

    {branch.rol === 'supervisor' && (
      <section className="commerce-panel commerce-table-panel" aria-labelledby="catalog-admin-title">
        <div className="commerce-section-head">
          <h3 id="catalog-admin-title"><Pill size={18} aria-hidden /> Catálogo, precios y medicamentos</h3>
          <span>Editar precio actualiza la tienda y dispara la bitácora de precios</span>
        </div>

        {editingProduct && (
          <form className="commerce-form vf-shift-form" onSubmit={saveProductEdit} key={editingProduct.codigo}>
            <h4>Editando producto #{editingProduct.codigo} · {editingProduct.nombre}</h4>
            <div className="commerce-inline">
              <label>Nombre<input name="nombre" defaultValue={editingProduct.nombre} maxLength={100} required /></label>
              <label>Presentación<input name="presentacion" defaultValue={editingProduct.presentacion ?? ''} maxLength={100} required /></label>
              <label>Categoría
                <select name="categoriaId" defaultValue={editingProduct.categoriaId ?? ''} required>
                  <option value="">Elige categoría</option>
                  {categories.data?.map(item => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                </select>
              </label>
            </div>
            <div className="commerce-inline">
              <label>Precio de compra (Bs)<input name="precioCompra" type="number" min={0} step={0.01} defaultValue={editingProduct.precioCompraCentavos != null ? (editingProduct.precioCompraCentavos / 100).toFixed(2) : ''} /></label>
              <label>Precio de venta (Bs)<input name="precioVenta" type="number" min={0.01} step={0.01} defaultValue={(editingProduct.precioVentaCentavos / 100).toFixed(2)} required /></label>
              <label>Descripción<input name="descripcion" defaultValue={editingProduct.descripcion ?? ''} maxLength={200} /></label>
            </div>
            <ProductImagePicker value={editProdImage} onChange={setEditProdImage} disabled={productEditAction.busy} />
            {productEditAction.error && <Message type="error">{productEditAction.error}</Message>}
            <div className="commerce-order-actions">
              <Button type="submit" disabled={productEditAction.busy}>{productEditAction.busy ? 'Guardando…' : 'Guardar cambios'}</Button>
              <Button type="button" variant="ghost" disabled={productEditAction.busy} onClick={() => { setEditingProduct(null); setEditProdImage(null) }}>Cancelar</Button>
            </div>
          </form>
        )}

        {editingMed && (
          <form className="commerce-form vf-shift-form" onSubmit={saveMedication} key={editingMed.codigo}>
            <h4>Especialización medicamento · #{editingMed.codigo} {editingMed.nombre}</h4>
            <div className="commerce-inline">
              <label>Laboratorio
                <select name="laboratorioId" value={medLabId} onChange={e => setMedLabId(e.target.value)} required>
                  <option value="">Selecciona laboratorio</option>
                  {adminRefs.data?.laboratorios.map(lab => <option key={lab.id} value={lab.id}>{lab.nombre}</option>)}
                </select>
              </label>
              <label>Acción terapéutica
                <input name="accionTerapeutica" maxLength={100} defaultValue={editingMed.medicamento?.accionTerapeutica ?? ''} placeholder="Ej. Analgésico / Antipirético" />
              </label>
            </div>
            <div className="vf-lab-quick-row">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAddingLabTarget(prev => prev === 'editMed' ? null : 'editMed')}
              >
                <FlaskConical size={15} aria-hidden /> {addingLabTarget === 'editMed' ? 'Ocultar nuevo laboratorio' : '+ Nuevo laboratorio'}
              </Button>
            </div>
            {addingLabTarget === 'editMed' && (
              <div className="vf-lab-inline-box">
                <div className="commerce-inline">
                  <label>Nombre del laboratorio<input value={newLabName} onChange={e => setNewLabName(e.target.value)} maxLength={100} placeholder="Ej. Laboratorios IFA" /></label>
                  <label>País de origen <span className="commerce-helper">(opcional)</span><input value={newLabCountry} onChange={e => setNewLabCountry(e.target.value)} maxLength={50} /></label>
                </div>
                {labAction.error && <Message type="error">{labAction.error}</Message>}
                <div className="commerce-order-actions">
                  <Button type="button" variant="secondary" disabled={labAction.busy || !newLabName.trim()} onClick={saveNewLab}>
                    <Plus size={14} aria-hidden /> {labAction.busy ? 'Guardando…' : 'Guardar laboratorio'}
                  </Button>
                  <Button type="button" variant="ghost" disabled={labAction.busy} onClick={() => setAddingLabTarget(null)}>Cancelar</Button>
                </div>
              </div>
            )}
            {medEditAction.error && <Message type="error">{medEditAction.error}</Message>}
            <div className="commerce-order-actions">
              <Button type="submit" disabled={medEditAction.busy}>{medEditAction.busy ? 'Guardando…' : 'Guardar medicamento'}</Button>
              {editingMed.medicamento && (
                <Button type="button" variant="secondary" disabled={medEditAction.busy} onClick={() => void medEditAction.run(async () => {
                  await send(`/admin/medicamentos/${editingMed.codigo}` + query({ farmacia: branch.id }), undefined, 'DELETE')
                  setEditingMed(null)
                  adminProducts.refresh()
                  setStatus(`Especialización medicamento retirada de #${editingMed.codigo}.`)
                })}>Quitar ficha</Button>
              )}
              <Button type="button" variant="ghost" disabled={medEditAction.busy} onClick={() => { setEditingMed(null); setAddingLabTarget(null) }}>Cancelar</Button>
            </div>
          </form>
        )}

        {deletingProduct && (
          <div className="commerce-confirm">
            <p>¿Eliminar el producto <strong>#{deletingProduct.codigo} {deletingProduct.nombre}</strong> del catálogo y su stock?</p>
            <Button variant="secondary" disabled={productDeleteAction.busy} onClick={() => confirmDeleteProduct(deletingProduct)}>
              Confirmar eliminación
            </Button>
            <Button variant="ghost" disabled={productDeleteAction.busy} onClick={() => setDeletingProduct(null)}>Volver</Button>
          </div>
        )}
        {productDeleteAction.error && (
          <div className="commerce-confirm">
            <Message type="error">{productDeleteAction.error}</Message>
            {deleteBlockedProd && deleteBlockedProd.stock > 0 && (
              <Button
                variant="secondary"
                disabled={adjustment.busy}
                onClick={() => zeroOutStock(deleteBlockedProd.codigo, deleteBlockedProd.nombre, deleteBlockedProd.stock, 'Retiro por error de ingreso en stock')}
              >
                Vaciar stock de #{deleteBlockedProd.codigo} a 0 en esta sucursal
              </Button>
            )}
          </div>
        )}

        {adminProducts.loading && <Message>Cargando catálogo…</Message>}
        {adminProducts.error && <Message type="error" retry={adminProducts.refresh}>{adminProducts.error}</Message>}
        {!!adminProducts.data?.length && (
          <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de catálogo y medicamentos">
            <table className="commerce-table">
              <thead>
                <tr><th>Cód.</th><th>Producto</th><th>Categoría</th><th>Precio venta</th><th>Stock</th><th>Vencimiento</th><th>Medicamento</th><th>Acciones</th></tr>
              </thead>
              <tbody>
                {adminProducts.data.map(prod => (
                  <tr key={prod.codigo}>
                    <th scope="row" className="numeric">#{prod.codigo}</th>
                    <td>
                      <div className="vf-prod-row-cell">
                        {prod.imagenUrl && <img className="vf-prod-thumb" src={prod.imagenUrl} alt="" />}
                        <span><strong>{prod.nombre}</strong>{prod.presentacion && <small className="muted"> · {prod.presentacion}</small>}</span>
                      </div>
                    </td>
                    <td>{prod.categoriaNombre ?? 'Sin categoría'}</td>
                    <td className="numeric"><strong>{money(prod.precioVentaCentavos)}</strong></td>
                    <td className="numeric">{prod.stock}</td>
                    <td className="numeric">{prod.loteVencimiento ?? prod.medicamento?.fechaVencimiento ?? <span className="muted">—</span>}</td>
                    <td>
                      {prod.medicamento
                        ? <span className="vf-med-tag">{prod.medicamento.laboratorioNombre ?? 'Lab.'}{prod.medicamento.accionTerapeutica ? ` · ${prod.medicamento.accionTerapeutica}` : ''}</span>
                        : <span className="muted">No aplica</span>}
                    </td>
                    <td>
                      <div className="vf-inline-actions">
                        <Button variant="ghost" onClick={() => { setEditingMed(null); setDeletingProduct(null); setEditingProduct(prod); setEditProdImage(prod.imagenUrl ?? null) }}><Pencil size={14} aria-hidden /> Precio</Button>
                        <Button variant="ghost" onClick={() => { setEditingProduct(null); setDeletingProduct(null); setEditingMed(prod); setMedLabId(prod.medicamento?.laboratorioId ? String(prod.medicamento.laboratorioId) : '') }}><Pill size={14} aria-hidden /> Medicamento</Button>
                        <Button variant="ghost" onClick={() => { setEditingProduct(null); setEditingMed(null); setDeleteBlockedProd(null); setDeletingProduct(prod) }}><Trash2 size={14} aria-hidden /> Eliminar</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    )}

    {branch.rol === 'supervisor' && (
      <section className="commerce-panel commerce-table-panel" aria-labelledby="supervisor-shipments-title">
        <h3 id="supervisor-shipments-title">Envíos de stock a esta sucursal</h3>
        {cancelingShipment && (
          <div className="commerce-confirm">
            <p>¿Cancelar y eliminar el envío pendiente <strong>#{cancelingShipment.id}</strong> ({cancelingShipment.productoNombre} · +{cancelingShipment.cantidad} u.)?</p>
            <Button variant="secondary" disabled={shipmentAction.busy} onClick={() => cancelPendingShipment(cancelingShipment)}>
              Confirmar cancelación
            </Button>
            <Button variant="ghost" disabled={shipmentAction.busy} onClick={() => setCancelingShipment(null)}>Volver</Button>
          </div>
        )}
        {shipments.loading && <Message>Consultando envíos…</Message>}
        {shipments.error && <Message type="error" retry={shipments.refresh}>{shipments.error}</Message>}
        {shipments.data?.length === 0 && <Message>Aún no se han enviado reposiciones a esta sucursal.</Message>}
        {!!shipments.data?.length && <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de envíos de stock">
          <table className="commerce-table">
            <thead>
              <tr><th>Envío</th><th>Fecha</th><th>Producto</th><th>Unidades</th><th>Vencimiento</th><th>Motivo</th><th>Estado</th><th>Resolución / Acción</th></tr>
            </thead>
            <tbody>
              {shipments.data.map(item => (
                <tr key={item.id}>
                  <th scope="row">#{item.id}</th>
                  <td>{dateLabel(item.fechaEnvio)}</td>
                  <td>{item.productoNombre} <small className="muted">(#{item.codigo})</small></td>
                  <td className="numeric">+{item.cantidad}</td>
                  <td className="numeric">{item.fechaVencimiento ?? <span className="muted">—</span>}</td>
                  <td>{item.motivo}</td>
                  <td>
                    <span className={`commerce-state ${item.estado === 'recibido' ? 'commerce-state--listo' : item.estado === 'rechazado' ? 'commerce-state--cancelado' : 'commerce-state--en_preparacion'}`}>
                      {shipmentStatusLabel[item.estado]}
                    </span>
                  </td>
                  <td>
                    {item.estado === 'pendiente' ? (
                      <Button variant="ghost" disabled={shipmentAction.busy} onClick={() => setCancelingShipment(item)}>
                        <Trash2 size={14} aria-hidden /> Cancelar envío
                      </Button>
                    ) : item.resueltoPorNombre
                      ? <>{item.resueltoPorNombre}{item.observacion ? <small className="muted"> · {item.observacion}</small> : null}</>
                      : <span className="muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
      </section>
    )}

    <section className="commerce-panel commerce-table-panel" aria-labelledby="movement-title">
      <h3 id="movement-title">Movimientos de stock registrados</h3>
      {movements.loading && <Message>Cargando movimientos…</Message>}
      {movements.error && <Message type="error" retry={movements.refresh}>{movements.error}</Message>}
      {movements.data?.length === 0 && <Message>Aún no hay movimientos registrados.</Message>}
      {!!movements.data?.length && <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de movimientos registrados">
        <table className="commerce-table"><thead><tr><th>Fecha</th><th>Producto</th><th>Unidades</th><th>Motivo</th></tr></thead>
          <tbody>{movements.data.map(item => <tr key={item.id}>
            <td>{dateLabel(item.fecha)}</td>
            <td>{item.productoNombre ? `${item.productoNombre} (#${item.codigo})` : `#${item.codigo}`}</td>
            <td className="numeric">{item.cantidad > 0 ? '+' : ''}{item.cantidad}</td>
            <td>{item.motivo}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {(offset > 0 || (movements.data?.length ?? 0) >= 60) && <div className="commerce-pagination">
        <Button variant="secondary" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 60))}>Anterior</Button>
        <Button variant="secondary" disabled={(movements.data?.length ?? 0) < 60} onClick={() => setOffset(value => value + 60)}>Siguiente</Button>
      </div>}
    </section>
  </section>
}

export function HistoryDesk({ branches, userId }: { branches: StaffBranch[]; userId: string }) {
  const [filters, setFilters] = useState({ farmacia: '', desde: '', hasta: '', canal: '', estado: '' })
  const [offset, setOffset] = useState(0)
  const [receipt, setReceipt] = useState<Sale | null>(null)
  const branchNames = useMemo(() => new Map(branches.map(branch => [branch.id, branch.nombre])), [branches])
  const history = useResource<SalesHistory>('/historial' + query({ ...filters, offset }), { scope: userId })
  return <section aria-label="Historial y reportes">
    <header className="commerce-desk-heading"><div><h2>Historial de ventas</h2><p>Compara el total vendido por sucursal en el periodo que elijas.</p></div></header>
    <form className="commerce-inline commerce-list-filters" onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setFilters({ farmacia: String(data.get('farmacia')), desde: String(data.get('desde')), hasta: String(data.get('hasta')),
        canal: String(data.get('canal')), estado: String(data.get('estado')) })
      setOffset(0)
    }}>
      <label>Sucursal del historial<select name="farmacia"><option value="">Todas las autorizadas</option>
        {branches.map(branch => <option value={branch.id} key={branch.id}>{branch.nombre}</option>)}</select></label>
      <label>Desde<input type="date" name="desde" /></label>
      <label>Hasta<input type="date" name="hasta" /></label>
      <label>Canal<select name="canal"><option value="">Todos</option><option value="online">Online</option><option value="presencial">Presencial</option></select></label>
      <label>Estado de la venta<select name="estado"><option value="">Todas</option><option value="vigente">Vigente</option><option value="revertida">Revertida</option></select></label>
      <Button type="submit" variant="secondary">Aplicar filtros</Button>
    </form>
    {history.loading && <Message>Consultando ventas…</Message>}
    {history.error && <Message type="error" retry={history.refresh}>{history.error}</Message>}
    {history.data && <>
      <div className="vf-ops-kpi-strip" aria-label="Resumen del periodo">
        <div className="vf-ops-kpi-cell"><span>Total recaudado</span><strong className="numeric">{money(history.data.ranking.reduce((s, r) => s + r.totalCentavos, 0))}</strong><small>Ventas vigentes del periodo</small></div>
        <div className="vf-ops-kpi-cell"><span>Operaciones</span><strong className="numeric">{history.data.ranking.reduce((s, r) => s + r.ventas, 0)}</strong><small>Comprobantes emitidos</small></div>
        <div className="vf-ops-kpi-cell"><span>Unidades vendidas</span><strong className="numeric">{history.data.ranking.reduce((s, r) => s + r.unidades, 0)}</strong><small>Ítems despachados</small></div>
        <div className="vf-ops-kpi-cell"><span>Sucursales</span><strong className="numeric">{history.data.ranking.length}</strong><small>En comparativa</small></div>
      </div>
      <section className="commerce-panel" aria-label="Comparación de sucursales">
        <h3>Ventas por sucursal</h3>
        {history.data.ranking.length ? (() => {
          const topTotal = Math.max(1, ...history.data.ranking.map(item => item.totalCentavos))
          return <ol className="commerce-lines commerce-ranking">
            {history.data.ranking.map(branch => <li key={branch.farmacia}>
              <div className="commerce-rank-row">
                <div><strong>{branch.nombre}</strong><small>{branch.ventas} ventas · {branch.unidades} unidades</small></div>
                <strong>{money(branch.totalCentavos)}</strong>
              </div>
              <div className="commerce-rank-track" aria-hidden="true">
                <div className="commerce-rank-fill" style={{ width: `${Math.max(8, Math.round((branch.totalCentavos / topTotal) * 100))}%` }} />
              </div>
            </li>)}
          </ol>
        })() : <Message>El periodo seleccionado no tiene ventas.</Message>}
      </section>
      <section className="commerce-panel commerce-table-panel" aria-label="Listado de ventas">
        <h3>Operaciones registradas</h3>
        {history.data.ventas.length === 0 && <Message>No hay ventas en esta página.</Message>}
        {history.data.ventas.length > 0 && <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de ventas">
          <table className="commerce-table"><thead><tr><th>Venta</th><th>Fecha</th><th>Sucursal</th><th>Canal</th><th>Empleado</th><th>Total</th><th>Comprobante</th></tr></thead>
            <tbody>{history.data.ventas.map(sale => <tr key={sale.id}>
              <th scope="row">#{sale.id}</th><td>{dateLabel(sale.fecha)}</td><td>{sale.farmaciaNombre ?? branchNames.get(sale.farmacia) ?? `Sucursal ${sale.farmacia}`}</td>
              <td>{sale.canal === 'online' ? 'Online' : 'Presencial'}</td><td>{sale.empleadoNombre ?? 'Sin registro'}</td>
              <td className="numeric">{money(sale.totalCentavos)}{sale.revertida && <small> · Revertida</small>}</td>
              <td><Button variant="ghost" onClick={() => setReceipt(sale)}>Ver comprobante #{sale.id}</Button></td>
            </tr>)}</tbody>
          </table>
        </div>}
        {(offset > 0 || history.data.ventas.length >= 60) && <div className="commerce-pagination">
          <Button variant="secondary" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 60))}>Anterior</Button>
          <Button variant="secondary" disabled={history.data.ventas.length < 60} onClick={() => setOffset(value => value + 60)}>Siguiente</Button>
        </div>}
      </section>
    </>}
    {receipt && <Receipt sale={receipt} branchName={branchNames.get(receipt.farmacia)} close={() => setReceipt(null)} />}
  </section>
}
