/**
 * Integration boundary with the Storefront Next (SFN) invalidation endpoint (SFN-2032). The endpoint accepts a
 * request and applies it later, so nothing here can tell whether a change is already visible.
 */

const ENDPOINT_PATH = '/action/amplience-cache-invalidation'
const TIMEOUT_MS = 30000

// Exact storefront hosts, comma-separated, set per deployment. Without it no deployed storefront is allowed.
const HOST_ENTRIES = (process.env.NEXT_PUBLIC_SFN_INVALIDATION_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)
// URL.host is lowercase and leaves out the default port, so any other spelling could never match.
const ALLOWED_HOSTS = HOST_ENTRIES.filter(
  (host) => /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/.test(host) && !host.endsWith(':443')
)

const NOT_AVAILABLE = 'Not available on this environment.'
const UNREACHABLE = 'The environment could not be reached.'

const formatDuration = (value, unit) => `${value} ${unit}${value === 1 ? '' : 's'}`

/**
 * @param {string} [requestId]
 * @returns {string} what to tell the editor about a request that may or may not have been recorded
 */
export const getUnknownOutcomeMessage = (requestId) =>
  'Your request may still take effect. Wait several minutes and check the affected page. If the change is still ' +
  'missing, allow additional time for propagation before resending.' +
  (requestId ? ' Keep the request ID for troubleshooting.' : '')

