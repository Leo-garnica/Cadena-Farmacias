import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { mockAuth, storageKey, testEmail, testPassword, testSession } from './auth.mock'

const commerceOrigin = 'http://127.0.0.1:5176'

const branches = [
  { id: 1, nombre: 'Sucursal Centro', ciudad: 'Cochabamba', direccion: 'Dirección de práctica A' },
  { id: 2, nombre: 'Sucursal Norte', ciudad: 'Sucre', direccion: 'Dirección de práctica B' },
  { id: 3, nombre: 'Sucursal Sur', ciudad: 'Cochabamba', direccion: 'Dirección de práctica Sur' },
]

const catalogByBranch: Record<number, Array<{ codigo: number; nombre: string; presentacion: string; precioCentavos: number; disponible: number }>> = {
  1: [
    { codigo: 101, nombre: 'Paracetamol', presentacion: 'Caja', precioCentavos: 600, disponible: 8 },
    { codigo: 102, nombre: 'Gasas estériles', presentacion: 'Paquete', precioCentavos: 700, disponible: 0 },
    { codigo: 103, nombre: 'Jabón neutro', presentacion: 'Barra', precioCentavos: 800, disponible: 3 },
    { codigo: 104, nombre: 'Venda elástica', presentacion: 'Rollo', precioCentavos: 500, disponible: 7 },
    { codigo: 105, nombre: 'Algodón', presentacion: 'Bolsa', precioCentavos: 600, disponible: 2 },
    { codigo: 106, nombre: 'Guantes', presentacion: 'Caja', precioCentavos: 700, disponible: 4 },
    { codigo: 107, nombre: 'Termómetro', presentacion: 'Unidad', precioCentavos: 800, disponible: 1 },
    { codigo: 108, nombre: 'Cinta médica', presentacion: 'Rollo', precioCentavos: 500, disponible: 9 },
    { codigo: 109, nombre: 'Crema de manos', presentacion: 'Tubo', precioCentavos: 600, disponible: 5 },
    { codigo: 110, nombre: 'Mascarillas', presentacion: 'Caja', precioCentavos: 700, disponible: 5 },
    { codigo: 111, nombre: 'Protector solar', presentacion: 'Frasco', precioCentavos: 800, disponible: 6 },
    { codigo: 112, nombre: 'Apósitos', presentacion: 'Caja', precioCentavos: 500, disponible: 4 },
  ],
  2: [
    { codigo: 101, nombre: 'Paracetamol', presentacion: 'Caja', precioCentavos: 600, disponible: 24 },
    { codigo: 104, nombre: 'Venda elástica', presentacion: 'Rollo', precioCentavos: 500, disponible: 10 },
    { codigo: 999, nombre: 'Ibuprofeno 400 mg', presentacion: 'Caja', precioCentavos: 1800, disponible: 6 },
  ],
  3: [
    { codigo: 104, nombre: 'Venda elástica', presentacion: 'Rollo', precioCentavos: 500, disponible: 8 },
  ],
}

const zonesByBranch: Record<number, Array<{ id: number; nombre: string; envioCentavos: number; plazo: string }>> = {
  1: [{ id: 10, nombre: 'Zona urbana de Cochabamba', envioCentavos: 800, plazo: '45–90 min · simulación' }],
  2: [{ id: 20, nombre: 'Zona urbana de Sucre', envioCentavos: 800, plazo: '45–90 min · simulación' }],
  3: [{ id: 30, nombre: 'Zona urbana de Cochabamba', envioCentavos: 800, plazo: '45–90 min · simulación' }],
}

interface OrderRecord {
  id: number
  farmacia: number
  modalidad: 'retiro' | 'envio'
  estado: 'confirmado' | 'en_preparacion' | 'listo' | 'en_camino' | 'entregado' | 'cancelado' | 'devuelto'
  fecha: string
  vence?: string
  totalCentavos: number
  envioCentavos: number
  asignado?: string
  codigoRetiro?: string
  direccion?: string
  pago: 'simulado' | 'revertido'
  items: Array<{ codigo: number; nombre: string; cantidad: number; precioCentavos: number }>
  venta?: {
    id: number; farmacia: number; fecha: string; canal: 'online' | 'presencial'
    totalCentavos: number; empleadoNombre?: string; items: Array<{ codigo: number; nombre: string; cantidad: number; precioCentavos: number }>
  }
}

