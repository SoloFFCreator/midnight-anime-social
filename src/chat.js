import { get, push, ref, runTransaction, set, update } from 'firebase/database'
import { db } from './firebase'

export function getChatId(a, b) {
  return [a, b].sort().join('_')
}

export async function sendChatMessage({ user, profile = {}, peer, text = '', attachment = null }) {
  if (!user?.uid || !peer?.uid || user.uid === peer.uid) throw new Error('Choose a person to message.')
  const messageText = String(text || '').trim().slice(0, 2000) || (attachment ? attachmentLabel(attachment) : '')
  if (!messageText) throw new Error('Write a message or choose an attachment.')

  const id = getChatId(user.uid, peer.uid)
  const participantRef = ref(db, `chats/${id}/participants`)
  const [first, second] = [user.uid, peer.uid].sort()
  const existing = await get(participantRef)
  if (!existing.exists()) {
    const transaction = await runTransaction(participantRef, (current) => current || { a: first, b: second })
    if (!transaction.committed) throw new Error('Could not initialize this conversation.')
  }
  const rawMembers = (await get(participantRef)).val() || {}
  const members = typeof rawMembers.a === 'string' && typeof rawMembers.b === 'string'
    ? [rawMembers.a, rawMembers.b]
    : Object.entries(rawMembers).filter(([, value]) => value === true).map(([uid]) => uid)
  if (members.length !== 2 || !members.includes(user.uid) || !members.includes(peer.uid)) {
    throw new Error('This conversation is not available to both participants.')
  }

  const createdAt = Date.now()
  const messageRef = push(ref(db, `chats/${id}/messages`))
  const message = { id: messageRef.key, senderId: user.uid, text: messageText, createdAt }
  // The existing message rules require senderId and a bounded text string but allow
  // extra fields. Keep attachment metadata on the message; Firebase rules stay intact.
  if (attachment) message.attachment = attachment
  await set(messageRef, message)

  const other = {
    uid: peer.uid,
    displayName: peer.displayName || 'Midnight fan',
    username: peer.username || 'fan',
    avatar: peer.avatar || '',
    avatarKey: peer.avatarKey || '',
  }
  const mine = {
    uid: user.uid,
    displayName: profile.displayName || user.displayName || 'Midnight fan',
    username: profile.username || 'fan',
    avatar: profile.avatar || user.photoURL || '',
    avatarKey: profile.avatarKey || '',
  }
  await Promise.all([
    update(ref(db, `userChats/${user.uid}/${id}`), { id, peer: other, lastMessage: messageText, lastMessageSenderId: user.uid, updatedAt: createdAt, lastReadAt: createdAt }),
    update(ref(db, `userChats/${peer.uid}/${id}`), { id, peer: mine, lastMessage: messageText, lastMessageSenderId: user.uid, updatedAt: createdAt }),
  ])
  return { id, message }
}

export function attachmentLabel(attachment = {}) {
  if (attachment.type === 'image') return 'Photo'
  if (attachment.type === 'gif') return 'GIF'
  if (attachment.type === 'voice') return 'Voice message'
  if (attachment.type === 'video') return 'Video'
  if (attachment.type === 'reel') return `Reel${attachment.title ? `: ${attachment.title}` : ''}`
  if (attachment.type === 'link') return attachment.url || 'Link'
  return 'Attachment'
}

export function youtubeEmbedUrl(value) {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '')
    let id = ''
    if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || ''
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const parts = url.pathname.split('/').filter(Boolean)
      id = url.searchParams.get('v') || (['shorts', 'embed', 'live'].includes(parts[0]) ? parts[1] : '') || ''
    }
    return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : ''
  } catch { return '' }
}

export function tiktokEmbedUrl(value) {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '')
    if (host !== 'tiktok.com' && host !== 'vm.tiktok.com' && host !== 'vt.tiktok.com') return ''
    const match = url.pathname.match(/\/video\/(\d+)/)
    return match ? `https://www.tiktok.com/embed/v2/${match[1]}` : ''
  } catch { return '' }
}
