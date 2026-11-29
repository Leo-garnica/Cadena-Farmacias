import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module.js'
import { configureApplication } from './platform/http/create-application.js'
import { localServerOptions } from './platform/config/local-server-options.js'

async function bootstrap() {
  const app = configureApplication(await NestFactory.create(AppModule, { logger: false }))
  if (process.env.VERCEL === '1') {
    const port = Number(process.env.PORT ?? '3000')
    await app.listen(port, '0.0.0.0')
    return
  }
  const { host, port } = localServerOptions(process.env)
  await app.listen(port, host)
  console.info(`VitaFarma API: http://${host}:${port}/api/v1/health`)
}

void bootstrap()
