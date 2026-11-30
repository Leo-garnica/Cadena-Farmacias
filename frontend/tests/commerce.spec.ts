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
    fecha: string; canal: 'online' | 'presencial'
    totalCentavos: number; empleadoNombre: string; revertida?: boolean
    items: Array<{ codigo: number; nombre: string; cantidad: number; precioCentavos: number }>
  }> = [
    {
      id: 700, farmacia: 1, farmaciaNombre: 'Sucursal Centro', farmaciaDireccion: 'Dirección de práctica A', farmaciaCiudad: 'Cochabamba',
      clienteNombre: 'Cliente E2E', fecha: '2026-11-20T14:00:00Z', canal: 'presencial', totalCentavos: 1200,
      empleadoNombre: 'Caja Centro', items: [{ codigo: 101, nombre: 'Paracetamol', cantidad: 2, precioCentavos: 600 }],
    },
  ]
  const movements: Array<{ id: number; farmacia: number; codigo: number; productoNombre?: string; cantidad: number; motivo: string; fecha: string; actor: string }> = []
  const shipments: Array<{
    id: number; farmacia: number; codigo: number; productoNombre: string; presentacion: string | null
    cantidad: number; motivo: string; estado: 'pendiente' | 'recibido' | 'rechazado'; fechaEnvio: string
    enviadoPor: string; enviadoPorNombre: string | null; resueltoPor: string | null; resueltoPorNombre: string | null
    fechaResolucion: string | null; observacion: string | null
  }> = [
    {
      id: 301, farmacia: 1, codigo: 101, productoNombre: 'Paracetamol', presentacion: 'Caja',
      cantidad: 25, motivo: 'Reposición almacén central', estado: 'pendiente',
      fechaEnvio: '2026-11-22T13:00:00Z', enviadoPor: 'sup-1', enviadoPorNombre: 'Supervisión Cochabamba',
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
    fechaInicio: string; fechaFin: string | null; vigente: boolean
  }> = []
  const requests: Array<{ id: number; nombre: string; correo: string; sucursal: number; rol: 'jefe' | 'empleado'; estado: 'pendiente' | 'aprobada' | 'rechazada' }> = [
    { id: 51, nombre: 'Nuevo Operador', correo: 'nuevo@vitafarma.test', sucursal: 1, rol: 'jefe', estado: 'pendiente' },
  ]
  const staff: Array<{
    sub: string; nombre: string; correo: string; rol: 'jefe' | 'empleado'; sucursal: number
    activo: boolean; sePuedeDesactivar: boolean
    turno?: { id: number; nombre: string; horaInicio: string; horaFin: string; fechaInicio: string; fechaFin: string | null } | null
  }> = [
    { sub: '22222222-2222-4222-8222-222222222222', nombre: 'Caja Centro', correo: 'caja.centro@vitafarma.test', rol: 'empleado', sucursal: 1, activo: true, sePuedeDesactivar: true, turno: null },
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
      )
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
      const body = req.postDataJSON() as { farmacia: number; items: Array<{ codigo: number; cantidad: number }>; totalEsperadoCentavos: number }
      const catalog = localCatalog[body.farmacia] ?? []
      const lines = body.items.map(line => {
        const product = catalog.find(p => p.codigo === line.codigo)!
        return { codigo: line.codigo, nombre: product.nombre, cantidad: line.cantidad, precioCentavos: product.precioCentavos }
      })
      const newSale = {
        id: 700 + sales.length + 1,
        farmacia: body.farmacia,
        fecha: '2026-11-22T16:10:00Z',
        canal: 'presencial' as const,
        totalCentavos: body.totalEsperadoCentavos,
        empleadoNombre: 'Jefatura Centro',
        items: lines,
      }
      sales.unshift(newSale)
      return route.fulfill({ status: 201, json: newSale })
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
      const body = req.postDataJSON() as { farmacia: number; codigo: number; cantidad: number; motivo: string }
      const prod = (localCatalog[body.farmacia] ?? []).find(p => p.codigo === body.codigo)
      const entry = { id: movements.length + 1, farmacia: body.farmacia, codigo: body.codigo, productoNombre: prod?.nombre, cantidad: body.cantidad, motivo: body.motivo, fecha: '2026-11-22T16:20:00Z', actor: 'jefe' }
      movements.unshift(entry)
      return route.fulfill({ status: 201, json: entry })
    }
    if (path === '/stock/envios' && method === 'GET') {
      const branchId = Number(url.searchParams.get('farmacia') ?? '1')
      return route.fulfill({ json: shipments.filter(s => s.farmacia === branchId) })
    }
    if (path === '/stock/envios' && method === 'POST') {
      const body = req.postDataJSON() as { farmacia: number; codigo: number; cantidad: number; motivo: string }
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
        movements.unshift({
          id: movements.length + 1, farmacia: target.farmacia, codigo: target.codigo,
          productoNombre: target.productoNombre, cantidad: target.cantidad,
          motivo: `Recepción envío #${target.id}: ${target.motivo}`, fecha: target.fechaResolucion, actor: 'jefe-1',
        })
      }
      return route.fulfill({ json: target })
    }
    if (path === '/productos' && method === 'POST') {
      const body = req.postDataJSON() as { farmacia: number; categoria: number; nombre: string; presentacion: string; precioCentavos: number }
      const created = { codigo: 100501, nombre: body.nombre, presentacion: body.presentacion, precioCentavos: body.precioCentavos, disponible: 0 }
      localCatalog[body.farmacia]?.push(created)
      return route.fulfill({ status: 201, json: created })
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
        vigente: true,
      }
      asignaciones.unshift(assigned)
      emp.turno = { id: shift.id, nombre: shift.nombre, horaInicio: shift.horaInicio, horaFin: shift.horaFin, fechaInicio: body.fechaInicio, fechaFin: body.fechaFin ?? null }
      return route.fulfill({ status: 201, json: assigned })
    }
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

  // Caja presencial (exclusiva de empleado)
  await page.getByRole('button', { name: 'Caja presencial' }).click()
  await expect(page.getByRole('heading', { name: 'Caja presencial' })).toBeVisible()
  await page.getByRole('button', { name: 'Agregar Paracetamol' }).click()
  await page.getByRole('button', { name: 'Confirmar venta' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar comprobante' }).click()

  // Cerrar sesión redirige directo a /
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(`${commerceOrigin}/`)
})

