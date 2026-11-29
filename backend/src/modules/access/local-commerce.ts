export interface CommerceConnection {
  mode: 'local' | 'remote'
  url: URL
  host: string
  port: number
  database: string
  user: string
  password: string
  ssl: false | { rejectUnauthorized: true; ca?: string }
}

function localCommerceUrl(raw: string | undefined, role: string): URL | null {
  try {
    const url = new URL(raw ?? '')
    if (url.protocol !== 'postgresql:' || url.host !== '127.0.0.1:55432' ||
        url.pathname !== '/vitafarma_comercio' || url.username !== role ||
        !url.password || url.search || url.hash) return null
    return url
  } catch {
    return null
  }
}

function remoteCommerceConnection(env: NodeJS.ProcessEnv): CommerceConnection | null {
  try {
    const raw = env.VITAFARMA_COMMERCE_DATABASE_URL
    if (!raw) return null
    const supabase = new URL(env.SUPABASE_URL ?? '')
    if (supabase.protocol !== 'https:' || supabase.username || supabase.password || supabase.pathname !== '/') return null
    const url = new URL(raw)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.username || !url.password ||
        !/^\/[\w-]+$/u.test(url.pathname) || url.hash) return null
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (['localhost', '127.0.0.1', '::1'].includes(host)) return null
    const user = decodeURIComponent(url.username)
    // Accept only dedicated least-privilege writer role (direct or Supabase pooler `vf_gestion.<project_ref>`).
    if (!/^vf_gestion(?:\.[a-z0-9-]+)?$/u.test(user)) return null
    const params = [...url.searchParams]
    const hasStrictTls = url.searchParams.get('sslmode') === 'verify-full'
    const onlyAllowedParams = params.every(([key, value]) =>
      (key === 'sslmode' && value === 'verify-full') || (key === 'pgbouncer' && value === 'true'),
    )
    if (!hasStrictTls || !onlyAllowedParams) return null
    const ca = env.VITAFARMA_DB_SSL_CA?.trim().replace(/\\n/g, '\n')
    return {
      mode: 'remote',
      url,
      host,
      port: Number(url.port || 5432),
      database: url.pathname.slice(1),
      user,
      password: decodeURIComponent(url.password),
      ssl: ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true },
    }
  } catch {
    return null
  }
}

export function commerceConnection(env: NodeJS.ProcessEnv): CommerceConnection | null {
  if (env.VITAFARMA_COMERCIO_LOCAL === '1' && env.SUPABASE_URL === 'http://127.0.0.1:55433' &&
      localCommerceUrl(env.DATABASE_URL, 'vf_lector')) {
    const url = localCommerceUrl(env.VITAFARMA_PRACTICA_WRITE_URL, 'vf_gestion')
    if (url) {
      return {
        mode: 'local',
        url,
        host: url.hostname,
        port: Number(url.port),
        database: url.pathname.slice(1),
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        ssl: false,
      }
    }
  }
  return remoteCommerceConnection(env)
}

export function localCommerceWriter(env: NodeJS.ProcessEnv): URL | null {
  return commerceConnection(env)?.url ?? null
}
