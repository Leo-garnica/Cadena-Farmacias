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

export function normalizeSslCa(raw?: string): string | undefined {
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

function remoteCommerceConnection(env: NodeJS.ProcessEnv): CommerceConnection | null {
  try {
    const raw = env.VITAFARMA_COMMERCE_DATABASE_URL?.trim()
    if (!raw) {
      if (env.VERCEL === '1') console.error('[commerce-db:config] missing VITAFARMA_COMMERCE_DATABASE_URL')
      return null
    }
    const supabaseRaw = env.SUPABASE_URL?.trim() ?? ''
    const supabase = new URL(supabaseRaw)
    if (supabase.protocol !== 'https:' || supabase.username || supabase.password || supabase.pathname !== '/') {
      console.error('[commerce-db:config] invalid SUPABASE_URL shape')
      return null
    }
    const url = new URL(raw)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.username || !url.password ||
        !/^\/[\w-]+$/u.test(url.pathname) || url.hash) {
      console.error('[commerce-db:config] invalid VITAFARMA_COMMERCE_DATABASE_URL syntax (check password for # / @ ? %)')
      return null
    }
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (['localhost', '127.0.0.1', '::1'].includes(host)) return null
    const user = decodeURIComponent(url.username)
    // Accept only dedicated least-privilege writer role (direct or Supabase pooler `vf_gestion.<project_ref>`).
    if (!/^vf_gestion(?:\.[a-z0-9-]+)?$/u.test(user)) {
      console.error('[commerce-db:config] rejected user (must be vf_gestion or vf_gestion.<ref>)')
      return null
    }
    const params = [...url.searchParams]
    const hasStrictTls = url.searchParams.get('sslmode') === 'verify-full'
    const onlyAllowedParams = params.every(([key, value]) =>
      (key === 'sslmode' && value === 'verify-full') || (key === 'pgbouncer' && value === 'true'),
    )
    if (!hasStrictTls || !onlyAllowedParams) {
      console.error('[commerce-db:config] invalid query params (expected sslmode=verify-full&pgbouncer=true)')
      return null
    }
    const ca = normalizeSslCa(env.VITAFARMA_DB_SSL_CA)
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
    console.error('[commerce-db:config] failed to parse URL (check special characters in password)')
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
