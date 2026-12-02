import { useEffect, useRef } from 'react'
import { CheckCircle2, Printer, RotateCcw, X } from 'lucide-react'
import { Button } from '../../shared/ui/Button'
import { dateLabel, money, type Branch, type Sale } from './api'

export function Receipt({
  sale,
  branch,
  branchName,
  close,
}: {
  sale: Sale
  branch?: Branch
  branchName?: string
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const subtotal = sale.items.reduce((sum, line) => sum + line.precioCentavos * line.cantidad, 0)
  const shipping = Math.max(0, sale.totalCentavos - subtotal)
  const resolvedBranch = sale.farmaciaNombre ?? branch?.nombre ?? branchName ?? `Sucursal ${sale.farmacia}`
  const resolvedAddress = sale.farmaciaDireccion ?? branch?.direccion ?? null
  const resolvedCity = sale.farmaciaCiudad ?? branch?.ciudad ?? null
  const locationLine = [resolvedAddress, resolvedCity].filter(Boolean).join(' · ')

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])

  return (
    <dialog
      ref={dialog}
      className="commerce-receipt"
      aria-labelledby="commerce-receipt-title"
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === dialog.current) close() }}
    >
      <div className="commerce-receipt-content">
        <header className="vf-receipt-header">
          <div className="vf-receipt-brand">
            <span className="vf-receipt-cross" aria-hidden="true">✚</span>
            <div>
              <strong className="vf-receipt-brand-name">VitaFarma</strong>
              <span id="commerce-receipt-title" className="vf-receipt-doc-label">
                Comprobante de compra / Factura
              </span>
            </div>
          </div>
          <div className="vf-receipt-number">
            <span className="vf-receipt-code numeric">Nº #{sale.id}</span>
            <span className={`vf-receipt-pill ${sale.revertida ? 'vf-receipt-pill--reverted' : 'vf-receipt-pill--valid'}`}>
              {sale.revertida
                ? <><RotateCcw size={12} aria-hidden /> Revertido</>
                : <><CheckCircle2 size={12} aria-hidden /> Emitido</>}
            </span>
          </div>
        </header>

        <div className="vf-receipt-body">
          <dl className="vf-receipt-meta">
            <div>
              <dt>Sucursal emisora</dt>
              <dd>
                <strong>{resolvedBranch}</strong>
                {locationLine && <span className="vf-receipt-submeta">{locationLine}</span>}
              </dd>
            </div>
            <div>
              <dt>Fecha y hora</dt>
              <dd className="numeric">{dateLabel(sale.fecha)}</dd>
            </div>
            <div>
              <dt>Canal de operación</dt>
              <dd>
                {sale.canal === 'online' ? 'Compra online' : 'Venta presencial'}
                {sale.pedido ? ` · Pedido #${sale.pedido}` : ''}
              </dd>
            </div>
            <div>
              <dt>Cliente</dt>
              <dd>
                <strong>{sale.clienteNombre || 'Consumidor final'}</strong>
                {(sale.clienteCi || sale.clienteNit) && (
                  <span className="vf-receipt-submeta numeric">
                    {[sale.clienteCi ? `CI: ${sale.clienteCi}` : null, sale.clienteNit ? `NIT: ${sale.clienteNit}` : null].filter(Boolean).join(' · ')}
                  </span>
                )}
                {sale.empleadoNombre && <span className="vf-receipt-submeta">Atendido por: {sale.empleadoNombre}</span>}
              </dd>
            </div>
          </dl>

          <div className="vf-receipt-table-wrap">
            <table className="vf-receipt-table">
              <thead>
                <tr>
                  <th scope="col">Descripción</th>
                  <th scope="col" className="vf-num">Cant.</th>
                  <th scope="col" className="vf-num">P. Unit.</th>
                  <th scope="col" className="vf-num">Importe</th>
                </tr>
              </thead>
              <tbody>
                {sale.items.map(line => (
                  <tr key={line.codigo}>
                    <td>
                      <span className="vf-receipt-item-name">{line.nombre}</span>
                      <span className="vf-receipt-item-code numeric">Cód. {line.codigo}</span>
                    </td>
                    <td className="vf-num numeric">{line.cantidad}</td>
                    <td className="vf-num numeric">{money(line.precioCentavos)}</td>
                    <td className="vf-num numeric"><strong>{money(line.precioCentavos * line.cantidad)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="vf-receipt-totals">
            <div className="vf-receipt-total-line">
              <span>Subtotal productos</span>
              <span className="numeric">{money(subtotal)}</span>
            </div>
            {shipping > 0 && (
              <div className="vf-receipt-total-line">
                <span>Costo de envío</span>
                <span className="numeric">{money(shipping)}</span>
              </div>
            )}
            <div className="vf-receipt-grand-total">
              <span>Total cobrado</span>
              <strong className="numeric">{money(sale.totalCentavos)}</strong>
            </div>
          </div>

          <p className="vf-receipt-footnote">
            Documento de muestra · Comprobante de compra / factura emitida por VitaFarma.
          </p>
        </div>

        <footer className="commerce-receipt-actions">
          <Button variant="secondary" onClick={close}>
            <X size={16} aria-hidden /> Cerrar comprobante
          </Button>
          <Button onClick={() => window.print()}>
            <Printer size={17} aria-hidden /> Imprimir / PDF
          </Button>
        </footer>
      </div>
    </dialog>
  )
}
