import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import {
  BarChart3, Boxes, ChartNoAxesCombined, ClipboardList, Layers,
  Menu, ReceiptText, SlidersHorizontal, UsersRound, X,
} from 'lucide-react'
import { useAuth } from '../access/public'
import { roles, staffLoginPath, staffRequestPath, useResource, type Identity, type StaffBranch } from './api'
import { CommerceFrame, Heading, Message, SignOut } from './shared'
import './operations.css'

const OrdersDesk = lazy(() => import('./OrdersDesk').then(module => ({ default: module.OrdersDesk })))
const CashDesk = lazy(() => import('./CashDesk').then(module => ({ default: module.CashDesk })))
const HistoryDesk = lazy(() => import('./ManagementPages').then(module => ({ default: module.HistoryDesk })))
const StockDesk = lazy(() => import('./ManagementPages').then(module => ({ default: module.StockDesk })))
const AccessDesk = lazy(() => import('./ManagementPages').then(module => ({ default: module.AccessDesk })))
const AdminDesk = lazy(() => import('./AdminDesk').then(module => ({ default: module.AdminDesk })))

const sections = [
  { id: 'pedidos', label: 'Pedidos', Icon: ClipboardList },
  { id: 'caja', label: 'Caja presencial', Icon: ReceiptText },
  { id: 'historial', label: 'Historial de ventas', Icon: BarChart3 },
  { id: 'stock', label: 'Stock y catálogo', Icon: Boxes },
  { id: 'personal', label: 'Personal y horarios', Icon: UsersRound },
  { id: 'admin', label: 'Administración', Icon: SlidersHorizontal },
] as const
type Section = typeof sections[number]['id']