async function mockCommerceApi(context: BrowserContext, options: {
  identity?: { tipo: 'cliente' | 'personal' | 'sin_registro'; nombre: string | null; sucursales: Array<{ id: number; nombre: string; departamento: string; rol: 'supervisor' | 'jefe' | 'empleado' }> }
  failFirstOrder?: boolean
} = {}) {
  await mockAuth(context)
  const identity = options.identity ?? { tipo: 'cliente' as const, nombre: 'Cliente E2E', sucursales: [] }
  const operationIds: string[] = []
  let failOrderOnce = options.failFirstOrder ?? false
  const orders: OrderRecord[] = []
  const sales: Array<{
    id: number; farmacia: number; farmaciaNombre?: string; farmaciaDireccion?: string; farmaciaCiudad?: string; clienteNombre?: string
    clienteCi?: string | null; clienteNit?: string | null
    fecha: string; canal: 'online' | 'presencial'
    totalCentavos: number; empleadoNombre: string; revertida?: boolean
    items: Array<{ codigo: number; nombre: string; cantidad: number; precioCentavos: number }>
  }> = [
    {
      id: 700, farmacia: 1, farmaciaNombre: 'Sucursal Centro', farmaciaDireccion: 'Dirección de práctica A', farmaciaCiudad: 'Cochabamba',
      clienteNombre: 'Ana Pérez', clienteCi: '7845123', clienteNit: '1020304015', fecha: '2026-11-20T14:00:00Z', canal: 'presencial', totalCentavos: 1200,
      empleadoNombre: 'Caja Centro', items: [{ codigo: 101, nombre: 'Paracetamol', cantidad: 2, precioCentavos: 600 }],
    },
  ]
  const movements: Array<{ id: number; farmacia: number; codigo: number; productoNombre?: string; cantidad: number; motivo: string; fecha: string; actor: string }> = []
  const shipments: Array<{
    id: number; farmacia: number; codigo: number; productoNombre: string; presentacion: string | null
    cantidad: number; motivo: string; estado: 'pendiente' | 'recibido' | 'rechazado'; fechaEnvio: string
    fechaVencimiento?: string | null; codigoLote?: string | null
    enviadoPor: string; enviadoPorNombre: string | null; resueltoPor: string | null; resueltoPorNombre: string | null
    fechaResolucion: string | null; observacion: string | null
  }> = [
    {
      id: 301, farmacia: 1, codigo: 101, productoNombre: 'Paracetamol', presentacion: 'Caja',
      cantidad: 25, motivo: 'Reposición almacén central', estado: 'pendiente',
      fechaEnvio: '2026-11-22T13:00:00Z', fechaVencimiento: '2028-06-30', codigoLote: 'LOT-2026-01',
      enviadoPor: 'sup-1', enviadoPorNombre: 'Supervisión Cochabamba',
      resueltoPor: null, resueltoPorNombre: null, fechaResolucion: null, observacion: null,
    },
  ]
  const turnos = [
    { id: 1, nombre: 'Turno Mañana', horaInicio: '07:00', horaFin: '15:00' },
    { id: 2, nombre: 'Turno Tarde', horaInicio: '15:00', horaFin: '23:00' },
    { id: 3, nombre: 'Turno Noche', horaInicio: '23:00', horaFin: '07:00' },
  ]
  const asignaciones: Array<{
    id: number; empleadoSub: string; empleadoNombre: string; empleadoRol: 'jefe' | 'empleado'
    turnoId: number; turnoNombre: string; horaInicio: string; horaFin: string
    fechaInicio: string; fechaFin: string | null; estado: 'vigente' | 'programado' | 'finalizado'; vigente: boolean
  }> = []
  const labs: Array<{ id: number; nombre: string; paisOrigen?: string | null; telefono?: string | null }> = [
    { id: 1, nombre: 'Lab Vita', paisOrigen: 'Bolivia', telefono: null },
  ]
  const adminCustomers: Array<{ id: number; nombres: string; apellidos: string; ci?: string | null; nit?: string | null; telefono: string | null; direccion: string | null; correo: string | null }> = [
    { id: 1, nombres: 'Ana', apellidos: 'Pérez', ci: '7845123', nit: '1020304015', telefono: '70012345', direccion: 'Av. Heroínas #120', correo: 'ana@correo.test' },
  ]
  const customerProfile = {
    id: 1, nombres: 'Ana', apellidos: 'Pérez', ci: '7845123', nit: '1020304015',
    telefono: '70012345', direccion: 'Av. Heroínas #120', correo: 'ana@correo.test',
  }
  const productMeta = new Map<number, { imagenUrl?: string | null; loteVencimiento?: string | null; medicamento?: { laboratorioId: number | null; laboratorioNombre: string | null; fechaVencimiento: string | null; accionTerapeutica: string | null } | null }>()
  const adminDiscounts: Array<{ id: number; codigoProducto: number; productoNombre: string; presentacion: string | null; precioVentaCentavos: number; descripcion: string; porcentaje: number; fechaInicio: string; fechaFin: string; estado: 'vigente' | 'programado' | 'vencido' }> = [
    { id: 10, codigoProducto: 101, productoNombre: 'Paracetamol', presentacion: 'Caja', precioVentaCentavos: 600, descripcion: 'Semana de la salud', porcentaje: 20, fechaInicio: '2026-11-01', fechaFin: '2026-12-31', estado: 'vigente' },
  ]
  const adminPayrolls: Array<{ id: number; empleadoId: number; empleadoNombre: string; cargoNombre: string | null; farmacia: number; sueldoBaseCentavos: number; antiguedadCentavos: number; bonosCentavos: number; descuentosCentavos: number; totalCobrarCentavos: number; fechaElaboracion: string; fechaCobro: string | null }> = [
    { id: 20, empleadoId: 30005, empleadoNombre: 'Caja Centro', cargoNombre: 'Atención al cliente', farmacia: 1, sueldoBaseCentavos: 280000, antiguedadCentavos: 20000, bonosCentavos: 15000, descuentosCentavos: 10000, totalCobrarCentavos: 305000, fechaElaboracion: '2026-11-30', fechaCobro: '2026-12-01' },
  ]
  const adminUsers: Array<{ id: number; nombreUsuario: string; empleadoId: number; empleadoNombre: string; rolId: number; rolNombre: string; estado: 'ACTIVO' | 'INACTIVO' }> = [
    { id: 7, nombreUsuario: 'caja.centro', empleadoId: 30005, empleadoNombre: 'Caja Centro', rolId: 2, rolNombre: 'Cajero', estado: 'ACTIVO' },
  ]
  const adminEmployees = [
    { id: 30005, nombreCompleto: 'Caja Centro', cargoId: 1, cargoNombre: 'Atención al cliente', farmacia: 1, farmaciaNombre: 'Sucursal Centro', direccion: 'Av. América', telefono: '70112233', fechaNacimiento: '1998-05-10', fechaIngreso: '2024-02-01', tituloProfesional: 'Auxiliar de Farmacia' },
  ]
  const adminBranches = [
    { id: 1, nombre: 'Sucursal Centro', ciudadId: 1, ciudadNombre: 'Cochabamba', departamento: 'Cochabamba', direccion: 'Dirección de práctica A', telefono: '44223344' },
  ]
  const requests: Array<{ id: number; nombre: string; correo: string; sucursal: number; rol: 'jefe' | 'empleado'; estado: 'pendiente' | 'aprobada' | 'rechazada' }> = [
    { id: 51, nombre: 'Nuevo Operador', correo: 'nuevo@vitafarma.test', sucursal: 1, rol: 'jefe', estado: 'pendiente' },
  ]
  const staff: Array<{
    sub: string; nombre: string; correo: string; rol: 'jefe' | 'empleado'; sucursal: number
    activo: boolean; sePuedeDesactivar: boolean; sePuedeGestionar?: boolean
    turno?: { id: number; nombre: string; horaInicio: string; horaFin: string; fechaInicio: string; fechaFin: string | null } | null
  }> = [
    { sub: '22222222-2222-4222-8222-222222222222', nombre: 'Caja Centro', correo: 'caja.centro@vitafarma.test', rol: 'empleado', sucursal: 1, activo: true, sePuedeDesactivar: true, sePuedeGestionar: true, turno: null },
  ]
  const localCatalog = structuredClone(catalogByBranch)

  await context.route('**/api/v1/comercio/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.replace(/^\/api\/v1\/comercio/, '')
    const method = req.method()

    if (path === '/sucursales' && method === 'GET') {
      return route.fulfill({ json: branches })
    }
    if (path === '/catalogo' && method === 'GET') {
      const branchId = Number(url.searchParams.get('farmacia') ?? '1')
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const rows = (localCatalog[branchId] ?? []).filter(item =>
        !q || `${item.nombre} ${item.codigo} ${item.presentacion}`.toLowerCase().includes(q),
      ).map(item => ({ ...item, imagenUrl: productMeta.get(item.codigo)?.imagenUrl ?? null, fechaVencimiento: productMeta.get(item.codigo)?.loteVencimiento ?? null }))
      return route.fulfill({ json: rows })
    }
    if (path === '/zonas' && method === 'GET') {
      const branchId = Number(url.searchParams.get('farmacia') ?? '1')
      return route.fulfill({ json: zonesByBranch[branchId] ?? [] })
    }
    if (path === '/categorias' && method === 'GET') {
      return route.fulfill({ json: [{ id: 1, nombre: 'Medicamentos' }, { id: 2, nombre: 'Insumos' }, { id: 3, nombre: 'Cuidado personal' }] })
    }
    if (path === '/identidad' && method === 'GET') {
      return route.fulfill({ json: identity })
    }
    if (path === '/pedidos' && method === 'POST') {
      const body = req.postDataJSON() as {
        operacionId: string; farmacia: number; modalidad: 'retiro' | 'envio'; zona?: number; direccion?: string
        items: Array<{ codigo: number; cantidad: number }>; totalEsperadoCentavos: number
      }
      operationIds.push(body.operacionId)
      if (failOrderOnce) {
        failOrderOnce = false
        return route.fulfill({ status: 503, json: { statusCode: 503, code: 'UNAVAILABLE', message: 'Temporal' } })
      }
      const catalog = localCatalog[body.farmacia] ?? []
      const lines = body.items.map(line => {
        const product = catalog.find(p => p.codigo === line.codigo)!
        return { codigo: line.codigo, nombre: product.nombre, cantidad: line.cantidad, precioCentavos: product.precioCentavos }
      })
      const shipping = body.modalidad === 'envio' ? 800 : 0
      const order: OrderRecord = {
        id: 400 + orders.length + 1,
        farmacia: body.farmacia,
        modalidad: body.modalidad,
        estado: 'listo',
        fecha: '2026-11-22T15:00:00Z',
        vence: '2026-11-25T15:00:00Z',
        totalCentavos: lines.reduce((sum, l) => sum + l.precioCentavos * l.cantidad, shipping),
        envioCentavos: shipping,
        ...(body.modalidad === 'retiro' ? { codigoRetiro: '654321' } : { direccion: body.direccion }),
        pago: 'simulado',
        items: lines,
        venta: {
          id: 800 + orders.length + 1,
          farmacia: body.farmacia,
          fecha: '2026-11-22T15:05:00Z',
          canal: 'online',
          totalCentavos: lines.reduce((sum, l) => sum + l.precioCentavos * l.cantidad, shipping),
          items: lines,
        },
      }
      orders.unshift(order)
      return route.fulfill({ status: 201, json: order })
    }
    if (path === '/pedidos' && method === 'GET') {
      return route.fulfill({ json: orders })
    }
    if (path === '/cliente/perfil' && method === 'GET') {
      return route.fulfill({ json: customerProfile })
    }
    if (path === '/cliente/perfil' && method === 'PATCH') {
      const b = req.postDataJSON() as Partial<typeof customerProfile>
      Object.assign(customerProfile, b)
      return route.fulfill({ json: customerProfile })
    }
    if (/^\/pedidos\/\d+\/accion$/.test(path) && method === 'POST') {
      const id = Number(path.split('/')[2])
      const body = req.postDataJSON() as { accion: string; codigoRetiro?: string }
      const order = orders.find(o => o.id === id)
      if (!order) return route.fulfill({ status: 404, json: { message: 'No encontrado' } })
      if (body.accion === 'cancelar') {
        order.estado = 'cancelado'
        order.pago = 'revertido'
      } else if (body.accion === 'tomar') {
        order.estado = 'en_preparacion'
        order.asignado = '11111111-1111-4111-8111-111111111111'
      } else if (body.accion === 'preparar') {
        order.estado = 'listo'
        order.codigoRetiro = '654321'
      } else if (body.accion === 'entregar') {
        order.estado = 'entregado'
        order.venta = {
          id: 901, farmacia: order.farmacia, fecha: '2026-11-22T16:00:00Z',
          canal: 'online', totalCentavos: order.totalCentavos, items: order.items,
        }
      }
      return route.fulfill({ status: 201, json: order })
    }
    if (path === '/cola' && method === 'GET') {
      return route.fulfill({ json: orders })
    }
    if (path === '/caja' && method === 'POST') {
      const body = req.postDataJSON() as { farmacia: number; items: Array<{ codigo: number; cantidad: number }>; totalEsperadoCentavos: number; cliente?: number }
      const catalog = localCatalog[body.farmacia] ?? []
      const lines = body.items.map(line => {
        const product = catalog.find(p => p.codigo === line.codigo)!
        return { codigo: line.codigo, nombre: product.nombre, cantidad: line.cantidad, precioCentavos: product.precioCentavos }
      })
      const foundClient = body.cliente ? adminCustomers.find(c => c.id === body.cliente) : undefined
      const newSale = {
        id: 700 + sales.length + 1,
        farmacia: body.farmacia,
        clienteNombre: foundClient ? `${foundClient.nombres} ${foundClient.apellidos}`.trim() : undefined,
        clienteCi: foundClient?.ci ?? null,
        clienteNit: foundClient?.nit ?? null,
        fecha: '2026-11-22T16:10:00Z',
        canal: 'presencial' as const,
        totalCentavos: body.totalEsperadoCentavos,
        empleadoNombre: 'Jefatura Centro',
        items: lines,
      }
      sales.unshift(newSale)
      return route.fulfill({ status: 201, json: newSale })
    }
    if (path === '/caja/clientes' && method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const matches = adminCustomers
        .filter(c => !q || `${c.nombres} ${c.apellidos} ${c.ci ?? ''} ${c.nit ?? ''} ${c.correo ?? ''} ${c.id}`.toLowerCase().includes(q))
        .map(c => ({ id: c.id, nombre: `${c.nombres} ${c.apellidos}`.trim(), ci: c.ci ?? null, nit: c.nit ?? null, telefono: c.telefono, correo: c.correo }))
      return route.fulfill({ json: matches })
    }
    if (path === '/caja/clientes' && method === 'POST') {
      const b = req.postDataJSON() as { nombres: string; apellidos: string; ci?: string | null; nit?: string | null; telefono?: string | null }
      const row = { id: 100 + adminCustomers.length + 1, nombres: b.nombres, apellidos: b.apellidos, ci: b.ci ?? null, nit: b.nit ?? null, telefono: b.telefono ?? null, direccion: null, correo: null }
      adminCustomers.unshift(row)
      return route.fulfill({ status: 201, json: { id: row.id, nombre: `${row.nombres} ${row.apellidos}`.trim(), ci: row.ci, nit: row.nit, telefono: row.telefono } })
    }
    if (path === '/historial' && method === 'GET') {
      return route.fulfill({
        json: {
          ventas: sales,
          ranking: [{ farmacia: 1, nombre: 'Sucursal Centro', totalCentavos: sales.reduce((s, v) => s + v.totalCentavos, 0), unidades: 2, ventas: sales.length }],
        },
      })
    }
    if (path === '/movimientos' && method === 'GET') {
      return route.fulfill({ json: movements })
    }
    if (path === '/stock' && method === 'POST') {
      const body = req.postDataJSON() as { farmacia: number; codigo: number; cantidad: number; motivo: string; fechaVencimiento?: string | null }
      const prod = (localCatalog[body.farmacia] ?? []).find(p => p.codigo === body.codigo)
      if (prod) prod.disponible = Math.max(0, prod.disponible + body.cantidad)
      if (body.cantidad > 0 && body.fechaVencimiento) {
        const prev = productMeta.get(body.codigo) ?? {}
        productMeta.set(body.codigo, { ...prev, loteVencimiento: body.fechaVencimiento })
      }
      const entry = { id: movements.length + 1, farmacia: body.farmacia, codigo: body.codigo, productoNombre: prod?.nombre, cantidad: body.cantidad, motivo: body.motivo, fecha: '2026-11-22T16:20:00Z', actor: 'jefe' }
      movements.unshift(entry)
      return route.fulfill({ status: 201, json: entry })
    }
    if (path === '/stock/envios' && method === 'GET') {
      const branchId = Number(url.searchParams.get('farmacia') ?? '1')
      return route.fulfill({ json: shipments.filter(s => s.farmacia === branchId) })
    }
    if (path === '/stock/envios' && method === 'POST') {
      const body = req.postDataJSON() as { farmacia: number; codigo: number; cantidad: number; motivo: string; fechaVencimiento?: string | null; codigoLote?: string | null }
      const prod = (localCatalog[body.farmacia] ?? []).find(p => p.codigo === body.codigo)
      const created = {
        id: 300 + shipments.length + 1,
        farmacia: body.farmacia,
        codigo: body.codigo,
        productoNombre: prod?.nombre ?? `Producto ${body.codigo}`,
        presentacion: prod?.presentacion ?? null,
        cantidad: body.cantidad,
        motivo: body.motivo,
        estado: 'pendiente' as const,
        fechaEnvio: '2026-11-22T16:25:00Z',
        fechaVencimiento: body.fechaVencimiento ?? null,
        codigoLote: body.codigoLote ?? null,
        enviadoPor: 'sup-1',
        enviadoPorNombre: identity.nombre,
        resueltoPor: null,
        resueltoPorNombre: null,
        fechaResolucion: null,
        observacion: null,
      }
      shipments.unshift(created)
      return route.fulfill({ status: 201, json: created })
    }
    if (/^\/stock\/envios\/\d+$/.test(path) && method === 'DELETE') {
      const id = Number(path.split('/').pop())
      const idx = shipments.findIndex(s => s.id === id && s.estado === 'pendiente')
      if (idx < 0) return route.fulfill({ status: 409, json: { message: 'Ya resuelto' } })
      shipments.splice(idx, 1)
      return route.fulfill({ json: { id, eliminado: true } })
    }
    if (/^\/stock\/envios\/\d+$/.test(path) && method === 'PATCH') {
      const id = Number(path.split('/').pop())
      const body = req.postDataJSON() as { estado: 'recibido' | 'rechazado'; observacion?: string }
      const target = shipments.find(s => s.id === id)
      if (!target) return route.fulfill({ status: 404, json: { message: 'No encontrado' } })
      target.estado = body.estado
      target.observacion = body.observacion ?? null
      target.resueltoPor = 'jefe-1'
      target.resueltoPorNombre = identity.nombre
      target.fechaResolucion = '2026-11-22T16:30:00Z'
      if (body.estado === 'recibido') {
        const prod = (localCatalog[target.farmacia] ?? []).find(p => p.codigo === target.codigo)
        if (prod) prod.disponible += target.cantidad
        if (target.fechaVencimiento) {
          const prev = productMeta.get(target.codigo) ?? {}
          productMeta.set(target.codigo, { ...prev, loteVencimiento: target.fechaVencimiento })
        }
        movements.unshift({
          id: movements.length + 1, farmacia: target.farmacia, codigo: target.codigo,
          productoNombre: target.productoNombre, cantidad: target.cantidad,
          motivo: `Recepción envío #${target.id}: ${target.motivo}`, fecha: target.fechaResolucion, actor: 'jefe-1',
        })
      }
      return route.fulfill({ json: target })
    }
    if (path === '/productos' && method === 'POST') {
      const body = req.postDataJSON() as { farmacia: number; categoria: number; nombre: string; presentacion: string; precioCentavos: number; laboratorioId?: number | null; accionTerapeutica?: string | null; imagenUrl?: string | null }
      const created = { codigo: 100501, nombre: body.nombre, presentacion: body.presentacion, precioCentavos: body.precioCentavos, disponible: 0 }
      localCatalog[body.farmacia]?.push(created)
      const lab = body.laboratorioId ? labs.find(l => l.id === body.laboratorioId) : undefined
      productMeta.set(created.codigo, {
        imagenUrl: body.imagenUrl ?? null,
        medicamento: (body.laboratorioId || body.accionTerapeutica)
          ? { laboratorioId: body.laboratorioId ?? null, laboratorioNombre: lab?.nombre ?? null, fechaVencimiento: null, accionTerapeutica: body.accionTerapeutica ?? null }
          : null,
      })
      return route.fulfill({ status: 201, json: { ...created, imagenUrl: body.imagenUrl ?? null } })
    }
    if (path === '/accesos/solicitudes' && method === 'GET') {
      return route.fulfill({ json: { solicitudes: requests } })
    }
    if (/^\/accesos\/solicitudes\/\d+$/.test(path) && method === 'PATCH') {
      const id = Number(path.split('/').pop())
      const body = req.postDataJSON() as { estado: 'aprobada' | 'rechazada' }
      const target = requests.find(r => r.id === id)
      if (target) target.estado = body.estado
      return route.fulfill({ json: { id, estado: body.estado } })
    }
    if (path === '/accesos/personal' && method === 'GET') {
      return route.fulfill({ json: { personal: staff } })
    }
    if (/^\/accesos\/personal\/[^/]+$/.test(path) && method === 'PATCH') {
      const targetSub = path.split('/').pop()!
      const body = req.postDataJSON() as { sucursal: number; activo: boolean }
      const member = staff.find(s => s.sub === targetSub)
      if (!member) return route.fulfill({ status: 404, json: { message: 'No encontrado' } })
      member.activo = body.activo
      member.sePuedeDesactivar = body.activo
      return route.fulfill({ json: { sub: targetSub, sucursal: body.sucursal, activo: body.activo } })
    }
    if (/^\/accesos\/personal\/[^/]+$/.test(path) && method === 'DELETE') {
      const targetSub = path.split('/').pop()!
      const idx = staff.findIndex(s => s.sub === targetSub)
      if (idx < 0) return route.fulfill({ status: 404, json: { message: 'No encontrado' } })
      staff.splice(idx, 1)
      return route.fulfill({ json: { sub: targetSub, sucursal: 1, eliminado: true, historicoConservado: false } })
    }
    if (path === '/accesos/turnos' && method === 'GET') {
      return route.fulfill({ json: { turnos, asignaciones } })
    }
    if (path === '/accesos/turnos/asignar' && method === 'POST') {
      const body = req.postDataJSON() as { sucursal: number; empleadoSub: string; turnoId: number; fechaInicio: string; fechaFin?: string }
      const emp = staff.find(s => s.sub === body.empleadoSub)
      const shift = turnos.find(t => t.id === body.turnoId)
      if (!emp || !shift) return route.fulfill({ status: 404, json: { message: 'No encontrado' } })
      const assigned = {
        id: 800 + asignaciones.length + 1,
        empleadoSub: emp.sub,
        empleadoNombre: emp.nombre,
        empleadoRol: emp.rol,
        turnoId: shift.id,
        turnoNombre: shift.nombre,
        horaInicio: shift.horaInicio,
        horaFin: shift.horaFin,
        fechaInicio: body.fechaInicio,
        fechaFin: body.fechaFin ?? null,
        estado: 'vigente' as const,
        vigente: true,
      }
      asignaciones.unshift(assigned)
      emp.turno = { id: shift.id, nombre: shift.nombre, horaInicio: shift.horaInicio, horaFin: shift.horaFin, fechaInicio: body.fechaInicio, fechaFin: body.fechaFin ?? null }
      return route.fulfill({ status: 201, json: assigned })
    }
    if (/^\/accesos\/turnos\/\d+$/.test(path) && method === 'DELETE') {
      const id = Number(path.split('/').pop())
      const idx = asignaciones.findIndex(a => a.id === id)
      if (idx >= 0) asignaciones.splice(idx, 1)
      return route.fulfill({ json: { id, eliminado: true } })
    }
    if (path === '/admin/referencias' && method === 'GET') {
      return route.fulfill({
        json: {
          categorias: [{ id: 1, nombre: 'Medicamentos' }, { id: 2, nombre: 'Insumos' }],
          laboratorios: labs,
          cargos: [{ id: 1, nombre: 'Atención al cliente', sueldoBaseCentavos: 280000 }, { id: 2, nombre: 'Jefe de sucursal', sueldoBaseCentavos: 450000 }],
          roles: [{ id: 1, nombre: 'Administrador', descripcion: null }, { id: 2, nombre: 'Cajero', descripcion: null }],
          ciudades: [{ id: 1, nombre: 'Cochabamba', departamento: 'Cochabamba' }],
          empleados: [{ id: 30005, nombre: 'Caja Centro', farmacia: 1, cargoId: 1, cargoNombre: 'Atención al cliente', sueldoBaseCargoCentavos: 280000 }],
        },
      })
    }
    if (path === '/admin/laboratorios' && method === 'POST') {
      const b = req.postDataJSON() as { nombre: string; paisOrigen?: string | null; telefono?: string | null }
      if (labs.some(l => l.nombre.toLowerCase() === b.nombre.trim().toLowerCase())) {
        return route.fulfill({ status: 409, json: { message: 'Ya existe un laboratorio con ese nombre.' } })
      }
      const created = { id: 10 + labs.length + 1, nombre: b.nombre.trim(), paisOrigen: b.paisOrigen ?? null, telefono: b.telefono ?? null }
      labs.push(created)
      return route.fulfill({ status: 201, json: created })
    }
    if (path === '/admin/clientes' && method === 'GET') return route.fulfill({ json: adminCustomers })
    if (path === '/admin/clientes' && method === 'POST') {
      const b = req.postDataJSON() as { nombres: string; apellidos: string; ci?: string | null; nit?: string | null; telefono?: string | null; direccion?: string | null; correo?: string | null }
      const row = { id: 100 + adminCustomers.length + 1, nombres: b.nombres, apellidos: b.apellidos, ci: b.ci ?? null, nit: b.nit ?? null, telefono: b.telefono ?? null, direccion: b.direccion ?? null, correo: b.correo ?? null }
      adminCustomers.unshift(row)
      return route.fulfill({ status: 201, json: row })
    }
    if (/^\/admin\/clientes\/\d+$/.test(path) && method === 'DELETE') {
      const id = Number(path.split('/').pop())
      const idx = adminCustomers.findIndex(c => c.id === id)
      if (idx >= 0) adminCustomers.splice(idx, 1)
      return route.fulfill({ json: { id, eliminado: true } })
    }
    if (path === '/admin/descuentos' && method === 'GET') return route.fulfill({ json: adminDiscounts })
    if (path === '/admin/descuentos' && method === 'POST') {
      const b = req.postDataJSON() as { codigoProducto: number; descripcion: string; porcentaje: number; fechaInicio: string; fechaFin: string }
      const prod = (localCatalog[1] ?? []).find(p => p.codigo === b.codigoProducto)
      const row = { id: 10 + adminDiscounts.length + 1, codigoProducto: b.codigoProducto, productoNombre: prod?.nombre ?? 'Producto', presentacion: prod?.presentacion ?? null, precioVentaCentavos: prod?.precioCentavos ?? 600, descripcion: b.descripcion, porcentaje: b.porcentaje, fechaInicio: b.fechaInicio, fechaFin: b.fechaFin, estado: 'vigente' as const }
      adminDiscounts.unshift(row)
      return route.fulfill({ status: 201, json: row })
    }
    if (/^\/admin\/descuentos\/\d+$/.test(path) && method === 'DELETE') {
      const id = Number(path.split('/').pop())
      const idx = adminDiscounts.findIndex(d => d.id === id)
      if (idx >= 0) adminDiscounts.splice(idx, 1)
      return route.fulfill({ json: { id, eliminado: true } })
    }
    if (path === '/admin/planillas' && method === 'GET') return route.fulfill({ json: adminPayrolls })
    if (path === '/admin/planillas' && method === 'POST') {
      const b = req.postDataJSON() as { empleadoId: number; farmacia: number; sueldoBaseCentavos: number; antiguedadCentavos: number; bonosCentavos: number; descuentosCentavos: number; fechaElaboracion: string; fechaCobro?: string | null }
      const row = { id: 20 + adminPayrolls.length + 1, empleadoId: b.empleadoId, empleadoNombre: 'Caja Centro', cargoNombre: 'Atención al cliente', farmacia: b.farmacia, sueldoBaseCentavos: b.sueldoBaseCentavos, antiguedadCentavos: b.antiguedadCentavos, bonosCentavos: b.bonosCentavos, descuentosCentavos: b.descuentosCentavos, totalCobrarCentavos: b.sueldoBaseCentavos + b.antiguedadCentavos + b.bonosCentavos - b.descuentosCentavos, fechaElaboracion: b.fechaElaboracion, fechaCobro: b.fechaCobro ?? null }
      adminPayrolls.unshift(row)
      return route.fulfill({ status: 201, json: row })
    }
    if (path === '/admin/usuarios' && method === 'GET') return route.fulfill({ json: adminUsers })
    if (path === '/admin/usuarios' && method === 'POST') {
      const b = req.postDataJSON() as { nombreUsuario: string; empleadoId: number; rolId: number; estado: 'ACTIVO' | 'INACTIVO' }
      const row = { id: 50 + adminUsers.length + 1, nombreUsuario: b.nombreUsuario, empleadoId: b.empleadoId, empleadoNombre: 'Caja Centro', rolId: b.rolId, rolNombre: 'Cajero', estado: b.estado }
      adminUsers.unshift(row)
      return route.fulfill({ status: 201, json: row })
    }
    if (path === '/admin/productos' && method === 'GET') {
      const branchId = Number(url.searchParams.get('farmacia') ?? '1')
      return route.fulfill({
        json: (localCatalog[branchId] ?? []).map(p => {
          const meta = productMeta.get(p.codigo)
          return {
            codigo: p.codigo, nombre: p.nombre, presentacion: p.presentacion, descripcion: null,
            categoriaId: 1, categoriaNombre: 'Medicamentos', precioCompraCentavos: 350, precioVentaCentavos: p.precioCentavos,
            stock: p.disponible,
            loteVencimiento: meta?.loteVencimiento ?? null,
            imagenUrl: meta?.imagenUrl ?? null,
            medicamento: meta?.medicamento ?? null,
          }
        }),
      })
    }
    if (/^\/admin\/productos\/\d+$/.test(path) && method === 'PATCH') {
      const code = Number(path.split('/').pop())
      const b = req.postDataJSON() as { farmacia: number; nombre: string; precioVentaCentavos: number; imagenUrl?: string | null }
      const prod = (localCatalog[b.farmacia] ?? []).find(p => p.codigo === code)
      if (prod) { prod.nombre = b.nombre; prod.precioCentavos = b.precioVentaCentavos }
      if ('imagenUrl' in b) {
        const prev = productMeta.get(code) ?? {}
        productMeta.set(code, { ...prev, imagenUrl: b.imagenUrl ?? null })
      }
      return route.fulfill({ json: { codigo: code } })
    }
    if (/^\/admin\/productos\/\d+$/.test(path) && method === 'DELETE') {
      const code = Number(path.split('/').pop())
      const branchId = Number(url.searchParams.get('farmacia') ?? '1')
      const list = localCatalog[branchId] ?? []
      const idx = list.findIndex(p => p.codigo === code)
      if (idx >= 0) list.splice(idx, 1)
      productMeta.delete(code)
      return route.fulfill({ json: { codigo: code, eliminado: true } })
    }
    if (path === '/admin/empleados' && method === 'GET') return route.fulfill({ json: adminEmployees })
    if (path === '/admin/sucursales' && method === 'GET') return route.fulfill({ json: adminBranches })
    return route.fulfill({ status: 404, json: { message: 'Ruta de comercio no simulada: ' + path } })
  })

  return { operationIds, orders, sales, movements, shipments, requests, asignaciones }
}

