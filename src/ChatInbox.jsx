import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { onValue, ref, update } from 'firebase/database'
import { db } from './firebase'
import { Avatar, VerifiedBadge, getPrivateMediaUrl, uploadPrivateMedia } from './ui.jsx'
import InstagramVideo from './InstagramVideo.jsx'
import { attachmentLabel, getChatId, sendChatMessage, tiktokEmbedUrl, youtubeEmbedUrl } from './chat.js'
import { ChevronLeft, Film, Image as ImageIcon, MessageCircle, Mic, MicOff, Send, Video } from 'lucide-react'

const MAX_VIDEO_SECONDS = 30
const MAX_VIDEO_BYTES = 30 * 1024 * 1024
const MAX_IMAGE_BYTES = 12 * 1024 * 1024
const MAX_GIF_BYTES = 15 * 1024 * 1024
const MAX_VOICE_BYTES = 8 * 1024 * 1024

function inspectVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const timeout = window.setTimeout(() => finish(new Error('Could not read the video duration.')), 12000)
    function finish(error, duration) {
      window.clearTimeout(timeout)
      URL.revokeObjectURL(url)
      if (error) reject(error)
      else resolve(duration)
    }
    video.preload = 'metadata'
    video.onloadedmetadata = () => finish(null, Number(video.duration) || 0)
    video.onerror = () => finish(new Error('This video could not be opened.'))
    video.src = url
  })
}

function firstUrl(text = '') {
  const match = String(text).match(/https?:\/\/[^\s<>"']+/i)
  return match ? match[0].replace(/[.,!?;:)\]]+$/, '') : ''
}

function ExternalLinkCard({ url }) {
  const youtube = youtubeEmbedUrl(url)
  const tiktok = tiktokEmbedUrl(url)
  let host = ''
  try { host = new URL(url).hostname.replace(/^www\./, '') } catch { return null }
  const embed = youtube || tiktok
  return <div className="chat-external-link">
    {embed ? <iframe src={embed} title={`${host} video`} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/> : null}
    <a href={url} target="_blank" rel="noopener noreferrer"><span><b>{youtube ? 'YouTube video' : tiktok ? 'TikTok video' : 'Shared link'}</b><small>{host} · Open original</small></span><span aria-hidden="true">↗</span></a>
  </div>
}

function AttachmentView({ attachment, user, chatId, messageId }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let alive = true
    setSrc('')
    if (attachment?.mediaKey) getPrivateMediaUrl(attachment.mediaKey, user, { chatId, messageId }).then((url) => { if (alive && url) setSrc(url) }).catch(() => {})
    return () => { alive = false }
  }, [attachment?.mediaKey, chatId, messageId, user])
  if (attachment?.type === 'reel') return <Link className="chat-shared-reel" to={`/reels/${encodeURIComponent(attachment.reelId || '')}`}>
    <span className="chat-shared-reel-art"><Film size={22}/><span>REEL</span></span>
    <span><b>{attachment.title || 'A Reel was shared with you'}</b><small>{attachment.username ? `@${attachment.username} · ` : ''}Tap to watch in Midnight Social</small></span><span aria-hidden="true">↗</span>
  </Link>
  if (attachment?.type === 'link' && attachment.url) return <ExternalLinkCard url={attachment.url}/>
  if (!attachment?.mediaKey) return <div className="chat-attachment-pending">{attachmentLabel(attachment)} is not available.</div>
  if (!src) return <div className="chat-attachment-pending">Loading {attachmentLabel(attachment).toLowerCase()}…</div>
  if (attachment.type === 'voice') return <audio className="chat-voice-player" src={src} controls controlsList="nodownload" preload="metadata"/>
  if (attachment.type === 'video') return <InstagramVideo className="chat-video-attachment" src={src} title="Video message"/>
  return <img className={`chat-image-attachment ${attachment.type === 'gif' ? 'is-gif' : ''}`} src={src} alt={attachment.type === 'gif' ? 'GIF message' : 'Image message'} loading="lazy"/>
}

