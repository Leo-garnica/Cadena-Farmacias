import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable,
  ServiceUnavailableException, type OnModuleDestroy,
} from '@nestjs/common'
import { Pool, type PoolClient } from 'pg'
import { commerceConnection } from '../../access/public.js'

@Injectable()
export class CommerceDatabase implements OnModuleDestroy {
  private pool?: Pool
  private poolKey?: string

  async onModuleDestroy() {
    await this.pool?.end()
  }

  async transaction<T>(operation: (db: PoolClient) => Promise<T>): Promise<T> {
    const config = commerceConnection(process.env)
    if (!config) throw new ServiceUnavailableException('Comercio no configurado en este entorno')
    const key = `${config.mode}:${config.host}:${config.port}:${config.database}:${config.user}`
    if (!this.pool || this.poolKey !== key) {
      await this.pool?.end().catch(() => {})
      this.pool = new Pool({
        host: config.host,
        port: config.port,
        database: config.database,
        user: config.user,
        password: config.password,
        ssl: config.ssl,
        max: 6,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 10000,
        application_name: 'vitafarma-comercio',
      })
      this.poolKey = key
      this.pool.on('error', () => {})
    }
    const client = await this.pool.connect().catch((error: unknown) => {
      const err = error as { code?: string; message?: string } | null
      const hasCa = Boolean(config.ssl && typeof config.ssl === 'object' && config.ssl.ca)
      console.error('[commerce-db:connect]', err?.code ?? 'ERR', err?.message ?? 'unknown', `ca=${hasCa}`)
      throw new ServiceUnavailableException()
    })
    let discard = false
    try {
      await client.query('BEGIN')
      // Transaction-local parameters stay compatible with Supabase Supavisor Transaction Pooler (port 6543).
      await client.query('SET LOCAL search_path = pg_catalog')
      await client.query("SET LOCAL statement_timeout = '7000'")
      await client.query("SET LOCAL lock_timeout = '5000'")
      await client.query("SET LOCAL TimeZone = 'America/La_Paz'")
      const marker = await client.query(
        `SELECT 1 FROM public.comercio_instalacion
         WHERE version = 'VF-COMERCIO-PUBLIC-1'
           AND current_user = 'vf_gestion'
           AND current_database() = $1
           AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname = current_user
             AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication))
           AND NOT has_schema_privilege(current_user, 'public', 'CREATE')`,
        [config.database],
      )
      if (marker.rowCount !== 1) throw new ForbiddenException()
      const result = await operation(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      try { await client.query('ROLLBACK') } catch { discard = true }
      if (error instanceof HttpException) throw error
      const err = error as { code?: string; message?: string } | null
      console.error('[commerce-db:tx]', err?.code ?? 'ERR', err?.message ?? 'unknown')
      const code = err?.code
      if (code === '23503' || code === '23505' || code === '55P03' || code === '40001' || code === '40P01' || code === 'P3101') {
        throw new ConflictException()
      }
      if (code === '23502' || code === '23514' || code?.startsWith('22') || code === 'P3102' || code === 'P3103' || code === 'P3105') {
        throw new BadRequestException()
      }
      throw new ServiceUnavailableException()
    } finally {
      client.release(discard)
    }
  }
}
