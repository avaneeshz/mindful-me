import { serviceRoleClient } from '../_shared/supabaseClients.ts'
import {
  DAY_SCHEMA,
  RATE_LIMIT_PER_MINUTE,
  SCHEMA_VERSION,
  MAX_RANGE_DAYS,
  bearerToken,
  isValidIsoDate,
  parseFormat,
  parseInclude,
  parseRange,
  parseRoute,
  renderRangeMarkdown,
  sha256,
  toByteaHex,
} from '../_shared/chatApi.ts'

/**
 * Chat Data API — a read-only view of one user's logged data for an external
 * chatbot. See CHATBOT-DATA-CONTRACT.md for the public contract.
 *
 *   GET /v1/me
 *   GET /v1/days/{YYYY-MM-DD}
 *   GET /v1/range?from=YYYY-MM-DD&to=YYYY-MM-DD
 *   GET /v1/schema
 *   optional: ?include=activities,notes,values,supplements,context
 *             ?format=json|markdown
 *
 * Auth: `Authorization: Bearer mm_...`, a token the user created
 * (`create_chat_api_token`). It is NOT a Supabase JWT, so this function must be
 * deployed with JWT verification off (`supabase functions deploy chat-api
 * --no-verify-jwt`); the token check below is the only gate. The token is
 * hashed here and matched in Postgres (`internal.chat_api_authorize`), which
 * also enforces expiry, revocation and the rate limit.
 *
 * The user id used for every read comes from the token row — never from a
 * query parameter. Nothing is logged except the HTTP status.
 */

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } })
}

function fail(status: number, code: string, message: string, extra: Record<string, string> = {}): Response {
  return json({ error: { code, message } }, status, extra)
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET') return fail(405, 'method_not_allowed', 'Only GET is supported.', { Allow: 'GET' })

  const url = new URL(req.url)
  const route = parseRoute(url.pathname)
  if (route.kind === 'not_found') return fail(404, 'not_found', 'Unknown endpoint.')

  const token = bearerToken(req.headers.get('Authorization'))
  if (!token) return fail(401, 'unauthorized', 'Missing or invalid token.')

  const admin = serviceRoleClient()
  const { data: auth, error: authError } = await admin.rpc('chat_api_authorize', {
    p_token_hash: toByteaHex(await sha256(token)),
    p_limit_per_minute: RATE_LIMIT_PER_MINUTE,
  })
  if (authError || !auth) return fail(500, 'server_error', 'Could not check the token.')
  if (!auth.ok) {
    if (auth.reason === 'rate_limited') {
      return fail(429, 'rate_limited', 'Too many requests.', { 'Retry-After': String(auth.retryAfterSeconds ?? 60) })
    }
    return fail(401, 'unauthorized', 'Missing, expired or revoked token.')
  }
  const userId: string = auth.userId

  if (route.kind === 'schema') {
    return json({ schemaVersion: SCHEMA_VERSION, maxRangeDays: MAX_RANGE_DAYS, day: DAY_SCHEMA })
  }

  if (route.kind === 'me') {
    const { data, error } = await admin.rpc('chat_export_meta', { p_user_id: userId })
    if (error || !data) return fail(500, 'server_error', 'Could not load account details.')
    return json({ ...data, locale: null, schemaVersion: SCHEMA_VERSION })
  }

  const include = parseInclude(url.searchParams.get('include'))
  if (!include.ok) return fail(400, 'bad_request', include.message)
  const format = parseFormat(url.searchParams.get('format'))
  if (!format.ok) return fail(400, 'bad_request', format.message)

  let from: string
  let to: string
  if (route.kind === 'day') {
    if (!isValidIsoDate(route.date)) return fail(400, 'bad_request', 'The date must be a real date written YYYY-MM-DD.')
    from = to = route.date
  } else {
    const range = parseRange(url.searchParams.get('from'), url.searchParams.get('to'))
    if (!range.ok) return fail(400, 'bad_request', range.message)
    ;({ from, to } = range.value)
  }

  const { data: meta } = await admin.rpc('chat_export_meta', { p_user_id: userId })
  if (meta?.firstDataDate && to < meta.firstDataDate) {
    return fail(404, 'no_data_window', `No data before ${meta.firstDataDate}.`)
  }

  const { data: days, error } = await admin.rpc('chat_export_days', {
    p_user_id: userId,
    p_from: from,
    p_to: to,
    p_include: include.value,
  })
  if (error || !Array.isArray(days)) return fail(500, 'server_error', 'Could not load the data.')

  const body = days.map((d: Record<string, unknown>) => ({ schemaVersion: SCHEMA_VERSION, ...d }))

  if (format.value === 'markdown') {
    return new Response(renderRangeMarkdown(days), {
      headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  return json(route.kind === 'day' ? body[0] : body)
})