test('jefe de sucursal: solo gestiona pedidos (sin caja ni historial), confirma envíos de stock y asigna turnos', async ({ page, context }) => {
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

  // Confirmar envío de stock pendiente enviado por el supervisor
  await page.getByRole('button', { name: 'Stock y catálogo' }).click()
  await expect(page.getByText(/Envío #301 · Paracetamol/)).toBeVisible()
  await page.getByRole('button', { name: 'Confirmar recepción' }).click()
  await expect(page.getByText(/Recepción confirmada: envío #301/)).toBeVisible()

  // Asignar turno de entrada/salida en Personal y horarios
  await page.getByRole('button', { name: 'Personal y horarios' }).click()
  await page.getByLabel('Empleado').selectOption('22222222-2222-4222-8222-222222222222')
  await page.getByLabel('Turno (entrada – salida)').selectOption('1')
  await page.getByRole('button', { name: 'Asignar turno' }).click()
  await expect(page.getByText(/Turno asignado: Caja Centro · Turno Mañana \(07:00 – 15:00\)/)).toBeVisible()
  await expect(page.getByRole('cell', { name: '07:00' })).toBeVisible()

  // Cerrar sesión redirige directo a /
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(`${commerceOrigin}/`)
})

test('supervisión: historial con ranking, envío de stock pendiente, alta de producto y personal', async ({ page, context }) => {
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
  await page.getByLabel('Motivo / referencia de despacho').fill('Reposición urgente')
  await page.getByRole('button', { name: 'Enviar reposición' }).click()
  await expect(page.getByText(/pendiente de confirmación del jefe de sucursal/)).toBeVisible()

  await page.getByLabel('Nombre del producto').fill('Ibuprofeno 400 mg')
  await page.getByLabel('Presentación').fill('Caja')
  await page.getByLabel('Categoría').selectOption('1')
  await page.getByLabel('Precio (Bs)').fill('18.50')
  await page.getByRole('button', { name: 'Guardar producto' }).click()
  await expect(page.getByText(/Ibuprofeno 400 mg · código 100501/)).toBeVisible()

  await page.getByRole('button', { name: 'Personal y horarios' }).click()
  await expect(page.getByText('Nuevo Operador')).toBeVisible()
  await page.getByRole('button', { name: 'Aprobar' }).click()
  await expect(page.getByText('Solicitud aprobada.')).toBeVisible()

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
  await page.screenshot({ path: info.outputPath('operaciones-pedidos-1280.png'), fullPage: true })

  await page.getByRole('button', { name: 'Historial de ventas' }).click()
  await expect(page.getByRole('heading', { name: 'Historial de ventas' })).toBeVisible()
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
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('mis-pedidos-1280.png'), fullPage: true })
})