function ChatMessage({ message, user, chatId }) {
  const attachment = message.attachment
  const link = !attachment && firstUrl(message.text)
  return <div className={`message-bubble ${message.senderId === user.uid ? 'mine' : ''}`}>
    {message.text && !(attachment && message.text === attachmentLabel(attachment)) && <p>{message.text}</p>}
    {attachment && <AttachmentView attachment={attachment} user={user} chatId={chatId} messageId={message.id}/>}
    {link && <ExternalLinkCard url={link}/>}
    <small>{new Date(message.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
  </div>
}

export default function ChatInbox({ user, profile, profiles = [] }) {
  const [selected, setSelected] = useState(null)
  const [chats, setChats] = useState([])
  const [msgs, setMsgs] = useState([])
  const [text, setText] = useState('')
  const [unreadCounts, setUnreadCounts] = useState({})
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const imageInput = useRef(null)
  const gifInput = useRef(null)
  const videoInput = useRef(null)
  const messagesEnd = useRef(null)
  const recorder = useRef(null)
  const stream = useRef(null)
  const chunks = useRef([])
  const recordingTimer = useRef(null)
  const recordingSecondsRef = useRef(0)
  const initializedReadMarkers = useRef(new Set())

  useEffect(() => onValue(ref(db, `userChats/${user.uid}`), (snapshot) => {
    setChats(Object.values(snapshot.val() || {}).filter((chat) => chat?.peer?.uid && chat.peer.uid !== user.uid).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
  }), [user.uid])
  const people = useMemo(() => {
    const byUid = new Map()
    const normalize = (person) => person && typeof person.uid === 'string' && person.uid !== user.uid
      ? { ...person, displayName: person.displayName?.trim() || 'Midnight fan', username: person.username?.trim() || 'fan' }
      : null
    chats.forEach((chat) => { const person = normalize(chat.peer); if (person) byUid.set(person.uid, person) })
    profiles.forEach((person) => { const next = normalize(person); if (next) byUid.set(next.uid, { ...byUid.get(next.uid), ...next }) })
    return [...byUid.values()]
  }, [chats, profiles, user.uid])
  const chatWatchKey = chats.map((chat) => `${chat.id || getChatId(user.uid, chat.peer?.uid || '')}:${chat.lastReadAt ?? ''}`).join('|')

  useEffect(() => {
    const stops = chats.map((chat) => {
      const id = chat.id || getChatId(user.uid, chat.peer.uid)
      const ownRef = ref(db, `userChats/${user.uid}/${id}`)
      const readAt = Number.isFinite(chat.lastReadAt) ? chat.lastReadAt : Math.max(0, (Number(chat.updatedAt) || Date.now()) - 1)
      if (!Number.isFinite(chat.lastReadAt) && !initializedReadMarkers.current.has(id)) {
        initializedReadMarkers.current.add(id)
        update(ownRef, { lastReadAt: readAt }).catch(() => {})
      }
      return onValue(ref(db, `chats/${id}/messages`), (snapshot) => {
        const messages = Object.values(snapshot.val() || {})
        const count = messages.filter((message) => message?.senderId !== user.uid && Number(message?.createdAt) > readAt).length
        setUnreadCounts((previous) => previous[id] === count ? previous : { ...previous, [id]: count })
      })
    })
    return () => stops.forEach((stop) => stop())
  }, [chatWatchKey, chats, user.uid])

  const activeChat = selected ? chats.find((chat) => chat.peer?.uid === selected.uid) : null
  const activeChatId = activeChat?.id || (selected ? getChatId(user.uid, selected.uid) : '')
  useEffect(() => {
    if (!selected) { setMsgs([]); return undefined }
    const stop = onValue(ref(db, `chats/${activeChatId}/messages`), (snapshot) => {
      setMsgs(Object.values(snapshot.val() || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)))
      if (activeChat) update(ref(db, `userChats/${user.uid}/${activeChatId}`), { lastReadAt: Date.now() }).catch(() => {})
      setUnreadCounts((previous) => previous[activeChatId] ? { ...previous, [activeChatId]: 0 } : previous)
    })
    return () => stop()
  }, [selected?.uid, activeChatId, Boolean(activeChat), user.uid])
  useEffect(() => () => {
    window.clearInterval(recordingTimer.current)
    stream.current?.getTracks().forEach((track) => track.stop())
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }, [])
  useEffect(() => { messagesEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length])

  function openPerson(person) {
    setSelected(person)
    const chat = chats.find((item) => item.peer?.uid === person.uid)
    if (chat) {
      const id = chat.id || getChatId(user.uid, person.uid)
      setUnreadCounts((previous) => ({ ...previous, [id]: 0 }))
      update(ref(db, `userChats/${user.uid}/${id}`), { lastReadAt: Date.now() }).catch(() => {})
    }
  }
  async function submitMessage(event) {
    event.preventDefault()
    if (!selected || !text.trim() || busy) return
    setBusy(true); setError('')
    try { await sendChatMessage({ user, profile, peer: selected, text }); setText('') }
    catch (reason) { setError(reason?.message || 'Message could not be sent.') }
    finally { setBusy(false) }
  }
  async function sendMedia(file, type, duration = 0) {
    if (!file || !selected || busy) return
    const limits = { image: MAX_IMAGE_BYTES, gif: MAX_GIF_BYTES, video: MAX_VIDEO_BYTES, voice: MAX_VOICE_BYTES }
    if (file.size > limits[type]) { setError(`This ${type === 'video' ? 'video' : type} is too large for a chat attachment.`); return }
    if (type === 'video') {
      try {
        duration = await inspectVideo(file)
        if (duration > MAX_VIDEO_SECONDS) { setError('Chat videos must be 30 seconds or shorter.'); return }
      } catch (reason) { setError(reason.message || 'Could not read this video.'); return }
    }
    setBusy(true); setError(''); setProgress('Preparing attachment…')
    try {
      const mediaKey = await uploadPrivateMedia(file, user, setProgress)
      await sendChatMessage({ user, profile, peer: selected, text, attachment: { type, mediaKey, filename: file.name.slice(0, 120), mimeType: file.type.slice(0, 80), ...(duration ? { duration: Math.round(duration) } : {}) } })
      setText('')
    } catch (reason) { setError(reason?.message || 'Attachment could not be sent.') }
    finally { setBusy(false); setProgress('') }
  }
  function handlePicker(type) {
    const input = type === 'image' ? imageInput.current : type === 'gif' ? gifInput.current : videoInput.current
    if (input && !busy) input.click()
  }
  async function startVoice() {
    setError('')
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Voice recording is not supported by this browser.')
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = audioStream
      const candidates = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
      const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) || ''
      const activeRecorder = new MediaRecorder(audioStream, mimeType ? { mimeType } : undefined)
      recorder.current = activeRecorder; chunks.current = []; recordingSecondsRef.current = 0; setRecordingSeconds(0)
      activeRecorder.ondataavailable = (event) => { if (event.data?.size) chunks.current.push(event.data) }
      activeRecorder.onerror = () => { window.clearInterval(recordingTimer.current); setError('Voice recording was interrupted.'); setRecording(false); audioStream.getTracks().forEach((track) => track.stop()) }
      activeRecorder.onstop = async () => {
        const actualMime = activeRecorder.mimeType || mimeType || 'audio/webm'
        const extension = actualMime.includes('ogg') ? 'ogg' : actualMime.includes('mp4') ? 'm4a' : 'webm'
        const file = new File(chunks.current, `voice-message-${Date.now()}.${extension}`, { type: actualMime })
        const seconds = recordingSecondsRef.current
        window.clearInterval(recordingTimer.current)
        audioStream.getTracks().forEach((track) => track.stop()); stream.current = null; setRecording(false)
        if (file.size) await sendMedia(file, 'voice', seconds)
      }
      activeRecorder.start(300)
      setRecording(true)
      const start = Date.now()
      const updateClock = () => {
        const seconds = Math.min(60, Math.floor((Date.now() - start) / 1000))
        recordingSecondsRef.current = seconds
        setRecordingSeconds(seconds)
        if (seconds >= 60) stopVoice()
      }
      recordingTimer.current = window.setInterval(updateClock, 500)
    } catch (reason) { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; setError(reason?.message || 'Microphone access is unavailable.') }
  }
  function stopVoice() {
    window.clearInterval(recordingTimer.current)
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }
  const current = selected

  return <div className={`inbox-card ${current ? 'chat-open-mobile' : ''}`}>
    <header className="inbox-header"><div><p className="eyebrow">PRIVATE CONVERSATIONS</p><h1>Messages</h1></div><span className="inbox-count">{chats.length ? `${chats.length} ${chats.length === 1 ? 'conversation' : 'conversations'}` : 'YOUR PEOPLE'}</span></header>
    <section className="inbox-people" aria-label="People to message"><div className="inbox-people-heading"><b>People</b><span>Start a conversation</span></div>{people.length ? <div className="inbox-people-strip">{people.map((person) => { const chat = chats.find((item) => item.peer?.uid === person.uid); const unread = chat ? unreadCounts[chat.id || getChatId(user.uid, person.uid)] || 0 : 0; const online = Boolean(person.connections && Object.keys(person.connections).length) || person.online === true; return <button type="button" key={person.uid} className={`inbox-person ${current?.uid === person.uid ? 'selected' : ''}`} onClick={() => openPerson(person)} aria-pressed={current?.uid === person.uid} aria-label={`Message ${person.displayName}${online ? ', online' : ''}${unread ? `, ${unread} unread ${unread === 1 ? 'message' : 'messages'}` : ''}`}><span className="inbox-person-avatar"><Avatar src={person.avatar} mediaKey={person.avatarKey} name={person.displayName} size="lg"/><span className={`inbox-presence-dot ${online ? 'online' : ''}`}/>{unread > 0 && <b className="inbox-unread-badge">{unread > 99 ? '99+' : unread}</b>}</span><span className="inbox-person-name"><span>{person.displayName}</span><VerifiedBadge uid={person.uid} profile={person} size={13}/></span><small>@{person.username}</small></button> })}</div> : <div className="inbox-people-empty"><span className="inbox-empty-mark">✦</span><span>No profiles to show yet. People you meet will appear here.</span></div>}</section>
    <div className={`inbox-body ${current ? 'has-current-chat' : ''}`}><aside className="chat-list"><div className="chat-list-title"><b>Conversations</b><span>{chats.length}</span></div>{chats.length ? chats.map((chat) => { const peer = people.find((person) => person.uid === chat.peer.uid) || chat.peer; const unread = unreadCounts[chat.id] || 0; return <button key={chat.id} className={`chat-preview ${current?.uid === peer.uid ? 'active' : ''}`} onClick={() => openPerson(peer)}><Avatar src={peer.avatar} mediaKey={peer.avatarKey} name={peer.displayName} size="md"/><div><b className="inbox-chat-name"><span>{peer.displayName || 'Midnight fan'}</span><VerifiedBadge uid={peer.uid} profile={peer} size={13}/></b><span>@{peer.username || 'fan'}</span><small>{chat.lastMessage || 'Say hello'}</small></div>{unread > 0 && <span className="chat-preview-unread">{unread > 99 ? '99+' : unread}</span>}</button> }) : <div className="conversation-empty"><MessageCircle size={19}/><b>No conversations yet</b><span>Choose someone above to say hello.</span></div>}</aside>
      <section className="chat-window">{current ? <><header className="chat-top"><button type="button" className="mobile-chat-back" onClick={() => setSelected(null)} aria-label="Back to messages"><ChevronLeft/></button><Avatar src={current.avatar} mediaKey={current.avatarKey} name={current.displayName} size="sm"/><div><b>{current.displayName}<VerifiedBadge uid={current.uid} profile={current} size={14}/></b><span>@{current.username}{(current.connections && Object.keys(current.connections).length) || current.online ? ' · Active now' : ''}</span></div></header>
        <div className="chat-messages">{msgs.length ? msgs.map((message, index) => <ChatMessage key={message.id || index} message={message} user={user} chatId={activeChatId}/>) : <div className="chat-empty"><div className="chat-heart">✦</div><b>Start the conversation</b><span>Say hi to {current.displayName}.</span></div>}<div ref={messagesEnd}/></div>
        <form className="message-compose chat-message-compose" onSubmit={submitMessage}>
          <div className="chat-attachment-actions"><button type="button" className="chat-tool-button" onClick={() => handlePicker('image')} disabled={busy} aria-label="Attach an image"><ImageIcon size={17}/></button><button type="button" className="chat-tool-button" onClick={() => handlePicker('gif')} disabled={busy} aria-label="Attach a GIF"><span>GIF</span></button><button type="button" className="chat-tool-button" onClick={() => handlePicker('video')} disabled={busy} aria-label="Attach a short video"><Video size={17}/></button><button type="button" className={`chat-tool-button ${recording ? 'recording' : ''}`} onClick={recording ? stopVoice : startVoice} disabled={busy} aria-label={recording ? 'Stop voice message' : 'Record a voice message'}>{recording ? <MicOff size={17}/> : <Mic size={17}/>}</button></div>
          <input ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden onChange={(event) => { sendMedia(event.target.files?.[0], 'image'); event.target.value = '' }}/><input ref={gifInput} type="file" accept="image/gif" hidden onChange={(event) => { sendMedia(event.target.files?.[0], 'gif'); event.target.value = '' }}/><input ref={videoInput} type="file" accept="video/mp4,video/webm,video/quicktime,video/x-m4v" hidden onChange={(event) => { sendMedia(event.target.files?.[0], 'video'); event.target.value = '' }}/>
          <div className="chat-compose-main">{recording ? <span className="chat-recording-status"><i/> Recording voice · {recordingSeconds}s / 60s</span> : <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Message or paste a video link…" maxLength={1800} aria-label="Message"/>}{busy && <small className="chat-upload-progress">{progress || 'Sending…'}</small>}{error && <small className="chat-compose-error" role="alert">{error}</small>}</div>
          <button className="send-button" disabled={busy || recording || !text.trim()} aria-label="Send message"><Send size={17}/></button>
        </form><p className="chat-link-help">YouTube and TikTok links load in chat; other links open on their original site.</p>
      </> : <div className="chat-empty welcome-chat"><div className="chat-heart"><MessageCircle/></div><h3>Your inbox, after dark.</h3><p>Private chats with people who love the same worlds you do.</p><span>Choose a person to start a conversation.</span></div>}</section>
    </div>
  </div>
}