async function seedAuth(page: Page) {
  await page.addInitScript(({ key, session }) => {
    window.localStorage.setItem(key, JSON.stringify(session))
  }, { key: storageKey, session: testSession() })
}

test('catálogo renderiza imágenes reales sin fondo para cada medicamento y elimina el modelo 3D', async ({ page, context }) => {
  await mockCommerceApi(context)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })

  await page.goto('/')
  await expect(page).toHaveTitle('VitaFarma · Farmacia en línea')
  await expect(page.getByRole('heading', { name: 'Tu farmacia en línea.' })).toBeVisible()
  await expect(page.getByText(/precios accesibles/i)).toBeVisible()
  await expect(page.locator('.vf-product')).toHaveCount(12)

  // Verificar ola 3D de Blender en video continuo (sin líneas 2D superpuestas) y scroll suave
  await expect(page.locator('.vf-hero .vf-wave-backdrop')).toHaveAttribute('data-wave-animated', 'true')
  await expect(page.locator('.vf-wave-canvas')).toHaveCount(0)
  const waveVideo = page.locator('.vf-hero .vf-wave-video')
  await expect(waveVideo).toHaveCount(1)
  const videoBox = await waveVideo.boundingBox()
  expect(videoBox!.width).toBeGreaterThan(200)
  expect(videoBox!.height).toBeGreaterThan(200)
  const videoSources = await waveVideo.locator('source').evaluateAll(els =>
    els.map(el => el.getAttribute('src')),
  )
  expect(videoSources).toEqual(['/images/hero-wave.webm', '/images/hero-wave.mp4'])
  await page.getByRole('link', { name: 'Ver productos' }).click()
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 2500 }).toBeGreaterThan(250)
  await page.evaluate(() => window.scrollTo(0, 0))

  // Verificar ausencia total de los dibujos CSS anteriores y de cualquier vitrina/modelo 3D
  await expect(page.locator('.vf-pack-scene')).toHaveCount(0)
  await expect(page.locator('.vf-stage3d')).toHaveCount(0)
  await expect(page.getByText('Ver envase 3D')).toHaveCount(0)
  await expect(page.locator('.commerce-preview')).toHaveCount(0)
  await expect(page.locator('.commerce-model')).toHaveCount(0)

  // Decodificar y validar el póster 3D de Blender y las 12 imágenes ovaladas de productos
  const imageReport = await page.evaluate(async () => {
    const hero = document.querySelector<HTMLImageElement>('.vf-hero-wave')!
    await hero.decode()
    const productImgs = [...document.querySelectorAll<HTMLImageElement>('.vf-product-media img')]
    for (const img of productImgs) {
      img.loading = 'eager'
      await img.decode()
    }
    const ovalRadius = getComputedStyle(document.querySelector('.vf-product-media')!).borderRadius
    return {
      heroLoaded: hero.complete && hero.naturalWidth === 1280 && hero.naturalHeight === 720,
      heroCurrentSrc: hero.currentSrc,
      productCount: productImgs.length,
      ovalRadius,
      allLoaded: productImgs.every(img => img.complete && img.naturalWidth === 440 && img.naturalHeight === 340),
      uniqueSources: new Set(productImgs.map(img => new URL(img.src).pathname)).size,
      allUnderProductsDir: productImgs.every(img => new URL(img.src).pathname.startsWith('/images/productos/') && img.src.endsWith('.webp')),
    }
  })

  expect(imageReport.heroLoaded).toBe(true)
  expect(imageReport.heroCurrentSrc).toContain('/images/hero-wave.webp')
  expect(imageReport.productCount).toBe(12)
  expect(imageReport.ovalRadius).toBe('999px')
  expect(imageReport.allLoaded).toBe(true)
  expect(imageReport.uniqueSources).toBe(12)
  expect(imageReport.allUnderProductsDir).toBe(true)
  expect(errors).toEqual([])
})

