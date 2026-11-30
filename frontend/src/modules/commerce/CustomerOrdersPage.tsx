import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Check, Clock3, FileText, MapPin, PackageCheck, ReceiptText, RotateCcw, ShoppingBag, Truck, XCircle } from 'lucide-react'
import { useAuth } from '../access/public'
import { Button } from '../../shared/ui/Button'
import {
  customerLoginPath, dateLabel, money, query, send, storePath, useAction, useResource,
  type Branch, type Identity, type Order, type OrderStatus, type Sale,
} from './api'
import { Back, CommerceFrame, Heading, Message, SignOut } from './shared'
import { Receipt } from './Receipt'

const stepIndex: Partial<Record<OrderStatus, number>> = {
  confirmado: 0,
  en_preparacion: 1,
  listo: 2,
  en_camino: 2,
  entregado: 3,
}

const statusLabels: Record<OrderStatus, string> = {
  confirmado: 'Confirmado',
  en_preparacion: 'En preparación',
  listo: 'Listo para retiro',
  en_camino: 'En camino',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
  devuelto: 'Devuelto',
}

type OrderFilter = 'todos' | 'activos' | 'entregados' | 'cancelados'

function statusMatchesFilter(estado: OrderStatus, filter: OrderFilter) {
  if (filter === 'todos') return true
  if (filter === 'activos') return estado === 'confirmado' || estado === 'en_preparacion' || estado === 'listo' || estado === 'en_camino'
  if (filter === 'entregados') return estado === 'entregado'
  return estado === 'cancelado' || estado === 'devuelto'
}

