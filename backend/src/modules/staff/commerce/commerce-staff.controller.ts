import { BadRequestException, Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common'
import { CurrentIdentity, CurrentIdentityEmail, VerifiedIdentity } from '../../access/public.js'
import { CommerceStaff } from './commerce-staff.service.js'
import {
  actorId, bodyObject, emailField, identifier, isoDate, nameField,
  optionalCiField, optionalIsoDate, optionalNitField, optionalShortText, resolution, staffRole,
} from './staff-input.js'

@Controller('comercio')
@VerifiedIdentity()
export class CommerceStaffController {
  constructor(@Inject(CommerceStaff) private readonly staff: CommerceStaff) {}

  @Get('identidad')
  identity(@CurrentIdentity() subject: string) {
    return this.staff.identity(subject)
  }

  @Post('clientes')
  customer(@CurrentIdentity() subject: string, @CurrentIdentityEmail() email: string | null, @Body() input: unknown) {
    const body = bodyObject(input)
    return this.staff.registerCustomer(subject, nameField(body.nombre), emailField(email), {
      apellidos: optionalShortText(body.apellidos, 100),
      ci: optionalCiField(body.ci),
      nit: optionalNitField(body.nit),
      telefono: optionalShortText(body.telefono, 20),
      direccion: optionalShortText(body.direccion, 200),
    })
  }

  @Post('accesos/solicitudes')
  request(@CurrentIdentity() subject: string, @CurrentIdentityEmail() email: string | null, @Body() input: unknown) {
    const body = bodyObject(input)
    return this.staff.requestStaff(subject, nameField(body.nombre), emailField(email), identifier(body.sucursal), staffRole(body.rol))
  }

  @Get('accesos/solicitudes')
  requests(@CurrentIdentity() subject: string) {
    return this.staff.requests(subject)
  }

  @Patch('accesos/solicitudes/:id')
  resolve(@CurrentIdentity() subject: string, @Param('id') id: string, @Body() input: unknown) {
    return this.staff.resolve(subject, identifier(id), resolution(bodyObject(input).estado))
  }

  @Get('accesos/personal')
  listStaff(@CurrentIdentity() subject: string, @Query('sucursal') branch: unknown) {
    return this.staff.staffList(subject, identifier(branch))
  }

  @Patch('accesos/personal/:sub')
  updateStaffStatus(@CurrentIdentity() subject: string, @Param('sub') target: string, @Body() input: unknown) {
    const body = bodyObject(input)
    if (typeof body.activo !== 'boolean') throw new BadRequestException()
    return this.staff.setStaffActive(subject, identifier(body.sucursal), actorId(target), body.activo)
  }

  @Delete('accesos/personal/:sub')
  deleteStaff(@CurrentIdentity() subject: string, @Param('sub') target: string, @Query('sucursal') branch: unknown) {
    return this.staff.deleteStaff(subject, identifier(branch), actorId(target))
  }

  @Get('accesos/turnos')
  branchShifts(@CurrentIdentity() subject: string, @Query('sucursal') branch: unknown) {
    return this.staff.branchShifts(subject, identifier(branch))
  }

  @Post('accesos/turnos/asignar')
  assignShift(@CurrentIdentity() subject: string, @Body() input: unknown) {
    const body = bodyObject(input)
    return this.staff.assignShift(
      subject,
      identifier(body.sucursal),
      actorId(String(body.empleadoSub ?? '')),
      identifier(body.turnoId),
      isoDate(body.fechaInicio),
      optionalIsoDate(body.fechaFin),
    )
  }

  @Delete('accesos/turnos/:id')
  deleteShift(@CurrentIdentity() subject: string, @Param('id') id: string) {
    return this.staff.deleteShift(subject, identifier(id))
  }
}
