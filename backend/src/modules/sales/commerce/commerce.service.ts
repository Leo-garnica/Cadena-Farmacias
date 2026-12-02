import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import { CommerceAccess, CommerceDatabase } from '../../staff/public.js'
import {
  adminReferences, createBranchAdmin, createCustomer, createDiscount, createEmployeeAdmin,
  createLaboratory, createPayroll, createSystemUser, deleteCustomer, deleteDiscount,
  deleteMedicationRecord, deletePayroll, deleteProductRecord, deleteSystemUser,
  getCustomerProfile, listAdminProducts, listBranchesAdmin, listCustomers,
  listDiscounts, listEmployeesAdmin, listPayrolls, listSystemUsers, parseCustomerInput,
  parseDiscountInput, parseEmployeeInput, parsePayrollInput, parseSystemUserInput,
  updateBranchAdmin, updateCustomer, updateCustomerProfile, updateDiscount, updateEmployeeAdmin,
  updatePayroll, updateProductRecord, updateSystemUser, upsertMedicationRecord,
} from './admin.js'
import { branchQueue, changeOrder, ownOrders, payOrder, type Action } from './orders.js'
import { addCounterCustomer, addProduct, branchCustomers, categories } from './records.js'
import { counterSale, history } from './sales.js'
import {
  adjustStock, branches, cancelStockShipment, catalog, createStockShipment, deliveryZones,
  resolveStockShipment, stockMovements, stockShipments,
} from './stock.js'
import {
  civilDate, expectedAmount, fingerprint, id, items, operationId, optionalCi, optionalNit,
  optionalProductImage, optionalText, request, signedQuantity, text,
} from './validation.js'

const operators = ['empleado'] as const
const managers = ['jefe', 'supervisor'] as const
const allStaff = ['empleado', 'jefe', 'supervisor'] as const
const actions = ['tomar', 'liberar', 'preparar', 'despachar', 'entregar', 'cancelar', 'reasignar', 'devolver'] as const
const shipmentStates = ['pendiente', 'recibido', 'rechazado'] as const

@Injectable()
export class CommerceService {
  constructor(
    @Inject(CommerceDatabase) private readonly database: CommerceDatabase,
    @Inject(CommerceAccess) private readonly access: CommerceAccess,
  ) {}

  branches() {
    return this.database.transaction(branches)
  }

  catalog(branch: string, query?: string, offset?: string) {
    return this.database.transaction(db => catalog(db, id(branch), optionalText(query, 100) ?? '', offset))
  }

  zones(branch: string) {
    return this.database.transaction(db => deliveryZones(db, id(branch)))
  }

  categories() {
    return this.database.transaction(categories)
  }

  placeOrder(sub: string, input: unknown) {
    const body = request(input)
    const modalidad = body.modalidad
    if (modalidad !== 'retiro' && modalidad !== 'envio') throw new BadRequestException()
    const data = {
      modalidad,
      farmacia: id(body.farmacia),
      zona: modalidad === 'envio' ? id(body.zona) : null,
      direccion: modalidad === 'envio' ? text(body.direccion, 200) : null,
      items: items(body.items),
      expected: expectedAmount(body.totalEsperadoCentavos),
    } as const
    return this.database.transaction(async db => {
      const client = await this.access.requireClient(db, sub)
      return payOrder(db, sub, client, { ...data, operacion: operationId(body.operacionId), solicitud: fingerprint(data) })
    })
  }

  myOrders(sub: string, offset?: string) {
    return this.database.transaction(async db => {
      await this.access.requireClient(db, sub)
      return ownOrders(db, sub, offset)
    })
  }

  myProfile(sub: string) {
    return this.database.transaction(async db => {
      const customerId = await this.access.requireClient(db, sub)
      return getCustomerProfile(db, customerId)
    })
  }

  updateMyProfile(sub: string, input: unknown) {
    const body = request(input)
    return this.database.transaction(async db => {
      const customerId = await this.access.requireClient(db, sub)
      return updateCustomerProfile(db, customerId, sub, body)
    })
  }

  queue(sub: string, branch: string, finalizados?: string, offset?: string) {
    const branchId = id(branch)
    return this.database.transaction(async db => {
      const terminal = finalizados === '1'
      await this.access.requireBranch(db, sub, branchId, terminal ? managers : allStaff)
      return branchQueue(db, sub, branchId, terminal, offset)
    })
  }

