import 'reflect-metadata'
import type { INestApplication } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { NestFactory } from '@nestjs/core'
import { AppModule } from '../../app.module.js'
import { ApiExceptionFilter } from './api-exception.filter.js'

export function configureApplication<T extends INestApplication>(app: T): T {
  const expressApp = app as unknown as NestExpressApplication
  expressApp.useBodyParser?.('json', { limit: '1mb' })
  const server = app.getHttpAdapter().getInstance() as { disable?: (setting: string) => void }
  server.disable?.('x-powered-by')
  server.disable?.('etag')
  app.setGlobalPrefix('api/v1')
  app.useGlobalFilters(new ApiExceptionFilter())
  app.use((_request: unknown, response: { setHeader(name: string, value: string): void }, next: () => void) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    next()
  })
  app.enableShutdownHooks()
  return app
}

export async function createApplication() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false, bodyParser: false })
  return configureApplication(app)
}
