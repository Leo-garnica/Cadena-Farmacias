import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common'
import { CurrentIdentity, PublicEndpoint, VerifiedIdentity } from '../../access/public.js'
import { CommerceService } from './commerce.service.js'

@VerifiedIdentity()
@Controller('comercio')
export class CommerceController {
  constructor(@Inject(CommerceService) private readonly commerce: CommerceService) {}

  @Get('sucursales')
  @PublicEndpoint()
  branches() {
    return this.commerce.branches()
  }

  @Get('catalogo')
  @PublicEndpoint()
  catalog(@Query('farmacia') branch: string, @Query('q') query?: string, @Query('offset') first?: string) {
    return this.commerce.catalog(branch, query, first)
  }

  @Get('zonas')
  @PublicEndpoint()
  zones(@Query('farmacia') branch: string) {
    return this.commerce.zones(branch)
  }

  @Get('categorias')
  @PublicEndpoint()
  categories() {
    return this.commerce.categories()
  }

  @Post('pedidos')
  placeOrder(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.placeOrder(sub, body)
  }

  @Get('pedidos')
  myOrders(@CurrentIdentity() sub: string, @Query('offset') first?: string) {
    return this.commerce.myOrders(sub, first)
  }

  @Get('cliente/perfil')
  myProfile(@CurrentIdentity() sub: string) {
    return this.commerce.myProfile(sub)
  }

  @Patch('cliente/perfil')
  updateMyProfile(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.updateMyProfile(sub, body)
  }

  @Get('cola')
  queue(@CurrentIdentity() sub: string, @Query('farmacia') branch: string,
    @Query('finalizados') finalizados?: string, @Query('offset') first?: string) {
    return this.commerce.queue(sub, branch, finalizados, first)
  }

  @Post('pedidos/:id/accion')
  changeOrder(@CurrentIdentity() sub: string, @Param('id') order: string, @Body() body: unknown) {
    return this.commerce.changeOrder(sub, order, body)
  }

  @Post('caja')
  sell(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.sell(sub, body)
  }

  @Get('caja/clientes')
  customers(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('q') query?: string,
    @Query('offset') first?: string) {
    return this.commerce.customers(sub, branch, query, first)
  }

  @Post('caja/clientes')
  addCustomer(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.addCustomer(sub, body)
  }

  @Post('productos')
  addProduct(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.addProduct(sub, body)
  }

  @Get('historial')
  history(@CurrentIdentity() sub: string, @Query('farmacia') branch?: string, @Query('desde') from?: string,
    @Query('hasta') to?: string, @Query('canal') channel?: string, @Query('estado') status?: string, @Query('offset') first?: string) {
    return this.commerce.history(sub, branch, from, to, channel, status, first)
  }

  @Get('movimientos')
  movements(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('offset') first?: string) {
    return this.commerce.movements(sub, branch, first)
  }

  @Post('stock')
  adjustStock(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adjustStock(sub, body)
  }

  @Get('stock/envios')
  stockShipments(
    @CurrentIdentity() sub: string,
    @Query('farmacia') branch: string,
    @Query('estado') status?: string,
    @Query('offset') first?: string,
  ) {
    return this.commerce.stockShipments(sub, branch, status, first)
  }

  @Post('stock/envios')
  sendStockShipment(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.sendStockShipment(sub, body)
  }

  @Patch('stock/envios/:id')
  resolveStockShipment(@CurrentIdentity() sub: string, @Param('id') shipment: string, @Body() body: unknown) {
    return this.commerce.resolveStockShipment(sub, shipment, body)
  }

  @Delete('stock/envios/:id')
  cancelStockShipment(@CurrentIdentity() sub: string, @Param('id') shipment: string) {
    return this.commerce.cancelStockShipment(sub, shipment)
  }

  @Get('admin/referencias')
  adminReferences(@CurrentIdentity() sub: string, @Query('farmacia') branch: string) {
    return this.commerce.adminReferences(sub, branch)
  }

  @Post('admin/laboratorios')
  adminCreateLaboratory(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adminCreateLaboratory(sub, body)
  }

  @Get('admin/clientes')
  adminCustomers(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('q') query?: string) {
    return this.commerce.adminCustomers(sub, branch, query)
  }

  @Post('admin/clientes')
  adminCreateCustomer(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adminCreateCustomer(sub, body)
  }

  @Patch('admin/clientes/:id')
  adminUpdateCustomer(@CurrentIdentity() sub: string, @Param('id') customerId: string, @Body() body: unknown) {
    return this.commerce.adminUpdateCustomer(sub, customerId, body)
  }

  @Delete('admin/clientes/:id')
  adminDeleteCustomer(@CurrentIdentity() sub: string, @Param('id') customerId: string, @Query('farmacia') branch: string) {
    return this.commerce.adminDeleteCustomer(sub, customerId, branch)
  }