function CustomerOrder({
  order,
  branch,
  refresh,
  showReceipt,
}: {
  order: Order
  branch?: Branch
  refresh: () => void
  showReceipt: (sale: Sale, branch?: Branch) => void
}) {
  const action = useAction()
  const [confirming, setConfirming] = useState(false)
  const canCancel = order.estado === 'confirmado' || order.estado === 'en_preparacion' || order.estado === 'listo'
  const progress = stepIndex[order.estado]
  const steps = ['Confirmado', 'Preparando', order.modalidad === 'envio' ? 'En camino' : 'Listo', 'Entregado']
  const StatusIcon = order.estado === 'entregado'
    ? Check
    : order.estado === 'en_camino'
      ? Truck
      : order.estado === 'listo'
        ? PackageCheck
        : order.estado === 'cancelado'
          ? XCircle
          : order.estado === 'devuelto'
            ? RotateCcw
            : Clock3
  const subtotal = order.items.reduce((sum, line) => sum + line.precioCentavos * line.cantidad, 0)

  return (
    <article id={`pedido-${order.id}`} className={`commerce-panel vf-customer-order vf-customer-order--${order.estado}`}>
      <header className="vf-order-top">
        <div className="vf-order-title-group">
          <div className="vf-order-id-row">
            <h3>Pedido #{order.id}</h3>
            <span className="vf-order-mode">
              {order.modalidad === 'retiro' ? <><ShoppingBag size={13} aria-hidden /> Retiro</> : <><Truck size={13} aria-hidden /> Envío</>}
            </span>
          </div>
          <p className="vf-order-date numeric">{dateLabel(order.fecha)}</p>
        </div>
        <span className={`commerce-state commerce-state--${order.estado}`}>
          <StatusIcon size={14} aria-hidden /> {statusLabels[order.estado]}
        </span>
      </header>

      <div className="vf-order-location">
        <MapPin size={15} aria-hidden />
        <div>
          <strong>{branch?.nombre ?? `Sucursal ${order.farmacia}`}</strong>
          {branch?.direccion && order.modalidad === 'retiro' && <span> · {branch.direccion}</span>}
          {order.direccion && <small>Entrega en: {order.direccion}</small>}
        </div>
      </div>

      {progress !== undefined && (
        <ol className="commerce-progress" aria-label="Avance del pedido">
          {steps.map((label, idx) => (
            <li key={label} className={idx < progress ? 'is-done' : idx === progress ? 'is-current' : undefined}>
              {label}
            </li>
          ))}
        </ol>
      )}

      {order.estado === 'listo' && order.modalidad === 'retiro' && order.codigoRetiro && (
        <div className="commerce-pickup-code">
          <span>Presenta este código al recoger</span>
          <strong>{order.codigoRetiro}</strong>
          {order.vence && <small>Disponible hasta {dateLabel(order.vence)}</small>}
        </div>
      )}

      <div className="vf-order-breakdown">
        <table className="vf-order-items-table">
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col" className="vf-num">Cant.</th>
              <th scope="col" className="vf-num">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map(line => (
              <tr key={line.codigo}>
                <td>
                  <span className="vf-order-item-name">{line.nombre}</span>
                  <span className="vf-order-item-unit numeric">{money(line.precioCentavos)} c/u</span>
                </td>
                <td className="vf-num numeric">{line.cantidad}</td>
                <td className="vf-num numeric"><strong>{money(line.precioCentavos * line.cantidad)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="vf-order-summary">
          {order.envioCentavos > 0 && (
            <>
              <div className="vf-order-summary-row">
                <span>Subtotal</span>
                <span className="numeric">{money(subtotal)}</span>
              </div>
              <div className="vf-order-summary-row">
                <span>Envío</span>
                <span className="numeric">{money(order.envioCentavos)}</span>
              </div>
            </>
          )}
          <div className="vf-order-summary-total">
            <span>Total</span>
            <strong className="numeric">{money(order.totalCentavos)}</strong>
          </div>
        </div>
      </div>

      <p className="vf-order-payment-status">
        {order.pago === 'revertido' ? 'Importe revertido por cancelación o devolución' : 'Pago registrado'}
      </p>

      {action.error && <Message type="error">{action.error}</Message>}

      <footer className="vf-order-footer">
        {order.venta ? (
          <Button variant="primary" onClick={() => showReceipt(order.venta!, branch)}>
            <FileText size={16} aria-hidden /> Ver comprobante / factura
          </Button>
        ) : (
          <span className="vf-order-receipt-pending">
            <ReceiptText size={15} aria-hidden /> El comprobante estará disponible al despachar o entregar.
          </span>
        )}
        {canCancel && !confirming && (
          <Button variant="ghost" onClick={() => setConfirming(true)}>Cancelar pedido</Button>
        )}
      </footer>

      {canCancel && confirming && (
        <div className="commerce-confirm">
          <strong>¿Quieres cancelar el pedido #{order.id}?</strong>
          <Button
            variant="secondary"
            disabled={action.busy}
            onClick={() => void action.run(async () => {
              try {
                await send(`/pedidos/${order.id}/accion`, { accion: 'cancelar' })
                setConfirming(false)
              } finally {
                refresh()
              }
            }, 'El pedido cambió de estado. Revisa si todavía se puede cancelar.')}
          >
            Confirmar cancelación
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)} disabled={action.busy}>Volver</Button>
        </div>
      )}
    </article>
  )
}

export function CustomerOrdersPage() {
  const auth = useAuth()
  const userId = auth.state.user?.id
  const identity = useResource<Identity>(userId ? '/identidad' : null, { scope: userId })
  const [params] = useSearchParams()
  const selected = Number(params.get('pedido'))
  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState<OrderFilter>('todos')
  const [receiptState, setReceiptState] = useState<{ sale: Sale; branch?: Branch } | null>(null)
  const orders = useResource<Order[]>(identity.data?.tipo === 'cliente' ? '/pedidos' + query({ offset }) : null, { scope: userId, poll: 7000 })
  const branches = useResource<Branch[]>('/sucursales', { public: true })
  const branchById = useMemo(() => new Map(branches.data?.map(branch => [branch.id, branch])), [branches.data])

  const counts = useMemo(() => {
    const list = orders.data ?? []
    let activos = 0
    let entregados = 0
    let cancelados = 0
    let comprobantes = 0
    for (const item of list) {
      if (statusMatchesFilter(item.estado, 'activos')) activos++
      else if (statusMatchesFilter(item.estado, 'entregados')) entregados++
      else cancelados++
      if (item.venta) comprobantes++
    }
    return { todos: list.length, activos, entregados, cancelados, comprobantes }
  }, [orders.data])

  const visibleOrders = useMemo(
    () => (orders.data ?? []).filter(item => statusMatchesFilter(item.estado, filter)),
    [orders.data, filter],
  )

  useEffect(() => { document.title = 'Mis pedidos y comprobantes · VitaFarma' }, [])

  return (
    <CommerceFrame area="Mis pedidos" actions={<><Link to={storePath}>Tienda</Link>{userId && <SignOut />}</>}>
      <Back to={storePath}>Volver a la tienda</Back>
      <Heading
        title="Mis pedidos y comprobantes"
        detail="Sigue el avance de cada compra en tiempo real y descarga o imprime tus comprobantes / facturas."
      >
        {orders.data && (
          <div className="vf-orders-kpis" aria-label="Resumen de compras">
            <div className="vf-orders-kpi">
              <span className="vf-orders-kpi-label">Compras</span>
              <strong className="numeric">{counts.todos}</strong>
            </div>
            <div className="vf-orders-kpi">
              <span className="vf-orders-kpi-label">En curso</span>
              <strong className="numeric">{counts.activos}</strong>
            </div>
            <div className="vf-orders-kpi">
              <span className="vf-orders-kpi-label">Comprobantes</span>
              <strong className="numeric">{counts.comprobantes}</strong>
            </div>
          </div>
        )}
      </Heading>

      {selected > 0 && orders.data?.some(order => order.id === selected && order.pago === 'simulado') && (
        <Message type="success">Pedido #{selected} confirmado correctamente.</Message>
      )}
      {!auth.state.ready || identity.loading || orders.loading ? <Message>Cargando tus compras…</Message> : null}
      {auth.state.ready && (!userId || identity.data?.tipo === 'sin_registro') && (
        <Link className="button button--primary" to={customerLoginPath + '?volver=pedidos'}>Ingresar a mi cuenta</Link>
      )}
      {identity.data?.tipo === 'personal' && (
        <Message>Para ver pedidos personales, entra con tu cuenta de cliente.</Message>
      )}
      {identity.error && <Message type="error" retry={identity.refresh}>{identity.error}</Message>}
      {orders.error && <Message type="error" retry={orders.refresh}>{orders.error}</Message>}

      {orders.data && orders.data.length > 0 && (
        <div className="vf-orders-filters" role="group" aria-label="Filtrar pedidos por estado">
          {([
            ['todos', `Todos (${counts.todos})`],
            ['activos', `En curso (${counts.activos})`],
            ['entregados', `Entregados (${counts.entregados})`],
            ['cancelados', `Cancelados (${counts.cancelados})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="vf-orders-filter-pill"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {orders.data?.length === 0 && (
        <div className="commerce-panel vf-orders-empty">
          <ShoppingBag size={28} aria-hidden />
          <div>
            <h3>Todavía no tienes pedidos</h3>
            <p>Explora el catálogo de tu sucursal para realizar tu primera compra en línea.</p>
          </div>
          <Link className="button button--primary" to={storePath}>Explorar la tienda</Link>
        </div>
      )}

      {orders.data && orders.data.length > 0 && visibleOrders.length === 0 && (
        <Message>No tienes pedidos en el estado seleccionado.</Message>
      )}

      <div className="vf-customer-orders-grid">
        {visibleOrders.map(order => (
          <CustomerOrder
            key={order.id}
            order={order}
            branch={branchById.get(order.farmacia)}
            refresh={orders.refresh}
            showReceipt={(sale, branch) => setReceiptState({ sale, branch })}
          />
        ))}
      </div>

      {(offset > 0 || (orders.data?.length ?? 0) >= 60) && (
        <div className="commerce-pagination">
          <Button variant="secondary" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 60))}>Anterior</Button>
          <Button variant="secondary" disabled={(orders.data?.length ?? 0) < 60} onClick={() => setOffset(value => value + 60)}>Siguiente</Button>
        </div>
      )}

      {receiptState && identity.data?.tipo === 'cliente' && (
        <Receipt
          sale={receiptState.sale}
          branch={receiptState.branch}
          close={() => setReceiptState(null)}
        />
      )}
    </CommerceFrame>
  )
}