function Workspace({ branches, userId }: { branches: StaffBranch[]; userId: string }) {
  const [selected, setSelected] = useState(0)
  const [section, setSection] = useState<Section>('pedidos')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [railExpanded, setRailExpanded] = useState(false)
  const branch = branches.find(item => item.id === selected) ?? branches[0]
  const supervisedBranches = useMemo(
    () => branches.filter(item => item.rol === 'supervisor'),
    [branches],
  )
  if (!branch) {
    return (
      <CommerceFrame area="Operaciones" actions={<SignOut />}>
        <Message>Tu cuenta todavía no tiene sucursales asignadas. Solicita acceso para empezar.</Message>
      </CommerceFrame>
    )
  }

  const allowed = sections.filter(item => {
    if (item.id === 'pedidos') return true
    if (item.id === 'caja') return branch.rol === 'empleado'
    if (item.id === 'historial') return branch.rol === 'supervisor'
    return branch.rol === 'jefe' || branch.rol === 'supervisor'
  })
  const current = allowed.some(item => item.id === section) ? section : 'pedidos'
  const currentMeta = allowed.find(item => item.id === current) ?? allowed[0]
  const isManager = branch.rol === 'jefe' || branch.rol === 'supervisor'

  return (
    <div className="vf-ops-app">
      <a className="skip-link" href="#ops-canvas">Saltar al espacio de trabajo</a>

      {mobileMenuOpen && (
        <div
          className="vf-ops-backdrop"
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Rail lateral Obsidiana con brillos azul cobalto: 64px iconos -> se despliega a 248px al pasar el mouse */}
      <aside
        className={`vf-ops-rail${mobileMenuOpen ? ' is-mobile-open' : ''}${railExpanded ? ' is-expanded' : ''}`}
        aria-label="Navegación principal de operaciones"
        onPointerEnter={event => {
          if (event.pointerType !== 'touch') setRailExpanded(true)
        }}
        onPointerLeave={() => setRailExpanded(false)}
      >
        <div className="vf-ops-rail-inner">
          <div className="vf-ops-rail-head">
            <Link to="/" className="vf-ops-brand" aria-label="VitaFarma, ir al inicio">
              <span className="vf-ops-brand-mark" aria-hidden="true">✚</span>
              <span className="vf-ops-rail-label vf-ops-brand-text">
                <strong>VitaFarma</strong>
                <small>{roles[branch.rol]}</small>
              </span>
            </Link>
            <button
              type="button"
              className="vf-ops-mobile-close"
              aria-label="Cerrar menú"
              onClick={() => setMobileMenuOpen(false)}
            >
              <X size={18} aria-hidden />
            </button>
          </div>

          <div className="vf-ops-rail-branch-summary">
            <span className="vf-ops-rail-dot" aria-hidden="true" />
            <span className="vf-ops-rail-label">
              <strong>{branch.nombre}</strong>
              <small>{branch.departamento}</small>
            </span>
          </div>

          <nav className="vf-ops-rail-nav" aria-label="Operaciones">
            <span className="vf-ops-rail-group vf-ops-rail-label">Operaciones</span>
            {allowed.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className="vf-ops-rail-btn"
                aria-current={current === id ? 'page' : undefined}
                title={label}
                onClick={event => {
                  setSection(id)
                  setMobileMenuOpen(false)
                  setRailExpanded(false)
                  if (event.detail > 0) event.currentTarget.blur()
                }}
              >
                <span className="vf-ops-rail-icon" aria-hidden="true"><Icon size={19} /></span>
                <span className="vf-ops-rail-label">{label}</span>
              </button>
            ))}

            {isManager && (
              <>
                <span className="vf-ops-rail-group vf-ops-rail-label">Consultas</span>
                <Link
                  to={`/inventario?farmacia=${branch.id}`}
                  className="vf-ops-rail-btn"
                  title="Inventario y lotes"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <span className="vf-ops-rail-icon" aria-hidden="true"><Layers size={19} /></span>
                  <span className="vf-ops-rail-label">Inventario y lotes</span>
                </Link>
                <Link
                  to={`/indicadores?farmacia=${branch.id}`}
                  className="vf-ops-rail-btn"
                  title="Indicadores"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <span className="vf-ops-rail-icon" aria-hidden="true"><ChartNoAxesCombined size={19} /></span>
                  <span className="vf-ops-rail-label">Indicadores</span>
                </Link>
              </>
            )}
          </nav>

          <div className="vf-ops-rail-foot">
            <div className="vf-ops-rail-signout" title="Cerrar sesión">
              <SignOut />
            </div>
          </div>
        </div>
      </aside>

      {/* Lienzo bancario blanco continuo separado por líneas 1px */}
      <div className="vf-ops-main">
        <header className="vf-ops-topbar">
          <div className="vf-ops-topbar-left">
            <button
              type="button"
              className="vf-ops-mobile-trigger"
              aria-label="Abrir menú de navegación"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={19} aria-hidden />
            </button>
            <div className="vf-ops-crumb">
              <h1>Operaciones de sucursal</h1>
              <span className="vf-ops-crumb-sep" aria-hidden="true">/</span>
              <span className="vf-ops-crumb-section">{currentMeta.label}</span>
            </div>
          </div>

          <div className="vf-ops-topbar-right">
            <span className="vf-ops-role-tag">{roles[branch.rol]}</span>
            <label className="vf-ops-branch-control">
              <span className="sr-only">Sucursal activa</span>
              <select
                aria-label="Sucursal activa"
                value={branch.id}
                onChange={event => setSelected(Number(event.target.value))}
              >
                {branches.map(item => (
                  <option key={item.id} value={item.id}>{item.nombre} · {item.departamento}</option>
                ))}
              </select>
            </label>
          </div>
        </header>

        <main className="vf-ops-canvas" id="ops-canvas" tabIndex={-1}>
          <Suspense fallback={<div className="vf-ops-pad"><Message>Cargando sección…</Message></div>}>
            {current === 'pedidos' && <OrdersDesk key={branch.id} branch={branch.id} userId={userId} staffRole={branch.rol} />}
            {current === 'caja' && <CashDesk key={branch.id} branch={branch.id} branchName={branch.nombre} userId={userId} />}
            {current === 'historial' && <HistoryDesk branches={supervisedBranches} userId={userId} />}
            {current === 'stock' && <StockDesk key={branch.id} branch={branch} userId={userId} />}
            {current === 'personal' && <AccessDesk key={branch.id} branch={branch} userId={userId} />}
            {current === 'admin' && <AdminDesk key={branch.id} branch={branch} branches={branches} userId={userId} />}
          </Suspense>
        </main>
      </div>
    </div>
  )
}

export function OperationsPage() {
  const auth = useAuth()
  const userId = auth.state.user?.id
  const identity = useResource<Identity>(userId ? '/identidad' : null, { scope: userId })
  useEffect(() => { document.title = 'Operaciones · VitaFarma' }, [])

  if (auth.state.ready && userId && identity.data?.tipo === 'personal') {
    return <Workspace key={userId} branches={identity.data.sucursales} userId={userId} />
  }

  return (
    <CommerceFrame area="Operaciones" actions={userId ? <SignOut /> : <Link to={staffLoginPath}>Iniciar sesión</Link>}>
      {!auth.state.ready || identity.loading ? <Message>Preparando las operaciones…</Message>
        : !userId ? <>
          <Heading title="Operaciones de sucursal" detail="Inicia sesión con una cuenta de personal." />
          <div className="commerce-order-actions">
            <Link className="button button--primary" to={staffLoginPath}>Iniciar sesión</Link>
            <Link className="button button--secondary" to={staffRequestPath}>Solicitar ingreso</Link>
          </div>
        </>
        : identity.error ? <Message type="error" retry={identity.refresh}>{identity.error}</Message>
        : identity.data?.tipo === 'cliente' ? <Message>Las operaciones requieren una cuenta de personal aprobada.</Message>
        : identity.data?.tipo === 'sin_registro' && <Message>Tu acceso sigue pendiente de aprobación. <Link to={staffRequestPath}>Revisar solicitud</Link></Message>}
    </CommerceFrame>
  )
}
