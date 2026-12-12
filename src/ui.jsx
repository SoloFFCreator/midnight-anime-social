import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { onValue, ref, runTransaction } from 'firebase/database'
import { auth, db } from './firebase'

export { createVideoThumbnail, createVideoThumbnailFromUrl, uploadPrivateMedia, uploadShareThumbnail } from './media.js'

export function BrandMark() {
  return <Link to="/" className="brand" aria-label="Midnight Anime Social home"><span className="brand-icon"><img src="/midnight-anime-logo.svg" alt="" /></span><span>Midnight<span className="brand-accent">Anime</span><small> SOCIAL</small></span></Link>
}

export async function getPrivateMediaUrl(key, user = auth.currentUser, chatContext = {}) {
  if (!key || !user) return ''
  const token = await user.getIdToken()
  const params = new URLSearchParams({ key })
  if (chatContext.chatId && chatContext.messageId) {
    params.set('chatId', chatContext.chatId)
    params.set('messageId', chatContext.messageId)
  }
  const response = key.startsWith('aws/')
    ? await fetch(`/api/aws-media?${params}`, { headers: { Authorization: `Bearer ${token}` } })
    : import.meta.env.VITE_R2_WORKER_URL
      ? await fetch(`${import.meta.env.VITE_R2_WORKER_URL}/media-url?${params}`, { headers: { Authorization: `Bearer ${token}` } })
      : null
  if (!response) return ''
  if (!response.ok) return ''
  const body = await response.json()
  return body?.url || ''
}

export function createSharePreviewUrl({ target, title, description, image = '' }) {
  const shareOrigin = window.location.hostname === 'social.midnightanime.bond' ? 'https://midnightsocial.bond' : window.location.origin
  const preview = new URL('/api/share-preview', shareOrigin)
  if (/^[A-Za-z0-9_-]{11}$/.test(target || '')) preview.searchParams.set('id', target)
  else {
    preview.searchParams.set('target', target)
    preview.searchParams.set('title', title)
    preview.searchParams.set('description', description)
    if (image) preview.searchParams.set('image', image)
  }
  return preview.toString()
}
export async function createShortShareId({ target, title, description, image = '', authorId }) {
  const bytes = new Uint8Array(8)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    crypto.getRandomValues(bytes)
    const id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
    const result = await runTransaction(ref(db, `shareLinks/${id}`), (current) => current === null
      ? { id, target, title, description, ...(image ? { image } : {}), authorId, createdAt: Date.now() }
      : undefined, { applyLocally: false })
    if (result.committed) return id
  }
  throw new Error('Could not reserve a unique share link. Please try again.')
}
export async function createShareLinkUrl(details) {
  try {
    const id = await createShortShareId(details)
    return createSharePreviewUrl({ target: id })
  } catch (error) {
    if (error?.code === 'PERMISSION_DENIED' || /permission denied/i.test(error?.message || '')) {
      console.warn('Compact share links need the updated shareLinks database rules; using a compatible preview URL for this share.')
      return createSharePreviewUrl(details)
    }
    throw error
  }
}

export function Avatar({ src, mediaKey, name = '?', size = 'md', ring = false }) {
  const [privateSrc, setPrivateSrc] = useState('')
  useEffect(() => {
    let active = true
    setPrivateSrc('')
    if (mediaKey) getPrivateMediaUrl(mediaKey).then((url) => { if (active) setPrivateSrc(url) }).catch(() => {})
    return () => { active = false }
  }, [mediaKey])
  const image = privateSrc || src
  return <div className={`avatar avatar-${size} ${ring ? 'avatar-ring' : ''}`}>{image ? <img src={image} alt={name} loading="lazy"/> : <span>{name?.slice(0, 1)?.toUpperCase() || '✦'}</span>}</div>
}

export function VerifiedBadge({ uid, profile, size = 16 }) {
  const [followers, setFollowers] = useState(0)
  const gold = profile?.officialBadge === 'gold'
  const artist = profile?.artistBadge === true
  useEffect(() => {
    setFollowers(0)
    if (!uid || gold || artist) return
    return onValue(ref(db, `followers/${uid}`), (snapshot) => setFollowers(Object.keys(snapshot.val() || {}).length), () => setFollowers(0))
  }, [uid, gold, artist])
  const community = !gold && !artist && followers >= 1000
  if (!gold && !artist && !community) return null
  return <span className="verified-badges">
    {gold && <img className="verified-badge" width={size} height={size} src="/badges/verified-gold.png" alt="Official Midnight Anime account" title="Official Midnight Anime account" />}
    {artist && <img className="verified-badge verified-artist-badge" width={size} height={size} src="/badges/verified-artist.png" alt="Official Artist Channel badge — five linked tracks" title="Official Artist Channel · five linked tracks" />}
    {community && <img className="verified-badge" width={size} height={size} src="/badges/verified-blue.png" alt="Verified fan account — 1,000+ followers" title="Verified community account" />}
  </span>
}

export function PageHeading({ eyebrow, title, sub }) {
  return <div className="page-heading"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>
}

export function EmptyState({ icon, title, text }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p></div>
}
