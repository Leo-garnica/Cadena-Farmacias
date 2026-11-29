import { Injectable, Module, ServiceUnavailableException, type OnApplicationShutdown } from '@nestjs/common'
import pg, { type PoolClient, type PoolConfig } from 'pg'

const readTables = ['farmacia', 'ciudad', 'categoria', 'producto', 'stock', 'lote', 'medicamento']

function normalizeSslCa(raw?: string): string | undefined {
  if (!raw) return undefined
  const unescaped = raw.trim().replace(/^['"]|['"]$/g, '').replace(/\\n/g, '\n').replace(/\r\n/g, '\n')
  if (!unescaped) return undefined
  const blocks = [...unescaped.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)]
  if (!blocks.length) return unescaped
  return blocks.map(match => {
    const body = match[1].replace(/\s+/g, '')
    const lines = body.match(/.{1,64}/g) ?? []
    return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----`
  }).join('\n')
}

function connection(raw?: string): PoolConfig | undefined {
  try {
    const trimmed = raw?.trim()
    if (!trimmed) {
      if (process.env.VERCEL === '1') console.error('[read-db:config] missing DATABASE_URL')
      return
    }
    const url = new URL(trimmed)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.username || !url.password || !/^\/[\w-]+$/.test(url.pathname) || url.hash) {
      console.error('[read-db:config] invalid DATABASE_URL syntax (check password for # / @ ? %)')
      return
    }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if ([...url.searchParams].some(([key, value]) =>
      !((key === 'sslmode' && (value === 'verify-full' || (local && value === 'disable')))
        || (!local && key === 'pgbouncer' && value === 'true')),
    )) {
      console.error('[read-db:config] invalid DATABASE_URL query params')
      return
    }
    const user = decodeURIComponent(url.username)
    if (/^(postgres|service_role|supabase_admin)(\.|$)/iu.test(user)) {
      console.error('[read-db:config] rejected privileged user')
      return
    }
    const ca = normalizeSslCa(process.env.VITAFARMA_DB_SSL_CA)
    return {
      host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 5432), database: url.pathname.slice(1),
      user, password: decodeURIComponent(url.password),
      ssl: !local || url.searchParams.get('sslmode') === 'verify-full'
        ? (ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true })
        : false,
      max: 6, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, statement_timeout: 4000,
      query_timeout: 6000, application_name: 'vitafarma-lecturas',
    }
  } catch {
    console.error('[read-db:config] failed to parse DATABASE_URL')
    return
  }
}

// Check effective privileges on the connection used by the request, including inherited grants.
const privileges = `
  SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
    AND NOT has_schema_privilege(current_user, 'public', 'CREATE')
    AND NOT has_database_privilege(current_user, current_database(), 'CREATE')
    AND (SELECT bool_and(has_table_privilege(current_user, format('public.%I', t), 'SELECT')) FROM unnest($1::text[]) t)
    AND NOT EXISTS (
      SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
        AND (has_table_privilege(current_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
          OR has_any_column_privilege(current_user, c.oid, 'INSERT,UPDATE')
          OR (c.relname <> ALL($1::text[]) AND has_any_column_privilege(current_user, c.oid, 'SELECT')))
    ) AS allowed FROM pg_roles r WHERE r.rolname = current_user`

@Injectable()
export class ReadDatabase implements OnApplicationShutdown {
  private readonly pool?: pg.Pool

  constructor() {
    const config = connection(process.env.DATABASE_URL)
    if (config) {
      this.pool = new pg.Pool(config)
      // The pool discards an idle connection on error; the next request gets its own connection.
      this.pool.on('error', () => {})
    }
  }

  async read<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool) throw new ServiceUnavailableException()
    let client: PoolClient | undefined
    let discard = false
    try {
      client = await this.pool.connect()
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      const rights = await client.query<{ allowed: boolean }>(privileges, [readTables])
      if (!rights.rows[0]?.allowed) throw new Error('Permisos de lectura incompatibles')
      const result = await operation(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      discard = true
      const err = error as { code?: string; message?: string } | null
      console.error('[read-db]', err?.code ?? 'ERR', err?.message ?? 'unknown', `ca=${Boolean(process.env.VITAFARMA_DB_SSL_CA?.trim())}`)
      throw new ServiceUnavailableException()
    } finally {
      // A discarded connection also terminates any unfinished transaction.
      client?.release(discard)
    }
  }

  async check() {
    await this.read(client => client.query('SELECT id_farmacia FROM public.farmacia LIMIT 1'))
  }

  async onApplicationShutdown() { await this.pool?.end() }
}

@Module({ providers: [ReadDatabase], exports: [ReadDatabase] })
export class ReadDatabaseModule {}
