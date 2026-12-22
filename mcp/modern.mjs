// MCP revision 2026-07-28. Every request names its own protocol version and
// client capabilities, and nothing is remembered from the request before it.
// A client that opens with `initialize` is served by server.mjs as before.

/** The revision that has no handshake. */
export const MODERN_PROTOCOL = '2026-07-28'

const META = 'io.modelcontextprotocol/'
const VERSION_KEY = `${META}protocolVersion`
const CAPABILITIES_KEY = `${META}clientCapabilities`
const CLIENT_KEY = `${META}clientInfo`
const SERVER_KEY = `${META}serverInfo`
export const SUBSCRIPTION_KEY = `${META}subscriptionId`

const METHOD_NOT_FOUND = -32601
const INVALID_PARAMS = -32602
const UNSUPPORTED_VERSION = -32022

/** The methods only this revision has. */
const MODERN_ONLY = new Set(['server/discover', 'subscriptions/listen'])
/** The methods this revision removed. */
const REMOVED = new Set([
  'ping', 'logging/setLevel', 'resources/subscribe', 'resources/unsubscribe',
])

const HOUR_MS = 3600000
/** Built into the server, and the same for everyone, so it may be kept. */
const STATIC = Object.freeze({ ttlMs: HOUR_MS, cacheScope: 'public' })
const CACHE_HINTS = Object.freeze({
  'server/discover': STATIC,
  'tools/list': STATIC,
  'prompts/list': STATIC,
  'resources/list': STATIC,
  'resources/templates/list': STATIC,
  // A board read is out of date as soon as another seat writes.
  'resources/read': Object.freeze({ ttlMs: 0, cacheScope: 'private' }),
})

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const metaOf = params => (isObject(params) && isObject(params._meta) ? params._meta : {})

/** Whether `message` is a request of this revision, by its `_meta` or its method. */
export function isModern({ id, method, params }) {
  if (id === undefined || typeof method !== 'string' || method === 'initialize') return false
  return MODERN_ONLY.has(method) || metaOf(params)[VERSION_KEY] !== undefined
}

/** Why a request of this revision is refused, as a JSON-RPC error, or undefined. */
export function modernError({ method, params }, supported) {
  const meta = metaOf(params)
  const requested = meta[VERSION_KEY]
  if (typeof requested !== 'string') {
    return { code: INVALID_PARAMS, message: `_meta needs ${VERSION_KEY}` }
  }
  if (requested !== MODERN_PROTOCOL) {
    const data = { supported, requested }
    return { code: UNSUPPORTED_VERSION, message: 'Unsupported protocol version', data }
  }
  if (!isObject(meta[CAPABILITIES_KEY])) {
    return { code: INVALID_PARAMS, message: `_meta needs ${CAPABILITIES_KEY}` }
  }
  return REMOVED.has(method)
    ? { code: METHOD_NOT_FOUND, message: `${method} is not part of ${MODERN_PROTOCOL}` }
    : undefined
}

/** The client's own name in this request, or undefined. */
export const modernClient = params => metaOf(params)[CLIENT_KEY]?.name

/** `result` with the fields this revision puts on every result of `method`. */
export function modernResult(method, result, serverInfo) {
  return {
    resultType: 'complete', ...CACHE_HINTS[method], ...result,
    _meta: { ...result._meta, [SERVER_KEY]: serverInfo },
  }
}

/** The resource URIs a `subscriptions/listen` request asks about. */
export function listenedUris(params) {
  const wanted = params?.notifications?.resourceSubscriptions
  return Array.isArray(wanted) ? wanted.filter(uri => typeof uri === 'string') : []
}

/** The first message of a subscription: which of the wanted URIs are watched. */
export function acknowledgement(id, uris) {
  return {
    method: 'notifications/subscriptions/acknowledged',
    params: {
      _meta: { [SUBSCRIPTION_KEY]: id },
      notifications: uris.length > 0 ? { resourceSubscriptions: uris } : {},
    },
  }
}