test('búsqueda, filtros por presentación, carrito, límites y cambio de sucursal con confirmación', async ({ page, context }) => {
  await mockCommerceApi(context)
  await page.goto('/')
  await expect(page.locator('.vf-product')).toHaveCount(12)

  // Búsqueda sin coincidencias y recuperación
  await page.getByRole('searchbox', { name: 'Buscar productos' }).fill('inexistente-xyz')
  await page.getByRole('button', { name: 'Buscar productos' }).click()
  await expect(page.getByText('No encontramos productos para esa búsqueda.')).toBeVisible()
  await page.getByRole('button', { name: 'Ver todos los productos' }).click()
  await expect(page.locator('.vf-product')).toHaveCount(12)

  // Filtros rápidos por presentación
  const frascos = page.getByRole('button', { name: 'Frascos', exact: true })
  await frascos.click()
  await expect(frascos).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.vf-product')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Protector solar' })).toBeVisible()

  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  await expect(page.locator('.vf-product')).toHaveCount(12)

  // Agregar al carrito, respetar límite de stock, abrir drawer y eliminar
  const addThermometer = page.getByRole('button', { name: 'Agregar Termómetro' })
  await addThermometer.click()
  await expect(addThermometer).toBeDisabled()
  const cartTrigger = page.getByRole('button', { name: /^Carrito/ })
  await expect(cartTrigger).toHaveText(/Carrito\s*1/)

  await cartTrigger.click()
  const drawer = page.getByRole('dialog', { name: 'Tu carrito' })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'Añadir una unidad de Termómetro' })).toBeDisabled()
  await drawer.getByRole('button', { name: 'Eliminar Termómetro del carrito' }).click()
  await expect(drawer.getByRole('heading', { name: 'Tu carrito está vacío' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(cartTrigger).toBeFocused()

  // Cambio de sucursal con carrito activo
  await page.getByRole('button', { name: 'Agregar Paracetamol' }).click()
  const branchSelect = page.getByRole('combobox', { name: /Sucursal/ })
  await branchSelect.selectOption('2')
  await expect(page.getByRole('alert')).toContainText('se vaciará tu carrito')
  await page.getByRole('button', { name: 'Mantener sucursal' }).click()
  await expect(cartTrigger).toHaveText(/Carrito\s*1/)

  await branchSelect.selectOption('2')
  await page.getByRole('button', { name: 'Cambiar sucursal' }).click()
  await expect(cartTrigger).toHaveText(/Carrito\s*0/)
  // Producto nuevo en Sucursal Norte (código 999) recibe imagen transparente de respaldo por palabra clave
  await expect(page.getByRole('heading', { name: 'Ibuprofeno 400 mg' })).toBeVisible()
  const fallbackLoaded = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.vf-product-media img')]
    for (const img of imgs) { img.loading = 'eager'; await img.decode() }
    return imgs.every(img => img.complete && img.naturalWidth > 0)
  })
  expect(fallbackLoaded).toBe(true)
})

