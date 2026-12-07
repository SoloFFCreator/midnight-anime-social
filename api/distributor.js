import crypto from 'node:crypto'
import { HeadObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider'
import { getDistributionS3, getFirebaseAdmin, respond } from './_distribution.js'
import { normalizeArtistHandle } from '../server/distribution/artist.js'

const COOKIE = 'midnight_distributor_session'
const SESSION_SECONDS = 8 * 60 * 60
const MAX_BYTES = 500_000_000
const AUDIO_TYPES = new Set(['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/flac', 'audio/aac', 'audio/ogg', 'audio/mp4', 'audio/webm', 'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'])
const blockedHosts = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com|spotify\.com|scdn\.co|tiktok\.com|tiktokcdn\.com|songsaver\.org)$/i
const loginAttempts = new Map()
let s3Client

function hmac(value) { return crypto.createHmac('sha256', process.env.DISTRIBUTOR_SESSION_SECRET || '').update(value).digest('base64url') }
function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest()
  const y = crypto.createHash('sha256').update(String(b)).digest()
  return crypto.timingSafeEqual(x, y)
}
function readCookie(req) {
  const raw = String(req.headers.cookie || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`))
  try { return raw ? decodeURIComponent(raw.slice(COOKIE.length + 1)) : '' } catch { return '' }
}
function sessionFrom(req) {
  const secret = process.env.DISTRIBUTOR_SESSION_SECRET || ''
  if (secret.length < 32) return false
  const token = readCookie(req)
  const dot = token.lastIndexOf('.')
  if (dot < 1) return false
  const payload = token.slice(0, dot)
  if (!safeEqual(token.slice(dot + 1), hmac(payload))) return false
  try { return Number(JSON.parse(Buffer.from(payload, 'base64url').toString()).exp) > Math.floor(Date.now() / 1000) } catch { return false }
}
function cookie(value, maxAge) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/api/distributor; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`
}
function getS3() {
  const bucket = process.env.S3_BUCKET_NAME
  if (!bucket || !process.env.AWS_REGION || !process.env.AWS_ROLE_ARN) throw new Error('Private music storage is not configured.')
  if (!s3Client) s3Client = new S3Client({ region: process.env.AWS_REGION, credentials: awsCredentialsProvider({ audience: 'https://sts.amazonaws.com', roleArn: process.env.AWS_ROLE_ARN }) })
  return { client: s3Client, bucket }
}
function cleanText(value, max) { return String(value || '').trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) }
function safeAudioUrl(value) {
  const text = cleanText(value, 2048)
  let url
  try { url = new URL(text) } catch { throw Object.assign(new Error('Enter a valid HTTPS direct audio URL.'), { statusCode: 400 }) }
  if (url.protocol !== 'https:' || url.username || url.password || blockedHosts.test(url.hostname) || url.hostname === 'localhost' || url.hostname.endsWith('.local')) {
    throw Object.assign(new Error('Only HTTPS direct-audio hosts are accepted. YouTube, TikTok, Spotify and downloader/ripper links are not supported.'), { statusCode: 400 })
  }
  return url.toString()
}
function extension(name, type) {
  const fromName = String(name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)
  if (fromName) return fromName
  const fallback = { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v' }
  return fallback[type] || 'bin'
}
function ipKey(req) { return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim() }
function limited(ip) {
  const current = loginAttempts.get(ip)
  const now = Date.now()
  if (!current || current.until < now) { loginAttempts.set(ip, { count: 1, until: now + 15 * 60_000 }); return false }
  current.count += 1
  return current.count > 8
}
function bodyOf(req) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string') return JSON.parse(req.body)
  return {}
}