  changeOrder(sub: string, order: string, input: unknown) {
    const body = request(input)
    if (typeof body.accion !== 'string' || !actions.includes(body.accion as Action)) throw new BadRequestException()
    const accion = body.accion as Action
    const codigoRetiro = optionalText(body.codigoRetiro, 6)
    if (codigoRetiro !== null && !/^\d{6}$/u.test(codigoRetiro)) throw new BadRequestException()
    const motivo = optionalText(body.motivo, 200)
    const empleadoSub = accion === 'reasignar' ? operationId(body.empleadoSub) : null
    return this.database.transaction(db => changeOrder(db, this.access, sub, id(order), { accion, codigoRetiro, motivo, empleadoSub }))
  }

  sell(sub: string, input: unknown) {
    const body = request(input)
    const data = { farmacia: id(body.farmacia), cliente: body.cliente == null ? null : id(body.cliente),
      items: items(body.items), expected: expectedAmount(body.totalEsperadoCentavos) }
    return this.database.transaction(async db => {
      const member = await this.access.requireBranch(db, sub, data.farmacia, operators)
      if (!member.empleadoId) throw new ForbiddenException()
      return counterSale(db, { ...data, sub, empleado: member.empleadoId,
        operacion: operationId(body.operacionId), solicitud: fingerprint(data) })
    })
  }