test('checkout completo: ingreso, envío con tarifa, reintento idempotente, comprobante y cancelación', async ({ page, context }) => {
  const api = await mockCommerceApi(context, { failFirstOrder: true })
  await page.goto('/')
  await page.getByRole('button', { name: 'Agregar Cinta médica' }).click()
  await page.getByRole('button', { name: /^Carrito/ }).click()
  await page.getByRole('link', { name: 'Ingresar para comprar' }).click()

  await expect(page).toHaveURL(/\/tienda\/entrar\?volver=carrito/)
  await page.getByLabel('Correo electrónico').fill(testEmail)
  await page.getByLabel('Contraseña', { exact: true }).fill(testPassword)
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click()

  await expect(page).toHaveURL(/\/tienda\?carrito=1/)
  const drawer = page.getByRole('dialog', { name: 'Tu carrito' })
  await expect(drawer.getByText('Cinta médica', { exact: true })).toBeVisible()

  // Comparar total entre retiro y envío
  const totalLabel = drawer.locator('.commerce-total strong')
  const pickupTotal = await totalLabel.textContent()
  await drawer.getByLabel('Envío a domicilio').check()
  await drawer.getByLabel('Zona de entrega').selectOption('10')
  await expect(totalLabel).not.toHaveText(pickupTotal!)
  await drawer.getByLabel('Retiro en sucursal').check()
  await expect(totalLabel).toHaveText(pickupTotal!)

  // Primer envío falla con 503 → reintento idempotente con mismo operacionId
  await drawer.getByRole('button', { name: /Pagar · simulación/ }).click()
  await expect(drawer.getByRole('button', { name: 'Verificar el pago' })).toBeVisible()
  await drawer.getByRole('button', { name: 'Verificar el pago' }).click()

  expect(api.operationIds).toHaveLength(2)
  expect(api.operationIds[0]).toBe(api.operationIds[1])

  // Redirección a Mis pedidos, código de retiro, comprobante sin recortes y cancelación
  await expect(page).toHaveURL(/\/tienda\/pedidos\?pedido=401/)
  const card = page.locator('#pedido-401')
  await expect(card.locator('.commerce-pickup-code strong')).toHaveText('654321')
  await card.getByRole('button', { name: /Ver comprobante/ }).click()
  const receipt = page.getByRole('dialog')
  await expect(receipt).toBeVisible()
  await expect(receipt).toContainText('Comprobante de compra / Factura')
  await expect(receipt).toContainText('Sucursal Centro')
  await expect(receipt).not.toContainText('Comprobante interno de práctica')
  await expect(receipt.getByRole('button', { name: /Imprimir/ })).toBeVisible()

  // Verificar que ningún elemento del comprobante se recorte contra los bordes en pantalla
  const noClip = await page.evaluate(() => {
    const dlg = document.querySelector<HTMLDialogElement>('dialog.commerce-receipt[open]')!
    const box = dlg.getBoundingClientRect()
    const cells = [...dlg.querySelectorAll('.vf-receipt-table td, .vf-receipt-grand-total strong, .vf-receipt-footnote')]
    return cells.every(el => {
      const r = el.getBoundingClientRect()
      return r.left >= box.left + 8 && r.right <= box.right - 8 && r.bottom <= box.bottom
    })
  })
  expect(noClip).toBe(true)

  await receipt.getByRole('button', { name: 'Cerrar comprobante' }).click()
  await expect(receipt).toBeHidden()

  await card.getByRole('button', { name: 'Cancelar pedido' }).click()
  await card.getByRole('button', { name: 'Confirmar cancelación' }).click()
  await expect(card.getByText('Cancelado')).toBeVisible()
  await expect(card.getByText('Importe revertido por cancelación o devolución')).toBeVisible()

  // Cerrar sesión desde Mis pedidos siempre redirige a la portada principal /
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(`${commerceOrigin}/`)
})

