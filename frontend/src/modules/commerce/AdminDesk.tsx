import { useMemo, useState, type FormEvent } from 'react'
import {
  Building2, IdCard, LockKeyhole, Percent, Pencil, Plus, Search, ShieldAlert, Trash2, UserRound, Users, Wallet,
} from 'lucide-react'
import { Button } from '../../shared/ui/Button'
import {
  money, query, send, useAction, useResource,
  type AdminBranch, type AdminCustomer, type AdminDiscount, type AdminEmployee,
  type AdminPayroll, type AdminReferences, type AdminSystemUser, type Product, type StaffBranch,
} from './api'
import { Message } from './shared'

type AdminTab = 'clientes' | 'descuentos' | 'planillas' | 'usuarios' | 'empleados' | 'sucursales'

function todayIso() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const y = parts.find(p => p.type === 'year')?.value ?? '2026'
  const m = parts.find(p => p.type === 'month')?.value ?? '01'
  const d = parts.find(p => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${d}`
}

function centsToInput(cents: number | null | undefined) {
  return cents == null ? '' : (cents / 100).toFixed(2)
}

function inputToCents(raw: FormDataEntryValue | null) {
  const num = Number(String(raw ?? '0').trim() || '0')
  return Number.isFinite(num) ? Math.round(num * 100) : 0
}

/* ── 1. CLIENTES ── */
function CustomersSection({ branch, userId }: { branch: StaffBranch; userId: string }) {
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<AdminCustomer | 'new' | null>(null)
  const [deleting, setDeleting] = useState<AdminCustomer | null>(null)
  const [status, setStatus] = useState('')
  const action = useAction()
  const list = useResource<AdminCustomer[]>('/admin/clientes' + query({ farmacia: branch.id, q: search }), { scope: userId })

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    const body = {
      farmacia: branch.id,
      nombres: String(v.get('nombres') ?? '').trim(),
      apellidos: String(v.get('apellidos') ?? '').trim(),
      ci: String(v.get('ci') ?? '').trim() || null,
      nit: String(v.get('nit') ?? '').trim() || null,
      telefono: String(v.get('telefono') ?? '').trim() || null,
      direccion: String(v.get('direccion') ?? '').trim() || null,
      correo: String(v.get('correo') ?? '').trim() || null,
    }
    void action.run(async () => {
      if (editing === 'new') {
        await send('/admin/clientes', body, 'POST')
        setStatus('Cliente registrado correctamente.')
      } else if (editing) {
        await send(`/admin/clientes/${editing.id}`, body, 'PATCH')
        setStatus(`Cliente #${editing.id} actualizado.`)
      }
      setEditing(null)
      list.refresh()
    }, 'Revisa que el CI tenga entre 6 y 8 dígitos, el NIT entre 5 y 12 dígitos y que el CI no esté duplicado.')
  }

  return <section className="commerce-panel" aria-labelledby="admin-clientes-title">
    <div className="vf-admin-panel-head">
      <div>
        <h3 id="admin-clientes-title">Directorio de clientes</h3>
        <p className="commerce-helper">
          {branch.rol === 'supervisor'
            ? 'Administra todas las fichas de clientes registradas en VitaFarma.'
            : `Administra los clientes vinculados a ${branch.nombre}.`}
        </p>
      </div>
      <div className="vf-admin-kpis">
        <div className="vf-admin-kpi"><span>Registros</span><strong className="numeric">{list.data?.length ?? 0}</strong></div>
      </div>
    </div>

    <div className="vf-admin-toolbar">
      <label className="vf-admin-search">
        <Search size={16} aria-hidden />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por CI, NIT, nombre, correo o ID…" aria-label="Buscar clientes" />
      </label>
      <Button onClick={() => { setDeleting(null); setEditing('new') }}><Plus size={16} aria-hidden /> Nuevo cliente</Button>
    </div>

    {status && <Message type="success">{status}</Message>}
    {action.error && <Message type="error">{action.error}</Message>}

    {editing && (
      <form className="commerce-form vf-shift-form" onSubmit={save} key={editing === 'new' ? 'new' : editing.id}>
        <h4>{editing === 'new' ? 'Registrar cliente' : `Editar cliente #${editing.id}`}</h4>
        <div className="commerce-inline">
          <label>Nombres<input name="nombres" required maxLength={100} defaultValue={editing === 'new' ? '' : editing.nombres} /></label>
          <label>Apellidos<input name="apellidos" required maxLength={100} defaultValue={editing === 'new' ? '' : editing.apellidos} /></label>
          <label>CI <span className="commerce-helper">(6–8 dígitos)</span><input name="ci" inputMode="numeric" pattern="[0-9]{6,8}" minLength={6} maxLength={8} placeholder="Ej. 7845123" defaultValue={editing === 'new' ? '' : (editing.ci ?? '')} /></label>
          <label>NIT <span className="commerce-helper">(5–12 dígitos)</span><input name="nit" inputMode="numeric" pattern="[0-9]{5,12}" minLength={5} maxLength={12} placeholder="Ej. 1020304015" defaultValue={editing === 'new' ? '' : (editing.nit ?? '')} /></label>
        </div>
        <div className="commerce-inline">
          <label>Teléfono<input name="telefono" maxLength={20} defaultValue={editing === 'new' ? '' : (editing.telefono ?? '')} /></label>
          <label>Correo electrónico<input name="correo" type="email" maxLength={150} defaultValue={editing === 'new' ? '' : (editing.correo ?? '')} /></label>
          <label>Dirección<input name="direccion" maxLength={200} defaultValue={editing === 'new' ? '' : (editing.direccion ?? '')} /></label>
        </div>
        <div className="commerce-order-actions">
          <Button type="submit" disabled={action.busy}>{action.busy ? 'Guardando…' : 'Guardar cliente'}</Button>
          <Button type="button" variant="ghost" disabled={action.busy} onClick={() => setEditing(null)}>Cancelar</Button>
        </div>
      </form>
    )}

    {deleting && (
      <div className="commerce-confirm">
        <p>¿Eliminar al cliente <strong>#{deleting.id} {deleting.nombres} {deleting.apellidos}</strong>?</p>
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          await send(`/admin/clientes/${deleting.id}` + query({ farmacia: branch.id }), undefined, 'DELETE')
          setDeleting(null)
          setStatus('Cliente eliminado.')
          list.refresh()
        }, 'No se puede eliminar este cliente porque tiene ventas, pedidos o cuenta web registrada.')}>Confirmar eliminación</Button>
        <Button variant="ghost" disabled={action.busy} onClick={() => setDeleting(null)}>Volver</Button>
      </div>
    )}

    {list.loading && <Message>Cargando clientes…</Message>}
    {list.error && <Message type="error" retry={list.refresh}>{list.error}</Message>}
    {list.data?.length === 0 && <Message>No hay clientes que coincidan con la búsqueda.</Message>}
    {!!list.data?.length && (
      <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de clientes">
        <table className="commerce-table">
          <thead><tr><th>ID</th><th>Nombre completo</th><th>CI / NIT</th><th>Teléfono</th><th>Correo</th><th>Dirección</th><th>Acciones</th></tr></thead>
          <tbody>
            {list.data.map(row => (
              <tr key={row.id}>
                <th scope="row" className="numeric">#{row.id}</th>
                <td><strong>{row.nombres} {row.apellidos}</strong></td>
                <td className="numeric">
                  {row.ci || row.nit ? (
                    <span>
                      {row.ci && <><strong>CI:</strong> {row.ci}</>}
                      {row.ci && row.nit && ' · '}
                      {row.nit && <><strong>NIT:</strong> {row.nit}</>}
                    </span>
                  ) : <span className="muted">—</span>}
                </td>
                <td className="numeric">{row.telefono ?? <span className="muted">—</span>}</td>
                <td>{row.correo ?? <span className="muted">—</span>}</td>
                <td>{row.direccion ?? <span className="muted">—</span>}</td>
                <td>
                  <div className="vf-inline-actions">
                    <Button variant="ghost" onClick={() => { setDeleting(null); setEditing(row) }}><Pencil size={14} aria-hidden /> Editar</Button>
                    <Button variant="ghost" onClick={() => { setEditing(null); setDeleting(row) }}><Trash2 size={14} aria-hidden /> Eliminar</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
}

/* ── 2. DESCUENTOS ── */
function DiscountsSection({ branch, userId }: { branch: StaffBranch; userId: string }) {
  const canEdit = branch.rol === 'supervisor'
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<AdminDiscount | 'new' | null>(null)
  const [deleting, setDeleting] = useState<AdminDiscount | null>(null)
  const [status, setStatus] = useState('')
  const action = useAction()
  const list = useResource<AdminDiscount[]>('/admin/descuentos' + query({ farmacia: branch.id, q: search }), { scope: userId })
  const catalog = useResource<Product[]>('/catalogo' + query({ farmacia: branch.id }), { public: true })
  const defaultToday = useMemo(todayIso, [])

  const activeCount = useMemo(() => (list.data ?? []).filter(d => d.estado === 'vigente').length, [list.data])

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    const body = {
      farmacia: branch.id,
      codigoProducto: Number(v.get('codigoProducto')),
      descripcion: String(v.get('descripcion') ?? '').trim(),
      porcentaje: Number(v.get('porcentaje')),
      fechaInicio: String(v.get('fechaInicio') ?? ''),
      fechaFin: String(v.get('fechaFin') ?? ''),
    }
    void action.run(async () => {
      if (editing === 'new') {
        await send('/admin/descuentos', body, 'POST')
        setStatus('Descuento creado. Los precios vigentes ya se reflejan en la tienda y caja.')
      } else if (editing) {
        await send(`/admin/descuentos/${editing.id}`, body, 'PATCH')
        setStatus(`Descuento #${editing.id} actualizado.`)
      }
      setEditing(null)
      list.refresh()
    }, 'Verifica que el porcentaje esté entre 1 y 100 y que la fecha fin no sea anterior al inicio.')
  }

  return <section className="commerce-panel" aria-labelledby="admin-descuentos-title">
    <div className="vf-admin-panel-head">
      <div>
        <h3 id="admin-descuentos-title">Campañas y descuentos</h3>
        <p className="commerce-helper">Los descuentos vigentes reducen automáticamente el precio en la tienda online y en caja presencial.</p>
      </div>
      <div className="vf-admin-kpis">
        <div className="vf-admin-kpi"><span>Vigentes hoy</span><strong className="numeric">{activeCount}</strong></div>
        <div className="vf-admin-kpi"><span>Total</span><strong className="numeric">{list.data?.length ?? 0}</strong></div>
      </div>
    </div>

    {!canEdit && <div className="vf-readonly-banner"><LockKeyhole size={15} aria-hidden /> Vista de solo lectura · Las campañas de descuento son administradas por Supervisión departamental.</div>}

    <div className="vf-admin-toolbar">
      <label className="vf-admin-search">
        <Search size={16} aria-hidden />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por producto o descripción…" aria-label="Buscar descuentos" />
      </label>
      {canEdit && <Button onClick={() => { setDeleting(null); setEditing('new') }}><Plus size={16} aria-hidden /> Nuevo descuento</Button>}
    </div>

    {status && <Message type="success">{status}</Message>}
    {action.error && <Message type="error">{action.error}</Message>}

    {canEdit && editing && (
      <form className="commerce-form vf-shift-form" onSubmit={save} key={editing === 'new' ? 'new' : editing.id}>
        <h4>{editing === 'new' ? 'Crear descuento' : `Editar descuento #${editing.id}`}</h4>
        <div className="commerce-inline">
          <label>Producto
            <select name="codigoProducto" required defaultValue={editing === 'new' ? '' : editing.codigoProducto}>
              <option value="">Selecciona un producto</option>
              {catalog.data?.map(p => (
                <option key={p.codigo} value={p.codigo}>{p.nombre} (#{p.codigo}) · {money(p.precioOriginalCentavos ?? p.precioCentavos)}</option>
              ))}
            </select>
          </label>
          <label>Porcentaje (%)<input name="porcentaje" type="number" min={1} max={100} step={0.5} required defaultValue={editing === 'new' ? '10' : editing.porcentaje} /></label>
          <label>Descripción<input name="descripcion" required maxLength={200} defaultValue={editing === 'new' ? '' : editing.descripcion} placeholder="Ej. Promoción fin de mes" /></label>
        </div>
        <div className="commerce-inline">
          <label>Fecha inicio<input name="fechaInicio" type="date" required defaultValue={editing === 'new' ? defaultToday : editing.fechaInicio} /></label>
          <label>Fecha fin<input name="fechaFin" type="date" required defaultValue={editing === 'new' ? defaultToday : editing.fechaFin} /></label>
        </div>
        <div className="commerce-order-actions">
          <Button type="submit" disabled={action.busy}>{action.busy ? 'Guardando…' : 'Guardar descuento'}</Button>
          <Button type="button" variant="ghost" disabled={action.busy} onClick={() => setEditing(null)}>Cancelar</Button>
        </div>
      </form>
    )}

    {canEdit && deleting && (
      <div className="commerce-confirm">
        <p>¿Eliminar el descuento <strong>#{deleting.id} ({deleting.porcentaje}% en {deleting.productoNombre})</strong>?</p>
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          await send(`/admin/descuentos/${deleting.id}` + query({ farmacia: branch.id }), undefined, 'DELETE')
          setDeleting(null)
          setStatus('Descuento eliminado.')
          list.refresh()
        })}>Confirmar eliminación</Button>
        <Button variant="ghost" disabled={action.busy} onClick={() => setDeleting(null)}>Volver</Button>
      </div>
    )}

    {list.loading && <Message>Cargando descuentos…</Message>}
    {list.error && <Message type="error" retry={list.refresh}>{list.error}</Message>}
    {list.data?.length === 0 && <Message>No hay descuentos registrados.</Message>}
    {!!list.data?.length && (
      <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de descuentos">
        <table className="commerce-table">
          <thead>
            <tr>
              <th>ID</th><th>Producto</th><th>Descripción</th><th>Descuento</th><th>Precio final</th><th>Vigencia</th><th>Estado</th>
              {canEdit && <th>Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {list.data.map(row => {
              const finalCents = Math.round(row.precioVentaCentavos * (100 - row.porcentaje) / 100)
              const cls = row.estado === 'vigente' ? 'commerce-state--listo' : row.estado === 'programado' ? 'vf-state-programado' : 'vf-state-finalizado'
              const lbl = row.estado === 'vigente' ? 'Vigente' : row.estado === 'programado' ? 'Programado' : 'Vencido'
              return (
                <tr key={row.id}>
                  <th scope="row" className="numeric">#{row.id}</th>
                  <td><strong>{row.productoNombre}</strong> <small className="muted">(#{row.codigoProducto})</small></td>
                  <td>{row.descripcion}</td>
                  <td className="numeric"><strong>-{row.porcentaje}%</strong></td>
                  <td className="numeric">{money(finalCents)} <small className="muted" style={{ textDecoration: 'line-through' }}>{money(row.precioVentaCentavos)}</small></td>
                  <td className="numeric">{row.fechaInicio} al {row.fechaFin}</td>
                  <td><span className={`commerce-state ${cls}`}>{lbl}</span></td>
                  {canEdit && (
                    <td>
                      <div className="vf-inline-actions">
                        <Button variant="ghost" onClick={() => { setDeleting(null); setEditing(row) }}><Pencil size={14} aria-hidden /> Editar</Button>
                        <Button variant="ghost" onClick={() => { setEditing(null); setDeleting(row) }}><Trash2 size={14} aria-hidden /> Eliminar</Button>
                      </div>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )}
  </section>
}

/* ── 3. PLANILLAS SALARIALES ── */
function PayrollSection({ branch, refs, userId }: { branch: StaffBranch; refs?: AdminReferences; userId: string }) {
  const canEdit = branch.rol === 'supervisor'
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<AdminPayroll | 'new' | null>(null)
  const [deleting, setDeleting] = useState<AdminPayroll | null>(null)
  const [status, setStatus] = useState('')
  const [calc, setCalc] = useState({ base: '0', ant: '0', bonos: '0', desc: '0' })
  const action = useAction()
  const list = useResource<AdminPayroll[]>('/admin/planillas' + query({ farmacia: branch.id, q: search }), { scope: userId })
  const defaultToday = useMemo(todayIso, [])

  const totalBranchPayroll = useMemo(
    () => (list.data ?? []).reduce((sum, item) => sum + item.totalCobrarCentavos, 0),
    [list.data],
  )
  const liveTotalCents = useMemo(() => {
    const b = Math.round((Number(calc.base) || 0) * 100)
    const a = Math.round((Number(calc.ant) || 0) * 100)
    const bo = Math.round((Number(calc.bonos) || 0) * 100)
    const d = Math.round((Number(calc.desc) || 0) * 100)
    return b + a + bo - d
  }, [calc])

  function openNew() {
    setDeleting(null)
    setCalc({ base: '2500.00', ant: '0.00', bonos: '0.00', desc: '0.00' })
    setEditing('new')
  }

  function openEdit(row: AdminPayroll) {
    setDeleting(null)
    setCalc({
      base: centsToInput(row.sueldoBaseCentavos),
      ant: centsToInput(row.antiguedadCentavos),
      bonos: centsToInput(row.bonosCentavos),
      desc: centsToInput(row.descuentosCentavos),
    })
    setEditing(row)
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    const body = {
      farmacia: branch.id,
      empleadoId: Number(v.get('empleadoId')),
      sueldoBaseCentavos: inputToCents(v.get('sueldoBase')),
      antiguedadCentavos: inputToCents(v.get('antiguedad')),
      bonosCentavos: inputToCents(v.get('bonos')),
      descuentosCentavos: inputToCents(v.get('descuentos')),
      fechaElaboracion: String(v.get('fechaElaboracion') ?? ''),
      fechaCobro: String(v.get('fechaCobro') ?? '').trim() || null,
    }
    void action.run(async () => {
      if (editing === 'new') {
        await send('/admin/planillas', body, 'POST')
        setStatus('Planilla salarial registrada.')
      } else if (editing) {
        await send(`/admin/planillas/${editing.id}`, body, 'PATCH')
        setStatus(`Planilla #${editing.id} actualizada.`)
      }
      setEditing(null)
      list.refresh()
    }, 'Verifica que el total a cobrar no sea negativo y que la fecha de cobro no sea anterior a la elaboración.')
  }

  return <section className="commerce-panel" aria-labelledby="admin-planillas-title">
    <div className="vf-admin-panel-head">
      <div>
        <h3 id="admin-planillas-title">Planillas salariales · {branch.nombre}</h3>
        <p className="commerce-helper">Control de haberes básicos, antigüedad, bonos, descuentos y total líquido a cobrar.</p>
      </div>
      <div className="vf-admin-kpis">
        <div className="vf-admin-kpi"><span>Planillas</span><strong className="numeric">{list.data?.length ?? 0}</strong></div>
        <div className="vf-admin-kpi"><span>Total líquido</span><strong className="numeric">{money(totalBranchPayroll)}</strong></div>
      </div>
    </div>

    {!canEdit && <div className="vf-readonly-banner"><LockKeyhole size={15} aria-hidden /> Vista de solo lectura de tu sucursal · La elaboración y edición de planillas salariales es exclusiva de Supervisión departamental.</div>}

    <div className="vf-admin-toolbar">
      <label className="vf-admin-search">
        <Search size={16} aria-hidden />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por empleado o cargo…" aria-label="Buscar planillas" />
      </label>
      {canEdit && <Button onClick={openNew}><Plus size={16} aria-hidden /> Nueva planilla</Button>}
    </div>

    {status && <Message type="success">{status}</Message>}
    {action.error && <Message type="error">{action.error}</Message>}

    {canEdit && editing && (
      <form className="commerce-form vf-shift-form" onSubmit={save} key={editing === 'new' ? 'new' : editing.id}>
        <h4>{editing === 'new' ? 'Registrar planilla salarial' : `Editar planilla #${editing.id}`}</h4>
        <div className="commerce-inline">
          <label>Empleado
            <select
              name="empleadoId"
              required
              defaultValue={editing === 'new' ? '' : editing.empleadoId}
              onChange={e => {
                const emp = refs?.empleados.find(item => item.id === Number(e.target.value))
                if (emp && emp.sueldoBaseCargoCentavos > 0 && editing === 'new') {
                  setCalc(prev => ({ ...prev, base: centsToInput(emp.sueldoBaseCargoCentavos) }))
                }
              }}
            >
              <option value="">Selecciona un empleado</option>
              {refs?.empleados.map(emp => (
                <option key={emp.id} value={emp.id}>{emp.nombre}{emp.cargoNombre ? ` · ${emp.cargoNombre}` : ''}</option>
              ))}
            </select>
          </label>
          <label>Fecha de elaboración<input name="fechaElaboracion" type="date" required defaultValue={editing === 'new' ? defaultToday : (editing.fechaElaboracion ?? defaultToday)} /></label>
          <label><span>Fecha de cobro <span className="commerce-helper">(opcional)</span></span><input name="fechaCobro" type="date" defaultValue={editing === 'new' ? '' : (editing.fechaCobro ?? '')} /></label>
        </div>
        <div className="commerce-inline">
          <label>Sueldo base (Bs)<input name="sueldoBase" type="number" min={0} step={0.01} required value={calc.base} onChange={e => setCalc(p => ({ ...p, base: e.target.value }))} /></label>
          <label>Antigüedad (Bs)<input name="antiguedad" type="number" min={0} step={0.01} required value={calc.ant} onChange={e => setCalc(p => ({ ...p, ant: e.target.value }))} /></label>
          <label>Bonos (Bs)<input name="bonos" type="number" min={0} step={0.01} required value={calc.bonos} onChange={e => setCalc(p => ({ ...p, bonos: e.target.value }))} /></label>
          <label>Descuentos (Bs)<input name="descuentos" type="number" min={0} step={0.01} required value={calc.desc} onChange={e => setCalc(p => ({ ...p, desc: e.target.value }))} /></label>
        </div>
        <div className="vf-payroll-preview">
          <span>Total líquido a cobrar (calculado):</span>
          <strong className="numeric" style={{ color: liveTotalCents < 0 ? 'var(--error)' : 'var(--brand)' }}>{money(liveTotalCents)}</strong>
        </div>
        <div className="commerce-order-actions">
          <Button type="submit" disabled={action.busy || liveTotalCents < 0}>{action.busy ? 'Guardando…' : 'Guardar planilla'}</Button>
          <Button type="button" variant="ghost" disabled={action.busy} onClick={() => setEditing(null)}>Cancelar</Button>
        </div>
      </form>
    )}

    {canEdit && deleting && (
      <div className="commerce-confirm">
        <p>¿Eliminar la planilla <strong>#{deleting.id}</strong> de <strong>{deleting.empleadoNombre}</strong> ({money(deleting.totalCobrarCentavos)})?</p>
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          await send(`/admin/planillas/${deleting.id}` + query({ farmacia: branch.id }), undefined, 'DELETE')
          setDeleting(null)
          setStatus('Planilla salarial eliminada.')
          list.refresh()
        })}>Confirmar eliminación</Button>
        <Button variant="ghost" disabled={action.busy} onClick={() => setDeleting(null)}>Volver</Button>
      </div>
    )}

    {list.loading && <Message>Cargando planillas salariales…</Message>}
    {list.error && <Message type="error" retry={list.refresh}>{list.error}</Message>}
    {list.data?.length === 0 && <Message>Aún no hay planillas salariales registradas en esta sucursal.</Message>}
    {!!list.data?.length && (
      <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de planillas salariales">
        <table className="commerce-table">
          <thead>
            <tr>
              <th>ID</th><th>Empleado</th><th>Base</th><th>Antigüedad</th><th>Bonos</th><th>Desc.</th><th>Total cobrar</th><th>Elaboración</th><th>Cobro</th>
              {canEdit && <th>Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {list.data.map(row => (
              <tr key={row.id}>
                <th scope="row" className="numeric">#{row.id}</th>
                <td><strong>{row.empleadoNombre}</strong>{row.cargoNombre && <small className="muted" style={{ display: 'block' }}>{row.cargoNombre}</small>}</td>
                <td className="numeric">{money(row.sueldoBaseCentavos)}</td>
                <td className="numeric">{money(row.antiguedadCentavos)}</td>
                <td className="numeric">{money(row.bonosCentavos)}</td>
                <td className="numeric">-{money(row.descuentosCentavos)}</td>
                <td className="numeric"><strong>{money(row.totalCobrarCentavos)}</strong></td>
                <td className="numeric">{row.fechaElaboracion ?? '—'}</td>
                <td className="numeric">{row.fechaCobro ?? <span className="muted">Pendiente</span>}</td>
                {canEdit && (
                  <td>
                    <div className="vf-inline-actions">
                      <Button variant="ghost" onClick={() => openEdit(row)}><Pencil size={14} aria-hidden /> Editar</Button>
                      <Button variant="ghost" onClick={() => { setEditing(null); setDeleting(row) }}><Trash2 size={14} aria-hidden /> Eliminar</Button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
}

/* ── 4. USUARIOS DEL SISTEMA (exclusivo Supervisor) ── */
function UsersSection({ branch, refs, userId }: { branch: StaffBranch; refs?: AdminReferences; userId: string }) {
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<AdminSystemUser | 'new' | null>(null)
  const [deleting, setDeleting] = useState<AdminSystemUser | null>(null)
  const [status, setStatus] = useState('')
  const action = useAction()
  const list = useResource<AdminSystemUser[]>('/admin/usuarios' + query({ farmacia: branch.id, q: search }), { scope: userId })

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    const body = {
      farmacia: branch.id,
      empleadoId: Number(v.get('empleadoId')),
      rolId: Number(v.get('rolId')),
      nombreUsuario: String(v.get('nombreUsuario') ?? '').trim(),
      estado: String(v.get('estado') ?? 'ACTIVO'),
    }
    void action.run(async () => {
      if (editing === 'new') {
        await send('/admin/usuarios', body, 'POST')
        setStatus('Usuario del sistema registrado.')
      } else if (editing) {
        await send(`/admin/usuarios/${editing.id}`, body, 'PATCH')
        setStatus(`Usuario #${editing.id} actualizado.`)
      }
      setEditing(null)
      list.refresh()
    }, 'Ese empleado ya tiene un usuario asignado o el nombre de usuario está duplicado.')
  }

  return <section className="commerce-panel" aria-labelledby="admin-usuarios-title">
    <div className="vf-admin-panel-head">
      <div>
        <h3 id="admin-usuarios-title">Usuarios del sistema · {branch.nombre}</h3>
        <p className="commerce-helper">Directorio académico (`public.usuario`) vinculado a roles y auditoría del sistema.</p>
      </div>
      <div className="vf-admin-kpis">
        <div className="vf-admin-kpi"><span>Activos</span><strong className="numeric">{(list.data ?? []).filter(u => u.estado === 'ACTIVO').length}</strong></div>
        <div className="vf-admin-kpi"><span>Total</span><strong className="numeric">{list.data?.length ?? 0}</strong></div>
      </div>
    </div>

    <div className="vf-readonly-banner">
      <ShieldAlert size={15} aria-hidden /> Las contraseñas nunca se leen ni se muestran en el navegador; las credenciales de inicio de sesión se administran en Supabase Auth.
    </div>

    <div className="vf-admin-toolbar">
      <label className="vf-admin-search">
        <Search size={16} aria-hidden />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por usuario, empleado o rol…" aria-label="Buscar usuarios" />
      </label>
      <Button onClick={() => { setDeleting(null); setEditing('new') }}><Plus size={16} aria-hidden /> Nuevo usuario</Button>
    </div>

    {status && <Message type="success">{status}</Message>}
    {action.error && <Message type="error">{action.error}</Message>}

    {editing && (
      <form className="commerce-form vf-shift-form" onSubmit={save} key={editing === 'new' ? 'new' : editing.id}>
        <h4>{editing === 'new' ? 'Registrar usuario del sistema' : `Editar usuario #${editing.id}`}</h4>
        <div className="commerce-inline">
          <label>Nombre de usuario<input name="nombreUsuario" required minLength={3} maxLength={50} pattern="\S+" defaultValue={editing === 'new' ? '' : editing.nombreUsuario} placeholder="Ej. cajero.centro" /></label>
          <label>Empleado
            <select name="empleadoId" required defaultValue={editing === 'new' ? '' : editing.empleadoId}>
              <option value="">Selecciona empleado</option>
              {refs?.empleados.map(emp => <option key={emp.id} value={emp.id}>{emp.nombre}</option>)}
            </select>
          </label>
          <label>Rol académico
            <select name="rolId" required defaultValue={editing === 'new' ? '' : editing.rolId}>
              <option value="">Selecciona rol</option>
              {refs?.roles.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
            </select>
          </label>
          <label>Estado
            <select name="estado" defaultValue={editing === 'new' ? 'ACTIVO' : editing.estado}>
              <option value="ACTIVO">ACTIVO</option>
              <option value="INACTIVO">INACTIVO</option>
            </select>
          </label>
        </div>
        <div className="commerce-order-actions">
          <Button type="submit" disabled={action.busy}>{action.busy ? 'Guardando…' : 'Guardar usuario'}</Button>
          <Button type="button" variant="ghost" disabled={action.busy} onClick={() => setEditing(null)}>Cancelar</Button>
        </div>
      </form>
    )}

    {deleting && (
      <div className="commerce-confirm">
        <p>¿Eliminar el usuario <strong>#{deleting.id} ({deleting.nombreUsuario})</strong>?</p>
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          await send(`/admin/usuarios/${deleting.id}` + query({ farmacia: branch.id }), undefined, 'DELETE')
          setDeleting(null)
          setStatus('Usuario eliminado.')
          list.refresh()
        }, 'No se puede eliminar este usuario porque tiene registros de auditoría o bitácoras asociados.')}>Confirmar eliminación</Button>
        <Button variant="ghost" disabled={action.busy} onClick={() => setDeleting(null)}>Volver</Button>
      </div>
    )}

    {list.loading && <Message>Cargando usuarios…</Message>}
    {list.error && <Message type="error" retry={list.refresh}>{list.error}</Message>}
    {list.data?.length === 0 && <Message>No hay usuarios registrados para los empleados de esta sucursal.</Message>}
    {!!list.data?.length && (
      <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de usuarios del sistema">
        <table className="commerce-table">
          <thead><tr><th>ID</th><th>Usuario</th><th>Empleado</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            {list.data.map(row => (
              <tr key={row.id}>
                <th scope="row" className="numeric">#{row.id}</th>
                <td><strong>{row.nombreUsuario}</strong></td>
                <td>{row.empleadoNombre}</td>
                <td>{row.rolNombre}</td>
                <td>
                  <span className={`commerce-state ${row.estado === 'ACTIVO' ? 'commerce-state--listo' : 'vf-state-finalizado'}`}>
                    {row.estado}
                  </span>
                </td>
                <td>
                  <div className="vf-inline-actions">
                    <Button variant="ghost" onClick={() => { setDeleting(null); setEditing(row) }}><Pencil size={14} aria-hidden /> Editar</Button>
                    <Button variant="ghost" onClick={() => { setEditing(null); setDeleting(row) }}><Trash2 size={14} aria-hidden /> Eliminar</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
}

/* ── 5. EMPLEADOS (ficha completa P1) ── */
function EmployeesSection({ branch, branches, refs, onChangeRefs, userId }: {
  branch: StaffBranch
  branches: StaffBranch[]
  refs?: AdminReferences
  onChangeRefs: () => void
  userId: string
}) {
  const isSupervisor = branch.rol === 'supervisor'
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<AdminEmployee | 'new' | null>(null)
  const [status, setStatus] = useState('')
  const action = useAction()
  const list = useResource<AdminEmployee[]>('/admin/empleados' + query({ farmacia: branch.id, q: search }), { scope: userId })
  const supervisedBranches = useMemo(() => branches.filter(b => b.rol === 'supervisor'), [branches])

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    const body = {
      farmacia: isSupervisor ? Number(v.get('farmacia') ?? branch.id) : branch.id,
      nombreCompleto: String(v.get('nombreCompleto') ?? '').trim(),
      cargoId: Number(v.get('cargoId')),
      telefono: String(v.get('telefono') ?? '').trim() || null,
      direccion: String(v.get('direccion') ?? '').trim() || null,
      fechaNacimiento: String(v.get('fechaNacimiento') ?? '').trim() || null,
      fechaIngreso: String(v.get('fechaIngreso') ?? '').trim() || null,
      tituloProfesional: String(v.get('tituloProfesional') ?? '').trim() || null,
    }
    void action.run(async () => {
      if (editing === 'new') {
        await send('/admin/empleados', body, 'POST')
        setStatus('Empleado registrado.')
      } else if (editing) {
        await send(`/admin/empleados/${editing.id}` + query({ farmacia: branch.id }), body, 'PATCH')
        setStatus(`Ficha de empleado #${editing.id} actualizada.`)
      }
      setEditing(null)
      list.refresh()
      onChangeRefs()
    }, 'No se puede trasladar de sucursal a un empleado que ya tiene ventas históricas registradas.')
  }

  return <section className="commerce-panel" aria-labelledby="admin-empleados-title">
    <div className="vf-admin-panel-head">
      <div>
        <h3 id="admin-empleados-title">Fichas de empleados · {branch.nombre}</h3>
        <p className="commerce-helper">Actualiza cargos, teléfonos, direcciones, fechas de ingreso y títulos profesionales.</p>
      </div>
      <div className="vf-admin-kpis">
        <div className="vf-admin-kpi"><span>Personal</span><strong className="numeric">{list.data?.length ?? 0}</strong></div>
      </div>
    </div>

    <div className="vf-admin-toolbar">
      <label className="vf-admin-search">
        <Search size={16} aria-hidden />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar empleado por nombre, cargo o teléfono…" aria-label="Buscar empleados" />
      </label>
      {isSupervisor && <Button onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Nuevo empleado</Button>}
    </div>

    {status && <Message type="success">{status}</Message>}
    {action.error && <Message type="error">{action.error}</Message>}

    {editing && (
      <form className="commerce-form vf-shift-form" onSubmit={save} key={editing === 'new' ? 'new' : editing.id}>
        <h4>{editing === 'new' ? 'Registrar ficha de empleado' : `Editar empleado #${editing.id}`}</h4>
        <div className="commerce-inline">
          <label>Nombre completo<input name="nombreCompleto" required maxLength={150} defaultValue={editing === 'new' ? '' : editing.nombreCompleto} /></label>
          <label>Cargo
            <select name="cargoId" required defaultValue={editing === 'new' ? '' : (editing.cargoId ?? '')}>
              <option value="">Selecciona cargo</option>
              {refs?.cargos.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
          {isSupervisor && (
            <label>Sucursal
              <select name="farmacia" required defaultValue={editing === 'new' ? branch.id : editing.farmacia}>
                {supervisedBranches.map(b => <option key={b.id} value={b.id}>{b.nombre}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="commerce-inline">
          <label>Teléfono<input name="telefono" maxLength={20} defaultValue={editing === 'new' ? '' : (editing.telefono ?? '')} /></label>
          <label>Dirección<input name="direccion" maxLength={200} defaultValue={editing === 'new' ? '' : (editing.direccion ?? '')} /></label>
          <label>Título profesional<input name="tituloProfesional" maxLength={100} defaultValue={editing === 'new' ? '' : (editing.tituloProfesional ?? '')} /></label>
        </div>
        <div className="commerce-inline">
          <label>Fecha de nacimiento<input name="fechaNacimiento" type="date" defaultValue={editing === 'new' ? '' : (editing.fechaNacimiento ?? '')} /></label>
          <label>Fecha de ingreso<input name="fechaIngreso" type="date" defaultValue={editing === 'new' ? todayIso() : (editing.fechaIngreso ?? '')} /></label>
        </div>
        <div className="commerce-order-actions">
          <Button type="submit" disabled={action.busy}>{action.busy ? 'Guardando…' : 'Guardar ficha'}</Button>
          <Button type="button" variant="ghost" disabled={action.busy} onClick={() => setEditing(null)}>Cancelar</Button>
        </div>
      </form>
    )}

    {list.loading && <Message>Cargando fichas de empleados…</Message>}
    {list.error && <Message type="error" retry={list.refresh}>{list.error}</Message>}
    {!!list.data?.length && (
      <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de fichas de empleados">
        <table className="commerce-table">
          <thead><tr><th>ID</th><th>Nombre</th><th>Cargo</th><th>Teléfono</th><th>Ingreso</th><th>Título</th><th>Acción</th></tr></thead>
          <tbody>
            {list.data.map(row => (
              <tr key={row.id}>
                <th scope="row" className="numeric">#{row.id}</th>
                <td><strong>{row.nombreCompleto}</strong></td>
                <td>{row.cargoNombre ?? '—'}</td>
                <td className="numeric">{row.telefono ?? '—'}</td>
                <td className="numeric">{row.fechaIngreso ?? '—'}</td>
                <td>{row.tituloProfesional ?? <span className="muted">—</span>}</td>
                <td><Button variant="ghost" onClick={() => setEditing(row)}><Pencil size={14} aria-hidden /> Editar</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
}

/* ── 6. SUCURSALES (exclusivo Supervisor P1) ── */
function BranchesSection({ refs, userId }: { refs?: AdminReferences; userId: string }) {
  const [editing, setEditing] = useState<AdminBranch | 'new' | null>(null)
  const [status, setStatus] = useState('')
  const action = useAction()
  const list = useResource<AdminBranch[]>('/admin/sucursales', { scope: userId })

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    const body = {
      nombre: String(v.get('nombre') ?? '').trim(),
      ciudadId: Number(v.get('ciudadId')),
      direccion: String(v.get('direccion') ?? '').trim() || null,
      telefono: String(v.get('telefono') ?? '').trim() || null,
    }
    void action.run(async () => {
      if (editing === 'new') {
        await send('/admin/sucursales', body, 'POST')
        setStatus('Nueva sucursal registrada en tu departamento.')
      } else if (editing) {
        await send(`/admin/sucursales/${editing.id}`, body, 'PATCH')
        setStatus(`Sucursal #${editing.id} actualizada.`)
      }
      setEditing(null)
      list.refresh()
    })
  }

  return <section className="commerce-panel" aria-labelledby="admin-sucursales-title">
    <div className="vf-admin-panel-head">
      <div>
        <h3 id="admin-sucursales-title">Sucursales del departamento</h3>
        <p className="commerce-helper">Gestiona las farmacias autorizadas dentro de tu departamento.</p>
      </div>
      <div className="vf-admin-kpis">
        <div className="vf-admin-kpi"><span>Sucursales</span><strong className="numeric">{list.data?.length ?? 0}</strong></div>
      </div>
    </div>

    <div className="vf-admin-toolbar">
      <span className="commerce-helper">Los cambios de nombre y dirección se reflejan inmediatamente en la tienda y comprobantes.</span>
      <Button onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Nueva sucursal</Button>
    </div>

    {status && <Message type="success">{status}</Message>}
    {action.error && <Message type="error">{action.error}</Message>}

    {editing && (
      <form className="commerce-form vf-shift-form" onSubmit={save} key={editing === 'new' ? 'new' : editing.id}>
        <h4>{editing === 'new' ? 'Registrar sucursal' : `Editar sucursal #${editing.id}`}</h4>
        <div className="commerce-inline">
          <label>Nombre de la sucursal<input name="nombre" required maxLength={100} defaultValue={editing === 'new' ? '' : editing.nombre} /></label>
          <label>Ciudad
            <select name="ciudadId" required defaultValue={editing === 'new' ? (refs?.ciudades[0]?.id ?? '') : editing.ciudadId}>
              <option value="">Selecciona ciudad</option>
              {refs?.ciudades.map(c => <option key={c.id} value={c.id}>{c.nombre} · {c.departamento}</option>)}
            </select>
          </label>
        </div>
        <div className="commerce-inline">
          <label>Dirección<input name="direccion" maxLength={200} defaultValue={editing === 'new' ? '' : (editing.direccion ?? '')} /></label>
          <label>Teléfono<input name="telefono" maxLength={20} defaultValue={editing === 'new' ? '' : (editing.telefono ?? '')} /></label>
        </div>
        <div className="commerce-order-actions">
          <Button type="submit" disabled={action.busy}>{action.busy ? 'Guardando…' : 'Guardar sucursal'}</Button>
          <Button type="button" variant="ghost" disabled={action.busy} onClick={() => setEditing(null)}>Cancelar</Button>
        </div>
      </form>
    )}

    {list.loading && <Message>Cargando sucursales…</Message>}
    {list.error && <Message type="error" retry={list.refresh}>{list.error}</Message>}
    {!!list.data?.length && (
      <div className="commerce-table-scroll" tabIndex={0} role="region" aria-label="Tabla de sucursales">
        <table className="commerce-table">
          <thead><tr><th>ID</th><th>Sucursal</th><th>Ciudad</th><th>Dirección</th><th>Teléfono</th><th>Acción</th></tr></thead>
          <tbody>
            {list.data.map(row => (
              <tr key={row.id}>
                <th scope="row" className="numeric">#{row.id}</th>
                <td><strong>{row.nombre}</strong></td>
                <td>{row.ciudadNombre}</td>
                <td>{row.direccion ?? '—'}</td>
                <td className="numeric">{row.telefono ?? '—'}</td>
                <td><Button variant="ghost" onClick={() => setEditing(row)}><Pencil size={14} aria-hidden /> Editar</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
}

export function AdminDesk({ branch, branches, userId }: { branch: StaffBranch; branches: StaffBranch[]; userId: string }) {
  const isSupervisor = branch.rol === 'supervisor'
  const tabs = useMemo(() => ([
    { id: 'clientes' as const, label: 'Clientes', Icon: Users, visible: true },
    { id: 'descuentos' as const, label: 'Descuentos', Icon: Percent, visible: true },
    { id: 'planillas' as const, label: 'Planillas salariales', Icon: Wallet, visible: true },
    { id: 'usuarios' as const, label: 'Usuarios del sistema', Icon: UserRound, visible: isSupervisor },
    { id: 'empleados' as const, label: 'Empleados', Icon: IdCard, visible: true },
    { id: 'sucursales' as const, label: 'Sucursales', Icon: Building2, visible: isSupervisor },
  ]).filter(item => item.visible), [isSupervisor])

  const [tab, setTab] = useState<AdminTab>('clientes')
  const currentTab = tabs.some(t => t.id === tab) ? tab : 'clientes'
  const refs = useResource<AdminReferences>('/admin/referencias' + query({ farmacia: branch.id }), { scope: userId })

  return <section aria-label="Gestión administrativa">
    <header className="commerce-desk-heading">
      <div>
        <h2>Administración</h2>
        <p>{isSupervisor
          ? 'Administra clientes, descuentos vigentes, planillas salariales, usuarios del sistema, fichas de empleados y sucursales.'
          : 'Gestiona clientes y fichas de tu sucursal, y consulta descuentos vigentes y planillas salariales.'}</p>
      </div>
    </header>

    <nav className="vf-admin-subnav" aria-label="Subsecciones de administración">
      {tabs.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className="vf-admin-subnav-btn"
          aria-current={currentTab === id ? 'page' : undefined}
          onClick={() => setTab(id)}
        >
          <Icon size={16} aria-hidden /> {label}
        </button>
      ))}
    </nav>

    {currentTab === 'clientes' && <CustomersSection branch={branch} userId={userId} />}
    {currentTab === 'descuentos' && <DiscountsSection branch={branch} userId={userId} />}
    {currentTab === 'planillas' && <PayrollSection branch={branch} refs={refs.data} userId={userId} />}
    {currentTab === 'usuarios' && isSupervisor && <UsersSection branch={branch} refs={refs.data} userId={userId} />}
    {currentTab === 'empleados' && <EmployeesSection branch={branch} branches={branches} refs={refs.data} onChangeRefs={refs.refresh} userId={userId} />}
    {currentTab === 'sucursales' && isSupervisor && <BranchesSection refs={refs.data} userId={userId} />}
  </section>
}