export default async function handler(req, res) {
  const action = String(req.query?.action || '')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (action === 'login' && req.method === 'POST') {
    const username = process.env.DISTRIBUTOR_LOGIN_USERNAME || ''
    const password = process.env.DISTRIBUTOR_LOGIN_PASSWORD || ''
    const secret = process.env.DISTRIBUTOR_SESSION_SECRET || ''
    if (!username || !password || secret.length < 32) return respond(res, 503, { error: 'Distributor login is not configured on the server.' })
    const ip = ipKey(req)
    if (limited(ip)) return respond(res, 429, { error: 'Too many login attempts. Wait 15 minutes and try again.' })
    let input
    try { input = bodyOf(req) } catch { return respond(res, 400, { error: 'Invalid login request.' }) }
    if (!safeEqual(input.username || '', username) || !safeEqual(input.password || '', password)) return respond(res, 401, { error: 'Username or password is incorrect.' })
    loginAttempts.delete(ip)
    const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })).toString('base64url')
    res.setHeader('Set-Cookie', cookie(`${payload}.${hmac(payload)}`, SESSION_SECONDS))
    return respond(res, 200, { authenticated: true })
  }
  if (action === 'logout' && req.method === 'POST') {
    res.setHeader('Set-Cookie', cookie('', 0))
    return respond(res, 200, { authenticated: false })
  }
  if (action === 'catalog' && req.method === 'GET') {
    try {
      const { db } = getFirebaseAdmin()
      const snap = await db.ref('musicLibrary').get()
      const tracks = Object.values(snap.val() || {}).filter((item) => item.status === 'published' && item.rightsConfirmed === true)
      const { client, bucket } = getS3()
      const output = await Promise.all(tracks.map(async (item) => {
        let url = item.streamUrl || ''
        if (item.sourceType === 'upload' && item.audioKey?.startsWith('distribution/catalog/manual/')) {
          url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: item.audioKey, ResponseContentType: item.contentType || 'audio/mpeg' }), { expiresIn: 300 })
        }
        return { id: item.id, title: item.title, artist: item.artist, artistUid: item.artistUid || '', artistHandle: item.artistHandle || '', artworkUrl: item.artworkUrl || '', url, contentType: item.contentType || 'audio/mpeg', createdAt: item.createdAt }
      }))
      return respond(res, 200, { tracks: output.filter((item) => item.url) })
    } catch (error) {
      console.error('Distributor public music catalogue unavailable:', error?.message || error)
      return respond(res, 503, { error: 'Music catalogue is temporarily unavailable.' })
    }
  }
  if (!sessionFrom(req)) return respond(res, 401, { error: 'Distributor sign-in required.' })
  try {
    const { db } = getFirebaseAdmin()
    if (action === 'me' && req.method === 'GET') return respond(res, 200, { authenticated: true })
    if (action === 'list' && req.method === 'GET') {
      const snap = await db.ref('musicLibrary').get()
      const { client, bucket } = getS3()
      const tracks = await Promise.all(Object.values(snap.val() || {}).map(async (item) => {
        let previewUrl = item.sourceType === 'direct' ? item.streamUrl : ''
        if (item.sourceType === 'upload' && item.audioKey?.startsWith('distribution/catalog/manual/')) previewUrl = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: item.audioKey, ResponseContentType: item.contentType || 'audio/mpeg' }), { expiresIn: 300 })
        return { ...item, audioKey: undefined, streamUrl: undefined, previewUrl }
      }))
      return respond(res, 200, { tracks: tracks.sort((a, b) => Number(b.createdAt) - Number(a.createdAt)) })
    }
    if (action === 'upload-url' && req.method === 'POST') {
      const input = bodyOf(req)
      const contentType = cleanText(input.contentType, 100).toLowerCase()
      const size = Number(input.size)
      if (input.rightsConfirmed !== true) return respond(res, 400, { error: 'Confirm rights to the recording and composition before uploading.' })
      if (!AUDIO_TYPES.has(contentType)) return respond(res, 415, { error: 'Choose an audio file, or a video file whose audio you own or are licensed to use.' })
      if (contentType.startsWith('video/') && input.audioFromUploadedVideo !== true) return respond(res, 400, { error: 'Confirm that audio from this uploaded video is authorized for use.' })
      if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) return respond(res, 413, { error: 'Music files must be no larger than 500 MB.' })
      const { client, bucket } = getS3()
      const key = `distribution/catalog/manual/${crypto.randomUUID()}.${extension(input.filename, contentType)}`
      const signed = await createPresignedPost(client, { Bucket: bucket, Key: key, Conditions: [['content-length-range', 1, size], ['eq', '$Content-Type', contentType]], Fields: { 'Content-Type': contentType }, Expires: 300 })
      return respond(res, 200, { ...signed, key, expiresIn: 300 })
    }
    if (action === 'save' && req.method === 'POST') {
      const input = bodyOf(req)
      if (input.rightsConfirmed !== true) return respond(res, 400, { error: 'Confirm you control or have permission for the recording and composition, and can authorize playback in Midnight Social Reels.' })
      const title = cleanText(input.title, 120)
      const artist = cleanText(input.artist, 160)
      if (!title || !artist) return respond(res, 400, { error: 'Song title and artist are required.' })
      const artistHandle = normalizeArtistHandle(input.artistHandle)
      let artistUid = ''
      if (artistHandle) {
        const handleSnapshot = await db.ref(`handleIndex/${artistHandle}`).get()
        artistUid = String(handleSnapshot.val() || '')
        if (!artistUid) return respond(res, 400, { error: `No Midnight Social account currently uses @${artistHandle}. Check the handle and try again.` })
        const profileSnapshot = await db.ref(`profiles/${artistUid}`).get()
        const artistProfile = profileSnapshot.val()
        if (!artistProfile || String(artistProfile.username || '').toLowerCase() !== artistHandle) return respond(res, 400, { error: `@${artistHandle} is no longer linked to an active profile. Refresh the handle and try again.` })
      }
      const artworkUrl = input.artworkUrl ? safeAudioUrl(input.artworkUrl) : ''
      const item = {
        id: crypto.randomUUID(), title, artist, artworkUrl, artistUid, artistHandle,
        createdAt: Date.now(), status: 'published', rightsConfirmed: true,
        audioFromUploadedVideo: input.audioFromUploadedVideo === true,
        sourceType: '', contentType: '', audioKey: '', streamUrl: '',
      }
      if (input.sourceType === 'upload') {
        const key = String(input.audioKey || '')
        if (!/^distribution\/catalog\/manual\/[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(key)) return respond(res, 400, { error: 'Invalid uploaded music file reference.' })
        const { client, bucket } = getS3()
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
        if (!head.ContentType || !AUDIO_TYPES.has(head.ContentType.toLowerCase()) || Number(head.ContentLength) > MAX_BYTES) return respond(res, 400, { error: 'Uploaded file is missing or has an unsupported media type.' })
        item.sourceType = 'upload'; item.audioKey = key; item.contentType = head.ContentType.toLowerCase()
      } else if (input.sourceType === 'direct') {
        item.sourceType = 'direct'; item.streamUrl = safeAudioUrl(input.streamUrl); item.contentType = cleanText(input.contentType || 'audio/mpeg', 100).toLowerCase()
        if (!item.contentType.startsWith('audio/')) return respond(res, 415, { error: 'Direct links must point to an audio stream.' })
      } else return respond(res, 400, { error: 'Choose an audio upload or direct audio URL.' })
      await db.ref(`musicLibrary/${item.id}`).set(item)
      return respond(res, 201, { track: { ...item, audioKey: undefined, streamUrl: undefined } })
    }
    if (action === 'remove' && req.method === 'POST') {
      const input = bodyOf(req)
      const id = String(input.id || '')
      if (!/^[a-f0-9-]{36}$/i.test(id)) return respond(res, 400, { error: 'Invalid music item.' })
      await db.ref(`musicLibrary/${id}`).update({ status: 'removed', removedAt: Date.now() })
      return respond(res, 200, { removed: true })
    }
    if (action === 'update' && req.method === 'POST') {
      const input = bodyOf(req)
      const id = String(input.id || '')
      if (!/^[a-f0-9-]{36}$/i.test(id)) return respond(res, 400, { error: 'Invalid music item.' })
      const title = cleanText(input.title, 120)
      const artist = cleanText(input.artist, 160)
      if (!title || !artist) return respond(res, 400, { error: 'Song title and artist are required.' })
      const artistHandle = normalizeArtistHandle(input.artistHandle)
      let artistUid = ''
      if (artistHandle) {
        const handleSnapshot = await db.ref(`handleIndex/${artistHandle}`).get()
        artistUid = String(handleSnapshot.val() || '')
        if (!artistUid) return respond(res, 400, { error: `No Midnight Social account currently uses @${artistHandle}. Check the handle and try again.` })
        const profileSnapshot = await db.ref(`profiles/${artistUid}`).get()
        const artistProfile = profileSnapshot.val()
        if (!artistProfile || String(artistProfile.username || '').toLowerCase() !== artistHandle) return respond(res, 400, { error: `@${artistHandle} is no longer linked to an active profile. Refresh the handle and try again.` })
      }
      const artworkUrl = input.artworkUrl ? safeAudioUrl(input.artworkUrl) : ''
      const trackRef = db.ref(`musicLibrary/${id}`)
      const snapshot = await trackRef.get()
      if (!snapshot.exists() || snapshot.val()?.status !== 'published') return respond(res, 404, { error: 'Published track not found.' })
      await trackRef.update({ title, artist, artworkUrl, artistUid, artistHandle, updatedAt: Date.now() })
      return respond(res, 200, { updated: true })
    }
    return respond(res, 404, { error: 'Distributor API route not found.' })
  } catch (error) {
    const status = Number(error?.statusCode) || 503
    if (status >= 500) console.error('Distributor API error:', error?.message || error)
    return respond(res, status, { error: status < 500 ? error.message : 'Distributor service is temporarily unavailable.' })
  }
}