test('el carrito de invitado queda vinculado al cliente al volver del acceso', async ({ page, context }) => {
  await mockCommerceApi(context)
  await page.goto('/')
  await page.getByRole('button', { name: 'Agregar Cinta médica' }).click()
  const cart = page.getByRole('button', { name: /^Carrito/ })
  await cart.click()
  await page.getByRole('link', { name: 'Ingresar para comprar' }).click()
  await expect(page.getByRole('heading', { name: 'Tu cuenta VitaFarma' })).toBeVisible()
  await page.getByRole('button', { name: 'Crear una cuenta' }).click()
  await expect(page.getByLabel('Contraseña', { exact: true })).toHaveAttribute('autocomplete', 'new-password')
  await page.getByRole('button', { name: 'Ya tengo cuenta' }).click()
  await page.getByLabel('Correo electrónico').fill(testEmail)
  await page.getByLabel('Contraseña', { exact: true }).fill(testPassword)
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click()
  await expect(page.getByRole('button', { name: /Pagar · simulación/ })).toBeEnabled()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.getByRole('link', { name: 'Mi cuenta' })).toBeVisible()
  await expect(cart).toHaveText(/Carrito\s*0/)
  await page.reload()
  await expect(cart).toHaveText(/Carrito\s*0/)
})

test('el enlace interno permite solicitar ingreso o abrir operaciones con una cuenta de personal', async ({ page, context }) => {
  await mockCommerceApi(context, { identity: { tipo: 'personal', nombre: 'Caja Centro',
    sucursales: [{ id: 1, nombre: 'Sucursal Centro', departamento: 'Cochabamba', rol: 'empleado' }] } })
  await page.goto('/equipo/entrar')
  await expect(page.getByRole('heading', { name: 'Acceso del personal' })).toBeVisible()
  await page.getByRole('link', { name: 'Solicitar ingreso' }).click()
  await expect(page.getByRole('heading', { name: 'Solicitar acceso a una sucursal' })).toBeVisible()
  await page.goto('/equipo/entrar')
  await page.getByLabel('Correo electrónico').fill(testEmail)
  await page.getByLabel('Contraseña', { exact: true }).fill(testPassword)
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click()
  await expect(page).toHaveURL(/\/operaciones$/)
  await expect(page.getByRole('button', { name: 'Caja presencial' })).toBeVisible()
})

test('operaciones de empleado: tomar, preparar, entregar, venta presencial y redirección al salir', async ({ page, context }) => {
  await seedAuth(page)
  const api = await mockCommerceApi(context, {
    identity: {
      tipo: 'personal',
      nombre: 'Caja Centro',
      sucursales: [{ id: 1, nombre: 'Sucursal Centro', departamento: 'Cochabamba', rol: 'empleado' }],
    },
  })
  api.orders.push({
    id: 501, farmacia: 1, modalidad: 'retiro', estado: 'confirmado', fecha: '2026-11-22T15:30:00Z',
    totalCentavos: 600, envioCentavos: 0, pago: 'simulado',
    items: [{ codigo: 101, nombre: 'Paracetamol', cantidad: 1, precioCentavos: 600 }],
  })

  await page.goto(`${commerceOrigin}/operaciones`)
  await expect(page.getByRole('heading', { name: 'Operaciones de sucursal' })).toBeVisible()
  const orderCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Pedido #501' }) })
  await orderCard.getByRole('button', { name: 'Tomar pedido' }).click()
  await orderCard.getByRole('button', { name: 'Marcar como listo' }).click()
  await orderCard.getByRole('button', { name: 'Registrar retiro' }).click()
  await orderCard.getByLabel('Código de retiro').fill('654321')
  await orderCard.getByRole('button', { name: 'Confirmar retiro' }).click()
  await expect(orderCard.getByText('Entregado')).toBeVisible()

  // Caja presencial (exclusiva de empleado): búsqueda de cliente por CI/NIT y comprobante con CI/NIT
  await page.getByRole('button', { name: 'Caja presencial' }).click()
  await expect(page.getByRole('heading', { name: 'Caja presencial' })).toBeVisible()
  await page.getByLabel('Buscar cliente (CI, NIT o nombre)').fill('7845123')
  await page.getByRole('button', { name: 'Buscar ficha' }).click()
  await expect(page.getByText('CI: 7845123 · NIT: 1020304015')).toBeVisible()
  await page.getByRole('button', { name: 'Seleccionar' }).click()
  await expect(page.getByRole('button', { name: 'Quitar cliente' })).toBeVisible()
  await page.getByRole('button', { name: 'Agregar Paracetamol' }).click()
  await page.getByRole('button', { name: 'Confirmar venta' }).click()
  const cashReceipt = page.getByRole('dialog')
  await expect(cashReceipt).toBeVisible()
  await expect(cashReceipt).toContainText('Ana Pérez')
  await expect(cashReceipt).toContainText('CI: 7845123')
  await expect(cashReceipt).toContainText('NIT: 1020304015')
  await page.getByRole('button', { name: 'Cerrar comprobante' }).click()

  // Cerrar sesión redirige directo a /
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(`${commerceOrigin}/`)
})

