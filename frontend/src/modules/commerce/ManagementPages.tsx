import { useMemo, useState, type FormEvent } from 'react'
import { CheckCircle2, Clock3, PackagePlus, Send, XCircle } from 'lucide-react'
import { Button } from '../../shared/ui/Button'
import {
  dateLabel, money, query, roles, send, useAction, useOperationId, useResource,
  type BranchShiftsResponse, type Product, type Sale, type SalesHistory,
  type StaffApplication, type StaffBranch, type StaffMember, type StockMovement, type StockShipment,
} from './api'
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
  const [deactivate, setDeactivate] = useState<StaffMember | null>(null)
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
          {team.data?.personal.map(person => <li key={person.sub}>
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
            {person.activo && person.sePuedeDesactivar && <Button variant="ghost" disabled={action.busy} onClick={() => setDeactivate(person)}>Desactivar acceso</Button>}
          </li>)}
        </ul>
        {deactivate && <div className="commerce-confirm">
          <p>¿Desactivar a <strong>{deactivate.nombre}</strong> en esta sucursal?</p>
          <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            await send(`/accesos/personal/${deactivate.sub}`, { sucursal: branch.id, activo: false }, 'PATCH')
            setDeactivate(null)
            setStatus('Acceso desactivado.')
            team.refresh(); applications.refresh(); shifts.refresh()
          })}>Confirmar</Button>
          <Button variant="ghost" onClick={() => setDeactivate(null)} disabled={action.busy}>Volver</Button>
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
            </tr>
          </thead>
          <tbody>
            {shifts.data.asignaciones.map(row => (
              <tr key={row.id}>
                <td><strong>{row.empleadoNombre}</strong></td>
                {branch.rol === 'supervisor' && <td>{roles[row.empleadoRol]}</td>}
                <td>{row.turnoNombre}</td>
                <td className="numeric">{row.horaInicio}</td>
                <td className="numeric">{row.horaFin}</td>
                <td className="numeric">{row.fechaInicio}{row.fechaFin ? ` al ${row.fechaFin}` : ' en adelante'}</td>
                <td>
                  <span className={`commerce-state ${row.vigente ? 'commerce-state--listo' : ''}`}>
                    {row.vigente ? 'Vigente' : 'Programado / Anterior'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </section>
  </section>
}

export function StockDesk({ branch, userId }: { branch: StaffBranch; userId: string }) {
  const [offset, setOffset] = useState(0)
  const [rejectingId, setRejectingId] = useState<number | null>(null)
  const movements = useResource<StockMovement[]>('/movimientos' + query({ farmacia: branch.id, offset }), { scope: userId })
  const shipments = useResource<StockShipment[]>('/stock/envios' + query({ farmacia: branch.id }), { scope: userId, poll: 10000 })
  const catalog = useResource<Product[]>('/catalogo' + query({ farmacia: branch.id }), { public: true })
  const categories = useResource<Array<{ id: number; nombre: string }>>(branch.rol === 'supervisor' ? '/categorias' : null, { scope: userId, public: true })
  const adjustment = useAction()
  const shipmentAction = useAction()
  const resolveAction = useAction()
  const newProduct = useAction()
  const adjustmentKey = useOperationId()
  const shipmentKey = useOperationId()
  const productKey = useOperationId()
  const [status, setStatus] = useState('')

  const pendingShipments = useMemo(
    () => (shipments.data ?? []).filter(item => item.estado === 'pendiente'),
    [shipments.data],
  )
  const resolvedShipments = useMemo(
    () => (shipments.data ?? []).filter(item => item.estado !== 'pendiente'),
    [shipments.data],
  )

  function sendShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const body = {
      farmacia: branch.id,
      codigo: Number(values.get('codigo')),
      cantidad: Number(values.get('cantidad')),
      motivo: String(values.get('motivo') ?? '').trim(),
    }
    void shipmentAction.run(async () => {
      const created = await send<StockShipment>('/stock/envios', { ...body, operacionId: shipmentKey.idFor(body) })
      shipmentKey.finish()
      form.reset()
      shipments.refresh()
      setStatus(`Envío #${created.id} creado (${created.productoNombre} · +${created.cantidad} u.). Quedó pendiente de confirmación del jefe de sucursal.`)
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

  function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const body = {
      farmacia: branch.id,
      codigo: Number(values.get('codigo')),
      cantidad: Number(values.get('cantidad')) * (values.get('operacion') === 'salida' ? -1 : 1),
      motivo: String(values.get('motivo') ?? '').trim(),
    }
    void adjustment.run(async () => {
      await send('/stock', { ...body, operacionId: adjustmentKey.idFor(body) })
      adjustmentKey.finish()
      form.reset()
      movements.refresh()
      catalog.refresh()
      setStatus('Movimiento de stock registrado.')
    }, 'El ajuste dejaría menos unidades que las reservadas o supera los límites permitidos.')
  }

  function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const body = {
      farmacia: branch.id,
      categoria: Number(values.get('categoria')),
      nombre: String(values.get('nombre') ?? '').trim(),
      presentacion: String(values.get('presentacion') ?? '').trim(),
      precioCentavos: Math.round(Number(values.get('precio')) * 100),
    }
    void newProduct.run(async () => {
      const product = await send<{ codigo: number; nombre: string }>('/productos', { ...body, operacionId: productKey.idFor(body) })
      productKey.finish()
      form.reset()
      catalog.refresh()
      setStatus(`${product.nombre} · código ${product.codigo}. Ya puedes enviar unidades a la sucursal.`)
    }, 'Revisa si ese producto ya existe o cambió la sucursal.')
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
                    {item.presentacion ? ` · ${item.presentacion}` : ''} · Motivo: {item.motivo}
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
              <label>Unidades a enviar<input name="cantidad" type="number" min={1} max={100000} step={1} required /></label>
              <label>Motivo / referencia de despacho<input name="motivo" minLength={3} maxLength={200} placeholder="Ej. Reposición semanal almacén central" required /></label>
              {shipmentAction.error && <Message type="error">{shipmentAction.error}</Message>}
              <Button type="submit" disabled={shipmentAction.busy || !catalog.data?.length}>
                {shipmentAction.busy ? 'Enviando…' : 'Enviar reposición'}
              </Button>
            </form>
          </div>
          <div className="commerce-panel">
            <h3>Nuevo producto</h3>
            <form onSubmit={createProduct} className="commerce-form">
              <label>Nombre del producto<input name="nombre" required maxLength={90} /></label>
              <label>Presentación<input name="presentacion" required maxLength={100} /></label>
              <div className="commerce-inline">
                <label>Categoría<select name="categoria" defaultValue="" required><option value="">Elige categoría</option>
                  {categories.data?.map(item => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                </select></label>
                <label>Precio (Bs)<input name="precio" type="number" min={0.01} step={0.01} required /></label>
              </div>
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
                <label>Tipo de ajuste<select name="operacion" defaultValue="salida"><option value="salida">Salida / Merma</option><option value="entrada">Entrada / Corrección</option></select></label>
                <label>Unidades<input name="cantidad" type="number" min={1} step={1} max={10000} required /></label>
              </div>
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
                      <small>{item.motivo}{item.observacion ? ` · Obs: ${item.observacion}` : ''}</small>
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

    {branch.rol === 'supervisor' && (
      <section className="commerce-panel commerce-table-panel" aria-labelledby="supervisor-shipments-title">
        <h3 id="supervisor-shipments-title">Envíos de stock a esta sucursal</h3>
        {shipments.loading && <Message>Consultando envíos…</Message>}
        {shipments.error && <Message type="error" retry={shipments.refresh}>{shipments.error}</Message>}
        {shipments.data?.length === 0 && <Message>Aún no se han enviado reposiciones a esta sucursal.</Message>}
        {!!shipments.data?.length && <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de envíos de stock">
          <table className="commerce-table">
            <thead>
              <tr><th>Envío</th><th>Fecha</th><th>Producto</th><th>Unidades</th><th>Motivo</th><th>Estado</th><th>Resolución</th></tr>
            </thead>
            <tbody>
              {shipments.data.map(item => (
                <tr key={item.id}>
                  <th scope="row">#{item.id}</th>
                  <td>{dateLabel(item.fechaEnvio)}</td>
                  <td>{item.productoNombre} <small className="muted">(#{item.codigo})</small></td>
                  <td className="numeric">+{item.cantidad}</td>
                  <td>{item.motivo}</td>
                  <td>
                    <span className={`commerce-state ${item.estado === 'recibido' ? 'commerce-state--listo' : item.estado === 'rechazado' ? 'commerce-state--cancelado' : 'commerce-state--en_preparacion'}`}>
                      {shipmentStatusLabel[item.estado]}
                    </span>
                  </td>
                  <td>
                    {item.resueltoPorNombre
                      ? <>{item.resueltoPorNombre}{item.observacion ? <small className="muted"> · {item.observacion}</small> : null}</>
                      : <span className="muted">Esperando jefe</span>}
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
