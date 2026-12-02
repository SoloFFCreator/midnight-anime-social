import { getFirebaseAdmin } from './_distribution.js'

const ISSUER = 'https://www.midnightanime.bond'
const DEFAULT_REDIRECT_URI = 'https://midnightsocial.bond/oauth/midnight-anime/callback'
const CLIENT_ID_PATTERN = /^ma_client_[A-Za-z0-9_-]{24,}$/
const CLIENT_SECRET_PATTERN = /^ma_secret_[A-Za-z0-9_-]{24,}$/
const CODE_PATTERN = /^ma_code_[A-Za-z0-9_-]{24,256}$/
const VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/

function getConfig() {
  const clientId = String(process.env.MIDNIGHT_ANIME_OAUTH_CLIENT_ID || '').trim()
  const clientSecret = String(process.env.MIDNIGHT_ANIME_OAUTH_CLIENT_SECRET || '').trim()
  const redirectUri = String(process.env.MIDNIGHT_ANIME_OAUTH_REDIRECT_URI || DEFAULT_REDIRECT_URI).trim()
  let callback
  try { callback = new URL(redirectUri) } catch { return null }
  const productionOrigin = new Set(['https://midnightsocial.bond', 'https://social.midnightanime.bond'])
  const localOrigin = callback.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(callback.hostname)
  if (callback.pathname !== '/oauth/midnight-anime/callback' || callback.search || callback.hash) return null
  if (!productionOrigin.has(callback.origin) && !localOrigin) return null
  if (!CLIENT_ID_PATTERN.test(clientId) || !CLIENT_SECRET_PATTERN.test(clientSecret) || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) return null
  return { clientId, clientSecret, redirectUri, origin: callback.origin }
}

function json(res, status, body) {
  res.setHeader('Cache-Control', 'no-store, private')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  return res.status(status).json(body)
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string' && Buffer.byteLength(req.body) <= 8192) {
    try { return JSON.parse(req.body) } catch { return null }
  }
  return null
}

async function revokeTransientToken(token) {
  if (!token) return
  await fetch(`${ISSUER}/api/oauth/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token }),
  }).catch(() => {})
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private')
  res.setHeader('X-Content-Type-Options', 'nosniff')

  if (req.method === 'GET') {
    const config = getConfig()
    if (!config) return json(res, 503, { error: 'Midnight Anime sign-in is not configured on this deployment.' })
    return json(res, 200, {
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      authorizationEndpoint: `${ISSUER}/oauth/authorize`,
    })
  }

  if (req.method !== 'POST') return json(res, 405, { error: 'Use GET or POST.' })
  const config = getConfig()
  if (!config) return json(res, 503, { error: 'Midnight Anime sign-in is not configured on this deployment.' })
  if (String(req.headers?.origin || '') !== config.origin) return json(res, 403, { error: 'Sign-in request origin is not allowed.' })

  const body = readBody(req)
  const code = String(body?.code || '')
  const codeVerifier = String(body?.codeVerifier || '')
  if (!CODE_PATTERN.test(code) || !VERIFIER_PATTERN.test(codeVerifier)) {
    return json(res, 400, { error: 'The sign-in response is invalid or expired. Please try again.' })
  }

  let accessToken = ''
  let refreshToken = ''
  try {
    const tokenResponse = await fetch(`${ISSUER}/api/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.redirectUri,
        code_verifier: codeVerifier,
      }),
    })
    const token = await tokenResponse.json().catch(() => null)
    if (!tokenResponse.ok || typeof token?.access_token !== 'string' || typeof token?.refresh_token !== 'string') {
      return json(res, 401, { error: 'Midnight Anime could not verify this sign-in. Please start again.' })
    }
    accessToken = token.access_token
    refreshToken = token.refresh_token

    const profileResponse = await fetch(`${ISSUER}/api/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    })
    const claims = await profileResponse.json().catch(() => null)
    const uid = typeof claims?.sub === 'string' ? claims.sub : ''
    if (!profileResponse.ok || !uid || uid.length > 128 || /\s/.test(uid)) {
      return json(res, 401, { error: 'Midnight Anime returned an invalid account identity.' })
    }

    const { auth: adminAuth } = getFirebaseAdmin()
    const user = await adminAuth.getUser(uid)
    const firebaseCustomToken = await adminAuth.createCustomToken(user.uid)
    return json(res, 200, { firebaseCustomToken })
  } catch {
    return json(res, 503, { error: 'Midnight Anime sign-in could not be completed. Check the server setup and try again.' })
  } finally {
    await Promise.allSettled([revokeTransientToken(accessToken), revokeTransientToken(refreshToken)])
  }
}