test('jefe de sucursal: solo gestiona pedidos (sin caja ni historial), confirma envíos de stock y asigna turnos', async ({ page, context }, info) => {
  await seedAuth(page)
  const api = await mockCommerceApi(context, {
    identity: {
      tipo: 'personal',
      nombre: 'Jefatura Centro',
      sucursales: [{ id: 1, nombre: 'Sucursal Centro', departamento: 'Cochabamba', rol: 'jefe' }],
    },
  })
  api.orders.push({
    id: 510, farmacia: 1, modalidad: 'retiro', estado: 'confirmado', fecha: '2026-11-22T15:30:00Z',
    totalCentavos: 600, envioCentavos: 0, pago: 'simulado',
    items: [{ codigo: 101, nombre: 'Paracetamol', cantidad: 1, precioCentavos: 600 }],
  })

  await page.goto(`${commerceOrigin}/operaciones`)
  await expect(page.getByRole('heading', { name: 'Operaciones de sucursal' })).toBeVisible()
  // Jefe NO tiene Caja presencial ni Historial de ventas
  await expect(page.getByRole('button', { name: 'Caja presencial' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Historial de ventas' })).toHaveCount(0)
  // En Pedidos solo gestiona (no aparece Tomar pedido)
  const orderCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Pedido #510' }) })
  await expect(orderCard.getByRole('button', { name: 'Tomar pedido' })).toHaveCount(0)
  await expect(orderCard.getByRole('button', { name: 'Cancelar pedido' })).toBeVisible()

  // Confirmar envío de stock pendiente con fecha de vencimiento/lote y retirar producto erróneo de stock
  await page.getByRole('button', { name: 'Stock y catálogo' }).click()
  await page.mouse.move(700, 300)
  await expect(page.getByText(/Envío #301 · Paracetamol/)).toBeVisible()
  await expect(page.getByText(/Vence: 2028-06-30/)).toBeVisible()
  await expect(page.getByText(/Lote: LOT-2026-01/)).toBeVisible()
  await expect.poll(async () => (await page.locator('.vf-ops-rail').boundingBox())?.width ?? 999).toBeLessThanOrEqual(66)
  await page.screenshot({ path: info.outputPath('operaciones-jefe-stock-1280.png'), fullPage: true })
  await page.getByRole('button', { name: 'Confirmar recepción' }).click()
  await expect(page.getByText(/Recepción confirmada: envío #301/)).toBeVisible()

  const stockedRow = page.getByRole('region', { name: 'Tabla de existencias en sucursal' })
    .getByRole('row')
    .filter({ hasText: 'Paracetamol' })
  await stockedRow.getByRole('button', { name: 'Quitar de stock' }).click()
  await page.getByRole('button', { name: 'Confirmar retiro a 0' }).click()
  await expect(page.getByText(/Stock de Paracetamol \(#101\) llevado a 0 en esta sucursal\./)).toBeVisible()

  // Asignar y eliminar turno, luego desactivar → reactivar → eliminar cuenta del empleado
  await page.getByRole('button', { name: 'Personal y horarios' }).click()
  await page.getByLabel('Empleado').selectOption('22222222-2222-4222-8222-222222222222')
  await page.getByLabel('Turno (entrada – salida)').selectOption('1')
  await page.getByRole('button', { name: 'Asignar turno' }).click()
  await expect(page.getByText(/Turno asignado: Caja Centro · Turno Mañana \(07:00 – 15:00\)/)).toBeVisible()
  await expect(page.getByRole('cell', { name: '07:00' })).toBeVisible()
  await page.getByRole('button', { name: 'Eliminar turno de Caja Centro' }).click()
  await page.getByRole('button', { name: 'Confirmar eliminación' }).click()
  await expect(page.getByText('Turno eliminado correctamente.')).toBeVisible()

  await page.getByRole('button', { name: 'Desactivar acceso' }).click()
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(page.getByText('Acceso de Caja Centro desactivado.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reactivar acceso' })).toBeVisible()

  await page.getByRole('button', { name: 'Reactivar acceso' }).click()
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(page.getByText('Acceso de Caja Centro reactivado correctamente.')).toBeVisible()

  await page.getByRole('button', { name: 'Eliminar cuenta' }).click()
  await page.getByRole('button', { name: 'Confirmar eliminación' }).click()
  await expect(page.getByText(/Cuenta de Caja Centro eliminada completamente/)).toBeVisible()

  // Administración para Jefe: Clientes CRUD, Descuentos y Planillas en solo lectura, sin Usuarios ni Sucursales
  await page.getByRole('button', { name: 'Administración' }).click()
  await expect(page.getByRole('button', { name: 'Usuarios del sistema' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sucursales' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Descuentos' }).click()
  await expect(page.getByText(/Vista de solo lectura/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Nuevo descuento' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Planillas salariales' }).click()
  await expect(page.getByText(/Vista de solo lectura de tu sucursal/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Nueva planilla' })).toHaveCount(0)

  // Cerrar sesión redirige directo a /
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(`${commerceOrigin}/`)
})

test('supervisión: historial, envío pendiente con vencimiento, laboratorio, foto sin fondo, borrado, administración completa y capturas', async ({ page, context }, info) => {
  await seedAuth(page)
  await mockCommerceApi(context, {
    identity: {
      tipo: 'personal',
      nombre: 'Supervisión Cochabamba',
      sucursales: [{ id: 1, nombre: 'Sucursal Centro', departamento: 'Cochabamba', rol: 'supervisor' }],
    },
  })

  await page.goto(`${commerceOrigin}/operaciones`)
  await page.getByRole('button', { name: 'Historial de ventas' }).click()
  await expect(page.getByRole('heading', { name: 'Historial de ventas' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Caja Centro' })).toBeVisible()

  await page.getByRole('button', { name: 'Stock y catálogo' }).click()
  await page.getByRole('combobox', { name: /Producto/ }).selectOption('101')
  await page.getByLabel('Unidades a enviar').fill('15')
  await page.getByLabel(/Fecha de vencimiento/).fill('2028-09-15')
  await page.getByLabel(/Código de lote/).fill('LOT-2028-SUP')
  await page.getByLabel('Motivo / referencia de despacho').fill('Reposición urgente')
  await page.getByRole('button', { name: 'Enviar reposición' }).click()
  await expect(page.getByText(/vence 2028-09-15/)).toBeVisible()

  // Cancelar el envío pendiente recién creado
  const shipmentsRegion = page.getByRole('region', { name: 'Tabla de envíos de stock' })
  await shipmentsRegion.getByRole('button', { name: 'Cancelar envío' }).first().click()
  await page.getByRole('button', { name: 'Confirmar cancelación' }).click()
  await expect(page.getByText(/cancelado y eliminado\./)).toBeVisible()

  // Nuevo producto: guardar laboratorio inline, acción terapéutica e imagen con remoción automática de fondo blanco
  await page.getByRole('button', { name: '+ Nuevo laboratorio' }).click()
  await page.getByLabel('Nombre del laboratorio').fill('Laboratorios Bagó')
  await page.getByLabel(/País de origen/).fill('Bolivia')
  await page.getByRole('button', { name: 'Guardar laboratorio' }).click()
  await expect(page.getByText(/Laboratorio "Laboratorios Bagó" guardado/)).toBeVisible()

  // Crear un PNG real de 80x80 con fondo blanco y caja azul central para validar el recorte de fondo en Canvas
  const syntheticPngBase64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 80
    canvas.height = 80
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 80, 80)
    ctx.fillStyle = '#1850b8'
    ctx.fillRect(20, 18, 40, 44)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(30, 32, 20, 10)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.locator('input[aria-label="Seleccionar imagen del producto"]').setInputFiles({
    name: 'ibuprofeno-caja.png',
    mimeType: 'image/png',
    buffer: Buffer.from(syntheticPngBase64, 'base64'),
  })
  const previewImg = page.locator('.vf-img-picker-preview img')
  await expect(previewImg).toBeVisible()
  await expect(previewImg).toHaveAttribute('src', /^data:image\/(webp|png);base64,/)

  await page.getByLabel('Nombre del producto').fill('Ibuprofeno 400 mg')
  await page.getByLabel('Presentación').fill('Caja')
  await page.getByLabel('Categoría').selectOption('1')
  await page.getByLabel('Precio (Bs)').fill('18.50')
  await page.getByLabel(/Acción terapéutica/).fill('Antiinflamatorio y analgésico')
  await page.getByRole('button', { name: 'Guardar producto' }).click()
  await expect(page.getByText(/Ibuprofeno 400 mg · código 100501/)).toBeVisible()

  const catalogTable = page.getByRole('region', { name: 'Tabla de catálogo y medicamentos' })
  const newProdRow = catalogTable.getByRole('row').filter({ hasText: 'Ibuprofeno 400 mg' })
  await expect(newProdRow.getByText(/Laboratorios Bagó · Antiinflamatorio y analgésico/)).toBeVisible()
  await expect(newProdRow.locator('img.vf-prod-thumb')).toBeVisible()

  await page.evaluate(() => window.scrollTo(0, 0))
  await page.mouse.move(700, 300)
  await expect.poll(async () => (await page.locator('.vf-ops-rail').boundingBox())?.width ?? 999).toBeLessThanOrEqual(66)
  await page.screenshot({ path: info.outputPath('operaciones-stock-qa-1280.png'), fullPage: true })

  // Eliminar producto recién creado (simula corrección de error de alta)
  await newProdRow.getByRole('button', { name: 'Eliminar' }).click()
  await page.getByRole('button', { name: 'Confirmar eliminación' }).click()
  await expect(page.getByText(/Producto #100501 \(Ibuprofeno 400 mg\) eliminado correctamente\./)).toBeVisible()

  await page.getByRole('button', { name: 'Personal y horarios' }).click()
  await expect(page.getByText('Nuevo Operador')).toBeVisible()
  await page.getByRole('button', { name: 'Aprobar' }).click()
  await expect(page.getByText('Solicitud aprobada.')).toBeVisible()

  // Administración completa (Supervisor): Clientes con CI/NIT, Descuentos, Planillas, Usuarios, Empleados, Sucursales
  await page.getByRole('button', { name: 'Administración' }).click()
  await expect(page.getByRole('heading', { name: 'Directorio de clientes' })).toBeVisible()
  await page.getByRole('button', { name: 'Nuevo cliente' }).click()
  await page.getByLabel('Nombres').fill('Carlos')
  await page.getByLabel('Apellidos').fill('Rojas')
  await page.getByLabel(/^CI\b/).fill('6543210')
  await page.getByLabel(/^NIT\b/).fill('4050607011')
  await page.getByRole('button', { name: 'Guardar cliente' }).click()
  await expect(page.getByText('Cliente registrado correctamente.')).toBeVisible()
  await expect(page.getByText('CI: 6543210')).toBeVisible()
  await expect(page.getByText('NIT: 4050607011')).toBeVisible()

  await page.getByRole('button', { name: 'Descuentos' }).click()
  await page.mouse.move(700, 300)
  await page.waitForTimeout(240)
  await expect(page.getByText('Semana de la salud')).toBeVisible()
  await page.screenshot({ path: info.outputPath('admin-descuentos-1280.png'), fullPage: true })
  await page.getByRole('button', { name: 'Nuevo descuento' }).click()
  await page.getByRole('combobox', { name: /Producto/ }).selectOption('101')
  await page.getByLabel('Porcentaje (%)').fill('15')
  await page.getByLabel('Descripción').fill('Descuento defensa')
  await page.getByRole('button', { name: 'Guardar descuento' }).click()
  await expect(page.getByText(/Descuento creado/)).toBeVisible()

  await page.getByRole('button', { name: 'Planillas salariales' }).click()
  await expect(page.getByRole('heading', { name: /Planillas salariales/ })).toBeVisible()
  await page.screenshot({ path: info.outputPath('admin-planillas-1280.png'), fullPage: true })

  await page.getByRole('button', { name: 'Usuarios del sistema' }).click()
  await expect(page.getByText('caja.centro')).toBeVisible()
  await expect(page.getByText(/Las contraseñas nunca se leen/)).toBeVisible()

  // Cerrar sesión redirige directo a /
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(`${commerceOrigin}/`)
})

for (const width of [360, 768, 1280]) {
  test(`tienda responsive, teclado y movimiento reducido a ${width}px`, async ({ page, context }, info) => {
    await mockCommerceApi(context)
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await expect(page.locator('.vf-product')).toHaveCount(12)
    await page.evaluate(async () => {
      await document.fonts.ready
      const imgs = [...document.querySelectorAll<HTMLImageElement>('img')]
      for (const img of imgs) { img.loading = 'eager'; await img.decode() }
    })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.locator('.vf-hero .vf-wave-backdrop')).toHaveAttribute('data-wave-animated', 'false')
    await expect(page.locator('.vf-hero .vf-wave-video')).toHaveCount(0)
    const heroBox = await page.locator('.vf-hero').boundingBox()
    const statementBox = await page.locator('.vf-statement-band').boundingBox()
    expect(heroBox!.height).toBeGreaterThan(260)
    expect(statementBox!.y).toBeGreaterThanOrEqual(heroBox!.y + heroBox!.height - 2)
    await page.screenshot({ path: info.outputPath(`tienda-${width}.png`), fullPage: true })

    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Saltar al catálogo' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#store-products')).toBeFocused()
  })
}

test('capturas visuales de acceso cliente, portal personal, pedidos y operaciones', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const api = await mockCommerceApi(context, {
    identity: {
      tipo: 'personal',
      nombre: 'Supervisión Cochabamba',
      sucursales: [
        { id: 1, nombre: 'Sucursal Centro', departamento: 'Cochabamba', rol: 'supervisor' },
        { id: 2, nombre: 'Sucursal Norte', departamento: 'Sucre', rol: 'jefe' },
      ],
    },
  })
  api.orders.push(
    {
      id: 601, farmacia: 1, modalidad: 'retiro', estado: 'listo', fecha: '2026-11-22T15:30:00Z',
      vence: '2026-11-25T15:30:00Z', totalCentavos: 1900, envioCentavos: 0, codigoRetiro: '654321', pago: 'simulado',
      items: [
        { codigo: 101, nombre: 'Paracetamol', cantidad: 2, precioCentavos: 600 },
        { codigo: 106, nombre: 'Guantes', cantidad: 1, precioCentavos: 700 },
      ],
    },
    {
      id: 602, farmacia: 1, modalidad: 'envio', estado: 'en_preparacion', fecha: '2026-11-22T16:10:00Z',
      totalCentavos: 1600, envioCentavos: 800, direccion: 'Av. América #420', pago: 'simulado',
      items: [{ codigo: 111, nombre: 'Protector solar', cantidad: 1, precioCentavos: 800 }],
    },
  )

  await page.goto('/tienda/entrar')
  await expect(page.getByRole('heading', { name: 'Tu cuenta VitaFarma' })).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    for (const img of document.querySelectorAll<HTMLImageElement>('img')) { img.loading = 'eager'; await img.decode() }
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('login-cliente-1280.png'), fullPage: true })

  await page.goto('/equipo/entrar')
  await expect(page.getByRole('heading', { name: 'Acceso del personal' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('login-personal-1280.png'), fullPage: true })

  await seedAuth(page)
  await page.goto(`${commerceOrigin}/operaciones`)
  await expect(page.getByRole('heading', { name: 'Operaciones de sucursal' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Pedido #601' })).toBeVisible()

  // Verificar rail colapsado (64px) y desplegado al pasar el mouse (248px)
  const rail = page.locator('.vf-ops-rail')
  const collapsedBox = await rail.boundingBox()
  expect(collapsedBox!.width).toBeLessThanOrEqual(70)
  await page.screenshot({ path: info.outputPath('operaciones-pedidos-1280.png'), fullPage: true })

  await rail.hover()
  await page.waitForTimeout(260)
  const expandedBox = await rail.boundingBox()
  expect(expandedBox!.width).toBeGreaterThanOrEqual(235)
  await page.screenshot({ path: info.outputPath('operaciones-rail-abierto-1280.png'), fullPage: true })

  await page.getByRole('button', { name: 'Historial de ventas' }).click()
  await expect(page.getByRole('heading', { name: 'Historial de ventas' })).toBeVisible()
  // Alejar el mouse del rail para capturar el lienzo limpio
  await page.mouse.move(700, 300)
  await page.waitForTimeout(260)
  await page.screenshot({ path: info.outputPath('operaciones-historial-1280.png'), fullPage: true })

  // Comprobante / factura en pantalla e impresión (sin recortes)
  await page.getByRole('button', { name: 'Ver comprobante #700' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.screenshot({ path: info.outputPath('comprobante-pantalla-1280.png') })
  await page.emulateMedia({ media: 'print' })
  await page.screenshot({ path: info.outputPath('comprobante-print-1280.png'), fullPage: true })
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: 'Cerrar comprobante' }).click()
})

test('captura visual de Mis pedidos y comprobante cliente en Opción A', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await seedAuth(page)
  const api = await mockCommerceApi(context, {
    identity: { tipo: 'cliente', nombre: 'Ana Pérez', sucursales: [] },
  })
  api.orders.push(
    {
      id: 901, farmacia: 1, modalidad: 'retiro', estado: 'listo', fecha: '2026-11-29T16:34:00Z',
      vence: '2026-12-02T16:34:00Z', totalCentavos: 1300, envioCentavos: 0, codigoRetiro: '654321', pago: 'simulado',
      items: [
        { codigo: 104, nombre: 'Venda elástica', cantidad: 1, precioCentavos: 500 },
        { codigo: 107, nombre: 'Termómetro', cantidad: 1, precioCentavos: 800 },
      ],
      venta: {
        id: 100002, farmacia: 1, fecha: '2026-11-29T16:34:00Z', canal: 'online', totalCentavos: 1300,
        items: [
          { codigo: 104, nombre: 'Venda elástica', cantidad: 1, precioCentavos: 500 },
          { codigo: 107, nombre: 'Termómetro', cantidad: 1, precioCentavos: 800 },
        ],
      },
    },
    {
      id: 902, farmacia: 1, modalidad: 'envio', estado: 'entregado', fecha: '2026-11-28T14:15:00Z',
      totalCentavos: 2600, envioCentavos: 800, direccion: 'Av. América #420', pago: 'simulado',
      items: [
        { codigo: 101, nombre: 'Paracetamol', cantidad: 3, precioCentavos: 600 },
      ],
      venta: {
        id: 100001, farmacia: 1, fecha: '2026-11-28T15:00:00Z', canal: 'online', totalCentavos: 2600,
        items: [
          { codigo: 101, nombre: 'Paracetamol', cantidad: 3, precioCentavos: 600 },
        ],
      },
    },
  )

  await page.goto(`${commerceOrigin}/tienda/pedidos`)
  await expect(page.getByRole('heading', { name: 'Mis pedidos y comprobantes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Mis datos personales' })).toBeVisible()
  await expect(page.getByText('7845123')).toBeVisible()
  await expect(page.getByText('1020304015')).toBeVisible()

  // Cliente actualiza sus datos personales (CI y NIT) para identificación presencial
  await page.getByRole('button', { name: 'Editar mis datos' }).click()
  await page.getByLabel(/^CI\b/).fill('8123456')
  await page.getByLabel(/^NIT\b/).fill('5566778819')
  await page.getByRole('button', { name: 'Guardar mis datos' }).click()
  await expect(page.getByText(/Tus datos personales \(CI \/ NIT\) quedaron guardados/)).toBeVisible()
  await expect(page.getByText('8123456')).toBeVisible()
  await expect(page.getByText('5566778819')).toBeVisible()

  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('mis-pedidos-1280.png'), fullPage: true })
})