  customers(sub: string, branch: string, query?: string, offset?: string) {
    const branchId = id(branch)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, operators)
      return branchCustomers(db, branchId, optionalText(query, 100) ?? '', offset)
    })
  }

  addCustomer(sub: string, input: unknown) {
    const body = request(input)
    const branch = id(body.farmacia)
    const customerData = {
      nombres: text(body.nombres, 100),
      apellidos: text(body.apellidos, 100),
      ci: optionalCi(body.ci),
      nit: optionalNit(body.nit),
      telefono: optionalText(body.telefono, 20),
    }
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branch, operators)
      return addCounterCustomer(db, branch, customerData)
    })
  }

  addProduct(sub: string, input: unknown) {
    const body = request(input)
    const price = expectedAmount(body.precioCentavos)
    if (!price) throw new BadRequestException()
    const laboratorioId = body.laboratorioId === undefined || body.laboratorioId === null || body.laboratorioId === ''
      ? null
      : id(body.laboratorioId)
    const accionTerapeutica = optionalText(body.accionTerapeutica, 100)
    const imagenUrl = optionalProductImage(body.imagenUrl)
    const data = {
      farmacia: id(body.farmacia),
      categoria: id(body.categoria),
      nombre: text(body.nombre, 100),
      presentacion: text(body.presentacion, 100),
      precioCentavos: price,
      laboratorioId,
      accionTerapeutica,
      imagenUrl,
    }
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return addProduct(db, sub, { ...data, operacion: operationId(body.operacionId), solicitud: fingerprint(data) })
    })
  }

  history(sub: string, branch?: string, fromDate?: string, toDate?: string, channelName?: string, statusName?: string, first?: string) {
    const from = civilDate(fromDate)
    const to = civilDate(toDate)
    if (from && to && from > to) throw new BadRequestException()
    const channel = channelName || null
    if (channel !== null && channel !== 'online' && channel !== 'presencial') throw new BadRequestException()
    const status = statusName || null
    if (status !== null && status !== 'vigente' && status !== 'revertida') throw new BadRequestException()
    return this.database.transaction(async db => {
      const available = (await this.access.branches(db, sub)).filter(member => member.rol === 'supervisor').map(member => member.id)
      const requested = branch ? id(branch) : null
      if (!available.length || (requested !== null && !available.includes(requested))) throw new ForbiddenException()
      const branches = requested === null ? available : [requested]
      return history(db, { branches, from, to, channel, status, first })
    })
  }

  movements(sub: string, branch: string, offset?: string) {
    const branchId = id(branch)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, managers)
      return stockMovements(db, branchId, offset)
    })
  }

  adjustStock(sub: string, input: unknown) {
    const body = request(input)
    const cantidad = signedQuantity(body.cantidad)
    const fechaVencimiento = cantidad > 0 ? civilDate(body.fechaVencimiento == null ? '' : String(body.fechaVencimiento)) : null
    const codigoLote = cantidad > 0 ? optionalText(body.codigoLote, 50) : null
    const data = {
      farmacia: id(body.farmacia),
      codigo: id(body.codigo),
      cantidad,
      motivo: text(body.motivo, 200),
      fechaVencimiento,
      codigoLote,
    }
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, managers)
      return adjustStock(db, sub, { ...data, operacion: operationId(body.operacionId), solicitud: fingerprint(data) })
    })
  }

  stockShipments(sub: string, branch: string, status?: string, offset?: string) {
    const branchId = id(branch)
    const state = status || null
    if (state !== null && !shipmentStates.includes(state as typeof shipmentStates[number])) throw new BadRequestException()
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, managers)
      return stockShipments(db, branchId, state, offset)
    })
  }

  sendStockShipment(sub: string, input: unknown) {
    const body = request(input)
    const quantity = id(body.cantidad)
    if (quantity > 100_000) throw new BadRequestException()
    const fechaVencimiento = civilDate(body.fechaVencimiento == null ? '' : String(body.fechaVencimiento))
    const codigoLote = optionalText(body.codigoLote, 50)
    const data = {
      farmacia: id(body.farmacia),
      codigo: id(body.codigo),
      cantidad: quantity,
      motivo: text(body.motivo, 200),
      fechaVencimiento,
      codigoLote,
    }
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return createStockShipment(db, sub, { ...data, operacion: operationId(body.operacionId), solicitud: fingerprint(data) })
    })
  }

  cancelStockShipment(sub: string, shipment: string) {
    const shipmentId = id(shipment)
    return this.database.transaction(async db => {
      const target = (await db.query<{ id_farmacia: number }>(
        'SELECT id_farmacia FROM public.envio_stock WHERE id_envio=$1', [shipmentId],
      )).rows[0]
      if (!target) throw new NotFoundException()
      await this.access.requireBranch(db, sub, target.id_farmacia, ['supervisor'])
      return cancelStockShipment(db, shipmentId)
    })
  }

  resolveStockShipment(sub: string, shipment: string, input: unknown) {
    const shipmentId = id(shipment)
    const body = request(input)
    const estado = body.estado
    if (estado !== 'recibido' && estado !== 'rechazado') throw new BadRequestException()
    const observacion = optionalText(body.observacion, 200)
    if (estado === 'rechazado' && (!observacion || observacion.length < 3)) throw new BadRequestException()
    return this.database.transaction(async db => {
      const target = (await db.query<{ id_farmacia: number }>(
        'SELECT id_farmacia FROM public.envio_stock WHERE id_envio=$1', [shipmentId],
      )).rows[0]
      if (!target) throw new NotFoundException()
      const member = await this.access.requireBranch(db, sub, target.id_farmacia, ['jefe'])
      return resolveStockShipment(db, sub, member.empleadoId, shipmentId, estado, observacion)
    })
  }

  /* ── Gestión administrativa (Clientes, Descuentos, Planillas, Usuarios, Productos/Medicamentos, Empleados, Sucursales) ── */

  adminReferences(sub: string, branch: string) {
    const branchId = id(branch)
    return this.database.transaction(async db => {
      const actor = await this.access.requireBranch(db, sub, branchId, managers)
      return adminReferences(db, branchId, actor.rol === 'supervisor' ? sub : null)
    })
  }

  adminCustomers(sub: string, branch: string, query?: string) {
    const branchId = id(branch)
    const term = optionalText(query, 100) ?? ''
    return this.database.transaction(async db => {
      const actor = await this.access.requireBranch(db, sub, branchId, managers)
      return listCustomers(db, branchId, actor.rol === 'supervisor', term)
    })
  }

  adminCreateCustomer(sub: string, input: unknown) {
    const data = parseCustomerInput(request(input), true)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, managers)
      return createCustomer(db, data)
    })
  }

  adminUpdateCustomer(sub: string, customerId: string, input: unknown) {
    const cid = id(customerId)
    const data = parseCustomerInput(request(input), true)
    return this.database.transaction(async db => {
      const actor = await this.access.requireBranch(db, sub, data.farmacia, managers)
      return updateCustomer(db, cid, data.farmacia, actor.rol === 'supervisor', data)
    })
  }

  adminDeleteCustomer(sub: string, customerId: string, branch: string) {
    const cid = id(customerId)
    const branchId = id(branch)
    return this.database.transaction(async db => {
      const actor = await this.access.requireBranch(db, sub, branchId, managers)
      return deleteCustomer(db, cid, branchId, actor.rol === 'supervisor')
    })
  }

  adminDiscounts(sub: string, branch: string, query?: string) {
    const branchId = id(branch)
    const term = optionalText(query, 100) ?? ''
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, managers)
      return listDiscounts(db, term)
    })
  }

  adminCreateDiscount(sub: string, input: unknown) {
    const data = parseDiscountInput(request(input))
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return createDiscount(db, data)
    })
  }

  adminUpdateDiscount(sub: string, discountId: string, input: unknown) {
    const did = id(discountId)
    const data = parseDiscountInput(request(input))
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return updateDiscount(db, did, data)
    })
  }

  adminDeleteDiscount(sub: string, discountId: string, branch: string) {
    const did = id(discountId)
    const branchId = id(branch)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return deleteDiscount(db, did)
    })
  }

  adminPayrolls(sub: string, branch: string, query?: string) {
    const branchId = id(branch)
    const term = optionalText(query, 100) ?? ''
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, managers)
      return listPayrolls(db, branchId, term)
    })
  }

  adminCreatePayroll(sub: string, input: unknown) {
    const data = parsePayrollInput(request(input))
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return createPayroll(db, data)
    })
  }

  adminUpdatePayroll(sub: string, payrollId: string, input: unknown) {
    const pid = id(payrollId)
    const data = parsePayrollInput(request(input))
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return updatePayroll(db, pid, data)
    })
  }

  adminDeletePayroll(sub: string, payrollId: string, branch: string) {
    const pid = id(payrollId)
    const branchId = id(branch)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return deletePayroll(db, pid, branchId)
    })
  }

  adminUsers(sub: string, branch: string, query?: string) {
    const branchId = id(branch)
    const term = optionalText(query, 100) ?? ''
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return listSystemUsers(db, branchId, term)
    })
  }

  adminCreateUser(sub: string, input: unknown) {
    const data = parseSystemUserInput(request(input))
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return createSystemUser(db, data)
    })
  }

  adminUpdateUser(sub: string, userId: string, input: unknown) {
    const uid = id(userId)
    const data = parseSystemUserInput(request(input))
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return updateSystemUser(db, uid, data)
    })
  }

  adminDeleteUser(sub: string, userId: string, branch: string) {
    const uid = id(userId)
    const branchId = id(branch)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return deleteSystemUser(db, uid, branchId)
    })
  }

  adminProducts(sub: string, branch: string, query?: string) {
    const branchId = id(branch)
    const term = optionalText(query, 100) ?? ''
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return listAdminProducts(db, branchId, term)
    })
  }

  adminCreateLaboratory(sub: string, input: unknown) {
    const body = request(input)
    const branchId = id(body.farmacia)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return createLaboratory(db, body)
    })
  }

  adminUpdateProduct(sub: string, codigo: string, input: unknown) {
    const code = id(codigo)
    const body = request(input)
    const branchId = id(body.farmacia)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return updateProductRecord(db, code, branchId, body)
    })
  }

  adminDeleteProduct(sub: string, codigo: string, branch: string) {
    const code = id(codigo)
    const branchId = id(branch)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return deleteProductRecord(db, code)
    })
  }

  adminUpsertMedication(sub: string, codigo: string, input: unknown) {
    const code = id(codigo)
    const body = request(input)
    const branchId = id(body.farmacia)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return upsertMedicationRecord(db, code, branchId, body)
    })
  }

  adminDeleteMedication(sub: string, codigo: string, branch: string) {
    const code = id(codigo)
    const branchId = id(branch)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, ['supervisor'])
      return deleteMedicationRecord(db, code)
    })
  }

  adminEmployees(sub: string, branch: string, query?: string) {
    const branchId = id(branch)
    const term = optionalText(query, 100) ?? ''
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, branchId, managers)
      return listEmployeesAdmin(db, branchId, term)
    })
  }

  adminCreateEmployee(sub: string, input: unknown) {
    const data = parseEmployeeInput(request(input))
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, data.farmacia, ['supervisor'])
      return createEmployeeAdmin(db, data)
    })
  }

  adminUpdateEmployee(sub: string, employeeId: string, branch: string, input: unknown) {
    const eid = id(employeeId)
    const actorBranch = id(branch)
    const data = parseEmployeeInput(request(input))
    return this.database.transaction(async db => {
      const actor = await this.access.requireBranch(db, sub, actorBranch, managers)
      const allowed = actor.rol === 'supervisor'
        ? (await this.access.branches(db, sub)).filter(b => b.rol === 'supervisor').map(b => b.id)
        : [actorBranch]
      return updateEmployeeAdmin(db, eid, actorBranch, allowed, data)
    })
  }

  adminBranches(sub: string) {
    return this.database.transaction(async db => {
      const supervised = (await this.access.branches(db, sub)).filter(b => b.rol === 'supervisor')
      if (!supervised.length) throw new ForbiddenException()
      return listBranchesAdmin(db, sub)
    })
  }

  adminCreateBranch(sub: string, input: unknown) {
    const body = request(input)
    return this.database.transaction(async db => {
      const supervised = (await this.access.branches(db, sub)).filter(b => b.rol === 'supervisor')
      if (!supervised.length) throw new ForbiddenException()
      return createBranchAdmin(db, sub, body)
    })
  }

  adminUpdateBranch(sub: string, branchId: string, input: unknown) {
    const bid = id(branchId)
    const body = request(input)
    return this.database.transaction(async db => {
      await this.access.requireBranch(db, sub, bid, ['supervisor'])
      return updateBranchAdmin(db, sub, bid, body)
    })
  }
}