  @Get('admin/descuentos')
  adminDiscounts(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('q') query?: string) {
    return this.commerce.adminDiscounts(sub, branch, query)
  }

  @Post('admin/descuentos')
  adminCreateDiscount(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adminCreateDiscount(sub, body)
  }

  @Patch('admin/descuentos/:id')
  adminUpdateDiscount(@CurrentIdentity() sub: string, @Param('id') discountId: string, @Body() body: unknown) {
    return this.commerce.adminUpdateDiscount(sub, discountId, body)
  }

  @Delete('admin/descuentos/:id')
  adminDeleteDiscount(@CurrentIdentity() sub: string, @Param('id') discountId: string, @Query('farmacia') branch: string) {
    return this.commerce.adminDeleteDiscount(sub, discountId, branch)
  }

  @Get('admin/planillas')
  adminPayrolls(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('q') query?: string) {
    return this.commerce.adminPayrolls(sub, branch, query)
  }

  @Post('admin/planillas')
  adminCreatePayroll(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adminCreatePayroll(sub, body)
  }

  @Patch('admin/planillas/:id')
  adminUpdatePayroll(@CurrentIdentity() sub: string, @Param('id') payrollId: string, @Body() body: unknown) {
    return this.commerce.adminUpdatePayroll(sub, payrollId, body)
  }

  @Delete('admin/planillas/:id')
  adminDeletePayroll(@CurrentIdentity() sub: string, @Param('id') payrollId: string, @Query('farmacia') branch: string) {
    return this.commerce.adminDeletePayroll(sub, payrollId, branch)
  }

  @Get('admin/usuarios')
  adminUsers(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('q') query?: string) {
    return this.commerce.adminUsers(sub, branch, query)
  }

  @Post('admin/usuarios')
  adminCreateUser(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adminCreateUser(sub, body)
  }

  @Patch('admin/usuarios/:id')
  adminUpdateUser(@CurrentIdentity() sub: string, @Param('id') userId: string, @Body() body: unknown) {
    return this.commerce.adminUpdateUser(sub, userId, body)
  }

  @Delete('admin/usuarios/:id')
  adminDeleteUser(@CurrentIdentity() sub: string, @Param('id') userId: string, @Query('farmacia') branch: string) {
    return this.commerce.adminDeleteUser(sub, userId, branch)
  }

  @Get('admin/productos')
  adminProducts(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('q') query?: string) {
    return this.commerce.adminProducts(sub, branch, query)
  }

  @Patch('admin/productos/:codigo')
  adminUpdateProduct(@CurrentIdentity() sub: string, @Param('codigo') codigo: string, @Body() body: unknown) {
    return this.commerce.adminUpdateProduct(sub, codigo, body)
  }

  @Delete('admin/productos/:codigo')
  adminDeleteProduct(@CurrentIdentity() sub: string, @Param('codigo') codigo: string, @Query('farmacia') branch: string) {
    return this.commerce.adminDeleteProduct(sub, codigo, branch)
  }

  @Put('admin/medicamentos/:codigo')
  adminUpsertMedication(@CurrentIdentity() sub: string, @Param('codigo') codigo: string, @Body() body: unknown) {
    return this.commerce.adminUpsertMedication(sub, codigo, body)
  }

  @Delete('admin/medicamentos/:codigo')
  adminDeleteMedication(@CurrentIdentity() sub: string, @Param('codigo') codigo: string, @Query('farmacia') branch: string) {
    return this.commerce.adminDeleteMedication(sub, codigo, branch)
  }

  @Get('admin/empleados')
  adminEmployees(@CurrentIdentity() sub: string, @Query('farmacia') branch: string, @Query('q') query?: string) {
    return this.commerce.adminEmployees(sub, branch, query)
  }

  @Post('admin/empleados')
  adminCreateEmployee(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adminCreateEmployee(sub, body)
  }

  @Patch('admin/empleados/:id')
  adminUpdateEmployee(
    @CurrentIdentity() sub: string,
    @Param('id') employeeId: string,
    @Query('farmacia') branch: string,
    @Body() body: unknown,
  ) {
    return this.commerce.adminUpdateEmployee(sub, employeeId, branch, body)
  }

  @Get('admin/sucursales')
  adminBranches(@CurrentIdentity() sub: string) {
    return this.commerce.adminBranches(sub)
  }

  @Post('admin/sucursales')
  adminCreateBranch(@CurrentIdentity() sub: string, @Body() body: unknown) {
    return this.commerce.adminCreateBranch(sub, body)
  }

  @Patch('admin/sucursales/:id')
  adminUpdateBranch(@CurrentIdentity() sub: string, @Param('id') branchId: string, @Body() body: unknown) {
    return this.commerce.adminUpdateBranch(sub, branchId, body)
  }
}