// Site names are unknown here, so a prefix of one segment, with or without a locale, may be a whole site. A page
// section such as /gifts/* looks the same and only misses the hint.
const mayBeWholeSite = (path) => /^\/+([^/*]+\/+)?((default|[a-z]{2}(-[a-z]{2})?)\/+)?\*$/i.test(path)

const ERROR_MESSAGES = {
  invalid_request: () => 'The request was not valid.',
  invalid_path: () =>
    'The path was not accepted. Start it with /, leave out the domain, query string and #, and use * only at the end.',
  unknown_site: () => 'This environment is not set up correctly.',
  unauthorized: () => 'The access token was rejected. Contact the team.',
  origin_not_allowed: () => UNREACHABLE,
  method_not_allowed: () => 'The request was not valid.',
  too_soon: (seconds) => `Wait ${seconds ? formatDuration(seconds, 'second') : 'a few minutes'}, then send it again.`,
  limit_reached: (seconds, { action, path }) => {
    const wait = seconds ? formatDuration(Math.ceil(seconds / 60), 'minute') : 'a few minutes'
    const alternative = action === 'content' && mayBeWholeSite(path) ? '' : ', or refresh the whole site (/*)'
    return `Too many recent requests. Wait ${wait}${alternative}.`
  },
  disabled: () => 'Cache refresh is switched off for this environment.',
  write_failed: () => 'Not sent. Try again in a few minutes.',
  marker_invalid: () => 'Cache refresh needs attention on this environment. Contact the team.',
  not_confirmed: (seconds, request, requestId) => getUnknownOutcomeMessage(requestId),
}

// For codes this version does not know. Any other status, such as 408 or 409, does not prove that nothing was written.
const CODE_BY_STATUS = {
  400: 'invalid_request',
  401: 'unauthorized',
  403: 'origin_not_allowed',
  405: 'method_not_allowed',
  413: 'invalid_request',
  415: 'invalid_request',
  422: 'invalid_request',
  429: 'too_soon',
}

const isFilledString = (value) => typeof value === 'string' && value.trim() !== ''

const getUrlProblem = (value) => {
  const invalid = `the URL must be exactly https://<storefront host>${ENDPOINT_PATH}.`
  let url
  try {
    url = new URL(value)
  } catch {
    return invalid
  }
  const isLocalDevelopment =
    process.env.NODE_ENV === 'development' && url.protocol === 'http:' && url.hostname === 'localhost'

  // The exact comparison also rules out credentials, a query string, a fragment and any other path.
  if (value !== `${url.origin}${ENDPOINT_PATH}` || (url.protocol !== 'https:' && !isLocalDevelopment)) {
    return invalid
  }
  if (!isLocalDevelopment && !ALLOWED_HOSTS.includes(url.host)) {
    return 'the host in the URL is not one of the hosts allowed in this deployment.'
  }
}

// Problems are shown on the page, so they name the setting and never its value.
const getEntryProblem = ({ label, url, token }) => {
  if (!isFilledString(label)) {
    return 'the label is missing.'
  }
  if (!isFilledString(token)) {
    return 'the token is missing.'
  }
  // A header cannot hold other characters: fetch would fail in a way that looks like a network error.
  if (!/^[\x20-\x7E]+$/.test(token.trim())) {
    return 'the token contains hidden or special characters. Copy it again.'
  }
  return getUrlProblem(url)
}

const getEntries = (installationParams) => {
  const entries = installationParams?.sfnTargets
  return Array.isArray(entries) ? entries.map((entry) => entry || {}) : []
}

const getDetails = (body) => ({
  ...(isFilledString(body?.requestId) && { requestId: body.requestId }),
  ...(isFilledString(body?.site) && { site: body.site }),
})

const createError = (editorMessage, { isOutcomeUnknown = false, followUpMessage = editorMessage, body } = {}) =>
  Object.assign(new Error('The invalidation request failed'), {
    editorMessage,
    followUpMessage,
    isOutcomeUnknown,
    ...getDetails(body),
  })

const createRejection = (status, body, request) => {
  if (status === 404) {
    return createError(NOT_AVAILABLE, { body })
  }
  const code = Object.keys(ERROR_MESSAGES).includes(body?.code) ? body.code : CODE_BY_STATUS[status] || 'not_confirmed'
  const isValidWait = Number.isInteger(body?.retryAfterSeconds) && body.retryAfterSeconds > 0
  const seconds = isValidWait ? body.retryAfterSeconds : undefined
  const isRefusedByLimit = code === 'too_soon' || code === 'limit_reached'
  const duration = seconds > 120 ? formatDuration(Math.ceil(seconds / 60), 'minute') : formatDuration(seconds, 'second')

  return createError(ERROR_MESSAGES[code](seconds, request, getDetails(body).requestId), {
    body,
    isOutcomeUnknown: code === 'not_confirmed',
    ...(isRefusedByLimit && {
      followUpMessage: `Refused. Another request is possible after ${seconds ? duration : 'a few minutes'}.`,
    }),
    ...(code === 'write_failed' && { followUpMessage: 'Not sent.' }),
  })
}

/**
 * @param {object} installationParams - Amplience installation parameters
 * @returns {{ id: string, label: string, url: string, token: string }[]} valid targets; empty when the extension
 * is not configured
 */
export const getTargets = (installationParams) =>
  getEntries(installationParams).flatMap((entry, index) =>
    getEntryProblem(entry) ? [] : [{ id: String(index), label: entry.label, url: entry.url, token: entry.token.trim() }]
  )

/**
 * @param {object} installationParams - Amplience installation parameters
 * @returns {string[]} what an administrator has to correct, in Amplience or in Vercel. Contains no setting values.
 */
export const getConfigurationProblems = (installationParams) => {
  const entries = getEntries(installationParams)
  const isMissingHosts = !HOST_ENTRIES.length && !getTargets(installationParams).length
  return [
    ...(entries.length ? [] : ['Amplience extension settings: the sfnTargets list is missing or empty.']),
    ...entries.flatMap((entry, index) => {
      const problem = getEntryProblem(entry)
      return problem ? [`Amplience extension settings, target ${index + 1}: ${problem}`] : []
    }),
    ...(isMissingHosts
      ? ['Vercel project settings: NEXT_PUBLIC_SFN_INVALIDATION_HOSTS is not set. Set it, then redeploy.']
      : []),
    ...(ALLOWED_HOSTS.length < HOST_ENTRIES.length
      ? ['Vercel project settings: NEXT_PUBLIC_SFN_INVALIDATION_HOSTS has an entry that is not a plain host name.']
      : []),
  ]
}

/**
 * Resolves only for a complete accepted response. Otherwise rejects with an error that carries an `editorMessage`
 * and, when the endpoint returned one, the `requestId`. `isOutcomeUnknown` means that the request may have been
 * recorded. `followUpMessage` replaces `editorMessage` while an earlier request has an unknown outcome: it does not
 * ask to send again. Never retries.
 * @param {{ url: string, token: string }} target - one of the targets from `getTargets`
 * @param {{ action: 'content', path: string } | { action: 'routing' }} request
 * @returns {Promise<{ requestId: string, site: string }>}
 */
export const sendInvalidation = async ({ url, token }, request) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let status
  let text
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sfn-Invalidation-Token': token },
      body: JSON.stringify(request),
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    })
    status = response.status
    text = await response.text()
  } catch {
    // The request may have arrived even though no answer did.
    const reason = controller.signal.aborted ? '' : `${UNREACHABLE} `
    throw createError(`${reason}${getUnknownOutcomeMessage()}`, { isOutcomeUnknown: true })
  } finally {
    clearTimeout(timer)
  }

  let body
  try {
    body = JSON.parse(text)
  } catch {
    const isRefusal = status === 404 || !!CODE_BY_STATUS[status]
    throw isRefusal
      ? createError(NOT_AVAILABLE)
      : createError(`${NOT_AVAILABLE} ${getUnknownOutcomeMessage()}`, { isOutcomeUnknown: true })
  }

  if (status === 202 && body?.status === 'accepted') {
    const details = getDetails(body)
    if (details.requestId && details.site) {
      return details
    }
  }
  throw createRejection(status, body, request)
}
