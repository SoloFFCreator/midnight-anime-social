import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { onValue, push, ref, remove, set, update } from 'firebase/database'
import { auth, db } from './firebase'
import { Avatar, EmptyState, PageHeading, VerifiedBadge, createVideoThumbnail, createVideoThumbnailFromUrl, getPrivateMediaUrl, uploadPrivateMedia, uploadShareThumbnail } from './ui.jsx'
import ReelCommentsSheet from './ReelCommentsSheet.jsx'
import InstagramVideo from './InstagramVideo.jsx'
import { ArrowLeft, Bookmark, Clapperboard, Heart, MessageCircle, Music2, Plus, Send, Volume2, VolumeX, X } from 'lucide-react'

const licensedAudioUrlCache = new Map()

async function distributionCatalogRequest(params = {}) {
  const token = await auth.currentUser?.getIdToken()
  const query = new URLSearchParams(params)
  const response = await fetch(`/api/distribution/catalog?${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || `Music catalogue request failed (${response.status}).`)
  return body
}

async function getLicensedAudioUrl(releaseId, trackId, force = false) {
  const cacheKey = `${releaseId}:${trackId}`
  const cached = licensedAudioUrlCache.get(cacheKey)
  if (!force && cached?.url && cached.expiresAt > Date.now() + 5000) return cached.url
  if (!force && cached?.promise) return cached.promise
  const promise = distributionCatalogRequest({ releaseId, trackId }).then((result) => {
    const track = result.releases?.[0]?.tracks?.find((item) => item.id === trackId)
    if (!track?.url) throw new Error('Cleared music track is unavailable in this territory.')
    const ttl = Math.max(1, Number(track.expiresIn) || 300)
    licensedAudioUrlCache.set(cacheKey, { url: track.url, expiresAt: Date.now() + Math.max(0, ttl - 30) * 1000 })
    return track.url
  }).catch((error) => {
    licensedAudioUrlCache.delete(cacheKey)
    throw error
  })
  licensedAudioUrlCache.set(cacheKey, { promise })
  return promise
}

export function ReelsPage({ user, profile, profiles, reels }) {
  const { reelId } = useParams()
  const requestedId = reelId || new URLSearchParams(window.location.search).get('reel')
  const [showUpload, setShowUpload] = useState(false)
  useEffect(() => {
    for (const item of reels) {
      if (!item?.id || item.visibility !== 'public') continue
      const safeRecord = { id: item.id, authorId: item.authorId || '', username: String(item.username || 'animefan').slice(0, 30), authorName: String(item.authorName || item.username || 'Midnight fan').slice(0, 80), caption: String(item.caption || '').slice(0, 1200), createdAt: Number(item.createdAt) || 0, contentType: 'reel' }
      set(ref(db, `publicContent/reels/${item.id}`), safeRecord).catch(() => {})
    }
  }, [reels])
  useEffect(() => {
    if (!requestedId) return
    const timer = window.setTimeout(() => document.getElementById(`reel-${requestedId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100)
    return () => window.clearTimeout(timer)
  }, [requestedId, reels.length])
  return <section className="reels-page">
    <Link className="reels-back-button" to="/" aria-label="Back to Home"><ArrowLeft size={16}/><span>Back</span></Link>
    <div className="reels-heading"><div><PageHeading eyebrow="SHORT-FORM FAN MOMENTS" title="Reels" sub="A quick scroll through your fandom."/><Link className="text-link anime-reels-entry" to="/anime"><Clapperboard size={14}/> Watch anime episodes as Reels ↗</Link></div><button className="primary-button reel-create-button" onClick={() => setShowUpload(true)}><Plus size={16}/> Create Reel</button></div>
    {reels.length ? <div className="reels-feed">{reels.map((item) => <ReelCard key={item.id} reel={item} user={user} profile={profile} profiles={profiles}/>)}</div> : <div className="reels-empty"><EmptyState icon={<Clapperboard/>} title="The Reel is yours to make" text="Share a short video from your anime world. It uses the faster private AWS S3 or Cloudflare R2 storage available."/><button className="primary-button" onClick={() => setShowUpload(true)}><Plus size={16}/> Upload your first Reel</button></div>}
    {showUpload && <ReelUploadModal user={user} profile={profile} onClose={() => setShowUpload(false)}/>}
  </section>
}

function ReelCard({ reel, user, profile, profiles }) {
  const [src, setSrc] = useState(reel.mediaUrl || '')
  const [musicUrl, setMusicUrl] = useState('')
  const [musicLoading, setMusicLoading] = useState(Boolean(reel.musicTrack?.releaseId && reel.musicTrack?.trackId))
  const [musicUnavailable, setMusicUnavailable] = useState(false)
  const [liked, setLiked] = useState(false)
  const [likeCount, setLikeCount] = useState(0)
  const [saved, setSaved] = useState(false)
  const [comments, setComments] = useState([])
  const [comment, setComment] = useState('')
  const [showComments, setShowComments] = useState(false)
  const [muted, setMuted] = useState(true)
  const [playing, setPlaying] = useState(true)
  const [following, setFollowing] = useState(false)
  const lastTapAt = useRef(0)
  const singleTapTimer = useRef(null)
  const burstTimer = useRef(null)
  const [likeBurst, setLikeBurst] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const controlsTimer = useRef(null)
  const musicRefreshAttempts = useRef(0)
  const author = profiles.find((item) => item.uid === reel.authorId) || {}

  useEffect(() => {
    let alive = true
    if (reel.mediaKey) getPrivateMediaUrl(reel.mediaKey, user).then((url) => { if (alive && url) setSrc(url) }).catch(() => {})
    return () => { alive = false }
  }, [reel.mediaKey, reel.mediaUrl, user])
  useEffect(() => {
    const track = reel.musicTrack
    musicRefreshAttempts.current = 0
    if (!track?.releaseId || !track?.trackId) { setMusicUrl(''); setMusicLoading(false); setMusicUnavailable(false); return undefined }
    let alive = true
    setMusicUrl(''); setMusicLoading(true); setMusicUnavailable(false)
    getLicensedAudioUrl(track.releaseId, track.trackId).then((url) => { if (alive) setMusicUrl(url) }).catch(() => { if (alive) setMusicUnavailable(true) }).finally(() => { if (alive) setMusicLoading(false) })
    return () => { alive = false }
  }, [reel.musicTrack?.releaseId, reel.musicTrack?.trackId])
  useEffect(() => onValue(ref(db, `reels/${reel.id}/likes`), (s) => {
    const likes = s.val() || {}
    setLiked(Boolean(likes[user.uid]))
    setLikeCount(Object.keys(likes).length)
  }, () => {}), [reel.id, user.uid])
  useEffect(() => onValue(ref(db, `reels/${reel.id}/comments`), (s) => setComments(Object.values(s.val() || {}).sort((a, b) => a.createdAt - b.createdAt)), () => {}), [reel.id])
  useEffect(() => onValue(ref(db, `saved/${user.uid}/reel_${reel.id}`), (s) => setSaved(Boolean(s.val())), () => {}), [reel.id, user.uid])
  useEffect(() => { if (!reel.authorId || reel.authorId === user.uid) return; return onValue(ref(db, `follows/${user.uid}/${reel.authorId}`), (s) => setFollowing(Boolean(s.val())), () => {}) }, [reel.authorId, user.uid])
  useEffect(() => {
    const el = document.getElementById(`video-${reel.id}`)
    if (!el || !('IntersectionObserver' in window)) return
    const audio = document.getElementById(`audio-${reel.id}`)
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { el.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); if (!muted && musicUrl && audio) audio.play().catch(() => {}) }
      else { el.pause(); audio?.pause(); setPlaying(false) }
    }, { threshold: 0.55 })
    observer.observe(el)
    return () => observer.disconnect()
  }, [reel.id, src, muted, musicUrl])
  useEffect(() => {
    if (!playing) {
      window.clearTimeout(controlsTimer.current)
      setControlsVisible(true)
      return undefined
    }
    revealControls()
    return () => window.clearTimeout(controlsTimer.current)
  }, [playing])
  useEffect(() => () => { window.clearTimeout(singleTapTimer.current); window.clearTimeout(burstTimer.current); window.clearTimeout(controlsTimer.current) }, [])

  function revealControls() {
    setControlsVisible(true)
    window.clearTimeout(controlsTimer.current)
    if (playing) controlsTimer.current = window.setTimeout(() => setControlsVisible(false), 2200)
  }

  async function toggleLike() {
    const path = `reels/${reel.id}/likes/${user.uid}`
    try { if (liked) await remove(ref(db, path)); else await set(ref(db, path), true) } catch { /* RTDB rules report unavailable interactions without breaking playback */ }
  }
  function likeFromGesture() {
    if (!liked) set(ref(db, `reels/${reel.id}/likes/${user.uid}`), true).catch(() => {})
    setLikeBurst(true)
    window.clearTimeout(burstTimer.current)
    burstTimer.current = window.setTimeout(() => setLikeBurst(false), 850)
  }
  function handleVideoTap(event) {
    if (event.target.closest('button, a, input, textarea, .reel-actions')) return
    revealControls()
    const now = Date.now()
    if (now - lastTapAt.current < 280) {
      lastTapAt.current = 0
      window.clearTimeout(singleTapTimer.current)
      likeFromGesture()
      return
    }
    lastTapAt.current = now
    singleTapTimer.current = window.setTimeout(() => {
      const el = document.getElementById(`video-${reel.id}`)
      const audio = document.getElementById(`audio-${reel.id}`)
      if (!el) return
      if (el.paused) { el.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); if (!muted && musicUrl && audio) audio.play().catch(() => {}) }
      else { el.pause(); audio?.pause(); setPlaying(false) }
    }, 280)
  }
  async function toggleFollow(event) {
    event.stopPropagation()
    if (!reel.authorId || reel.authorId === user.uid) return
    const path = `follows/${user.uid}/${reel.authorId}`
    try {
      const changes = {}
      changes[path] = following ? null : true
      changes[`followers/${reel.authorId}/${user.uid}`] = following ? null : true
      await update(ref(db), changes)
    } catch { /* the follow button stays usable when rules are applied */ }
  }
  async function toggleSave() {
    const path = `saved/${user.uid}/reel_${reel.id}`
    try { if (saved) await remove(ref(db, path)); else await set(ref(db, path), { id: reel.id, type: 'reel', savedAt: Date.now() }) } catch { /* no-op if the user needs updated database rules */ }
  }
  async function postComment(event) {
    event.preventDefault()
    const text = comment.trim()
    if (!text) return
    try {
      const entry = push(ref(db, `reels/${reel.id}/comments`))
      await set(entry, { id: entry.key, uid: user.uid, username: profile?.username || user.displayName || 'fan', text, createdAt: Date.now() })
      setComment('')
    } catch { /* keep input in place if writes are disabled */ }
  }
  async function share() {
    const url = `https://midnightsocial.bond/reels/${encodeURIComponent(reel.id)}`
    const title = `${reel.username || author.username || 'Fan'} on Midnight Anime`
    const text = (reel.caption || 'Watch this Reel on Midnight Anime Social.').replace(/\s+/g, ' ').trim().slice(0, 220)
    try {
      // Start native sharing directly in the tap handler; no Firebase or media work first.
      if (navigator.share) await navigator.share({ title, text, url })
      else if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(url); window.alert('Reel link copied.') }
      else window.prompt('Copy this Reel link:', url)
    } catch (error) { if (error?.name !== 'AbortError') window.alert('Could not share this Reel right now.') }
  }

  const video = document.getElementById(`video-${reel.id}`)
  return <article className="reel-card" id={`reel-${reel.id}`}>
    <div className="reel-video-wrap" onPointerDown={revealControls} onPointerMove={() => playing && revealControls()} onClick={handleVideoTap}>
      {src ? <video id={`video-${reel.id}`} src={src} autoPlay muted={musicUrl ? true : muted} loop playsInline preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}/> : <div className="reel-media-loading"><Clapperboard/><span>{reel.mediaKey ? 'Loading private video…' : 'Reel video unavailable'}</span></div>}
      {musicUrl && <audio id={`audio-${reel.id}`} src={musicUrl} muted={muted} loop preload="none" onCanPlay={() => { const videoElement = document.getElementById(`video-${reel.id}`); if (!muted && videoElement && !videoElement.paused) document.getElementById(`audio-${reel.id}`)?.play().catch(() => {}) }} onPlaying={() => { musicRefreshAttempts.current = 0 }} onError={async () => { const track = reel.musicTrack; if (!track?.releaseId || !track?.trackId || musicRefreshAttempts.current > 0) { setMusicUrl(''); setMusicUnavailable(true); return } musicRefreshAttempts.current += 1; setMusicLoading(true); try { setMusicUrl(await getLicensedAudioUrl(track.releaseId, track.trackId, true)); setMusicUnavailable(false) } catch { setMusicUrl(''); setMusicUnavailable(true) } finally { setMusicLoading(false) } }}/>}
      <div className="reel-scrim"/>
      {!playing && src && <span className="reel-play-cue">▶</span>}
      {likeBurst && <span className="reel-doubletap-heart" aria-hidden="true"><Heart fill="currentColor"/></span>}
      <button className={`reel-sound ${muted ? 'is-muted' : 'is-live'} ${controlsVisible ? '' : 'is-idle'}`} disabled={musicLoading} onClick={(e) => { e.stopPropagation(); revealControls(); const next = !muted; setMuted(next); if (video) { video.muted = musicUrl ? true : next; video.volume = 1; if (!next && video.paused) video.play().then(() => setPlaying(true)).catch(() => setPlaying(false)) } const audio = document.getElementById(`audio-${reel.id}`); if (audio) { audio.muted = next; if (next) audio.pause(); else audio.play().catch(() => {}) } }} aria-label={musicLoading ? 'Loading music track' : muted ? 'Turn Reel sound on' : 'Turn Reel sound off'}>{muted ? <VolumeX size={17}/> : <Volume2 size={17}/>}<span>{musicLoading ? 'Loading music…' : musicUnavailable ? 'Track unavailable' : muted ? 'Tap for sound' : 'Sound on'}</span></button>
      <div className="reel-author"><Avatar src={author.avatar || reel.avatar} mediaKey={author.avatarKey || reel.avatarKey} name={author.displayName || reel.authorName} size="sm"/><div><b>{reel.username || author.username || 'animefan'} <VerifiedBadge uid={reel.authorId} profile={author}/></b><span>{reel.authorName || author.displayName || 'Midnight fan'}</span></div>{reel.authorId !== user.uid && <button className={`reel-follow ${following ? 'following' : ''}`} onClick={toggleFollow}>{following ? 'Following' : 'Follow'}</button>}</div>
      <p className="reel-caption">{reel.caption || 'A moment from my anime world.'}</p>
      <span className="reel-audio-label">{reel.musicTrack ? <><Music2 size={10}/> {reel.musicTrack.title || reel.musicTrack.resourceReference || 'Licensed track'}{reel.musicTrack.artist ? ` · ${reel.musicTrack.artist}` : ''}</> : '♫ Original audio · Midnight Anime'}</span>
      <div className="reel-actions" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        <button className={liked ? 'is-liked' : ''} onClick={toggleLike} aria-label={liked ? 'Unlike Reel' : 'Like Reel'}><Heart fill={liked ? 'currentColor' : 'none'}/><span>{likeCount.toLocaleString()}</span></button>
        <button onClick={() => setShowComments((v) => !v)} aria-label="Show comments"><MessageCircle/><span>{comments.length.toLocaleString()}</span></button>
        <button onClick={share} aria-label="Share Reel"><Send/><span>Share</span></button>
        <button className={saved ? 'is-saved' : ''} onClick={toggleSave} aria-label={saved ? 'Unsave Reel' : 'Save Reel'}><Bookmark fill={saved ? 'currentColor' : 'none'}/><span>{saved ? 'Saved' : 'Save'}</span></button>
      </div>
    </div>
    <ReelCommentsSheet open={showComments} comments={comments} caption={reel.caption} profile={profile} username={profile?.username || 'you'} value={comment} onChange={setComment} onSubmit={postComment} onClose={() => setShowComments(false)} />
  </article>
}


function ReelUploadModal({ user, profile, onClose }) {
  const [file, setFile] = useState(null)
  const [caption, setCaption] = useState('')
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [musicTracks, setMusicTracks] = useState([])
  const [musicQuery, setMusicQuery] = useState('')
  const [selectedMusicKey, setSelectedMusicKey] = useState('')
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogNotice, setCatalogNotice] = useState('')
  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  useEffect(() => {
    let alive = true
    distributionCatalogRequest().then((result) => {
      const tracks = (result.releases || []).flatMap((release) => (release.tracks || []).filter((track) => track.id).map((track) => ({
        key: `${release.id}:${track.id}`,
        releaseId: release.id,
        trackId: track.id,
        resourceReference: track.resourceReference || '',
        title: String(release.title || 'Untitled release').slice(0, 120),
        artists: (release.artists || []).map((artist) => String(artist).slice(0, 80)).slice(0, 10),
      })))
      if (alive) {
        setMusicTracks(tracks)
        if (result.geoLimitedReleasesRequireConfiguredTrustedProvider) setCatalogNotice('Region-limited tracks stay unavailable until trusted territory lookup is enabled.')
      }
    }).catch(() => { if (alive) setCatalogNotice('Cleared music is unavailable right now. You can still use the video’s original audio.') }).finally(() => { if (alive) setCatalogLoading(false) })
    return () => { alive = false }
  }, [])

  const normalizedMusicQuery = musicQuery.trim().toLowerCase()
  const visibleMusicTracks = musicTracks.filter((track) => !normalizedMusicQuery || `${track.title} ${track.artists.join(' ')} ${track.resourceReference}`.toLowerCase().includes(normalizedMusicQuery))
  const selectedMusicTrack = musicTracks.find((track) => track.key === selectedMusicKey)

  async function upload(event) {
    event.preventDefault()
    if (!file || !file.type.startsWith('video/')) return setError('Choose a video for your Reel.')
    setBusy(true); setError('')
    try {
      const [key, poster] = await Promise.all([
        uploadPrivateMedia(file, user, setProgress),
        createVideoThumbnail(file).catch(() => null),
      ])
      let thumbnailKey = ''
      if (poster) { try { setProgress('Uploading the private share preview…'); thumbnailKey = await uploadShareThumbnail(poster, user, setProgress) } catch (error) { console.warn('Could not upload optional Reel preview image.', error) } }
      setProgress('Publishing your Reel…')
      const node = push(ref(db, 'reels'))
      const createdAt = Date.now()
      const captionText = caption.trim().slice(0, 1200)
      const musicTrack = selectedMusicTrack ? { releaseId: selectedMusicTrack.releaseId, trackId: selectedMusicTrack.trackId, resourceReference: selectedMusicTrack.resourceReference, title: selectedMusicTrack.title, artist: selectedMusicTrack.artists.join(', ').slice(0, 800) } : null
      await set(node, { id: node.key, authorId: user.uid, authorName: profile.displayName || user.displayName || 'Midnight fan', username: profile.username || 'animefan', avatar: profile.avatar || '', avatarKey: profile.avatarKey || '', mediaKey: key, mediaUrl: '', mediaType: 'video', ...(thumbnailKey ? { thumbnailKey } : {}), ...(musicTrack ? { musicTrack } : {}), caption: captionText, createdAt, visibility: 'public' })
      try { await set(ref(db, `publicContent/reels/${node.key}`), { id: node.key, authorId: user.uid, username: profile.username || 'animefan', authorName: String(profile.displayName || user.displayName || 'Midnight fan').slice(0, 80), caption: captionText, createdAt, contentType: 'reel' }) }
      catch (publicError) { console.warn('Public Reel metadata sync was deferred until publicContent rules are applied:', publicError.code || publicError.message) }
      onClose()
    } catch (e) { const detail=`${e?.code||''} ${e?.message||''}`;setError(/PERMISSION_DENIED|permission.denied/i.test(detail)?'Firebase denied this Reel write. Apply the reviewed database.rules.json to the mid-night-anime Realtime Database, then retry.':e?.message||'Could not publish this Reel.') }
    finally { setBusy(false); setProgress('') }
  }

  return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}><form className="reel-upload-modal" onSubmit={upload}>
    <header className="reel-upload-head"><div><p className="eyebrow">SHARE A SHORT MOMENT</p><h2>Create a Reel</h2></div><button type="button" className="icon-button" onClick={onClose} disabled={busy}><X/></button></header>
    <label className={`reel-upload-zone ${preview ? 'has-preview' : ''}`}>{preview ? <><InstagramVideo src={preview} autoPlay loop className="reel-upload-instagram-video" title="Reel preview"/><span className="reel-preview-change">Tap to change video</span></> : <><Clapperboard size={28}/><b>Choose a video</b><span>MP4, WebM or QuickTime · private AWS S3/R2</span></>}<input type="file" accept="video/mp4,video/webm,video/quicktime,video/x-m4v" onChange={(e) => { setFile(e.target.files?.[0] || null); setError('') }} hidden/></label>
    {file && <p className="reel-file-size" title={file.name}>{file.name} · {file.size >= 1024 ** 3 ? `${(file.size / 1024 ** 3).toFixed(1)} GB` : `${(file.size / 1024 ** 2).toFixed(1)} MB`}</p>}
    <section className="reel-music-picker" aria-label="Choose Reel music"><label htmlFor="reel-music-search"><Music2 size={15}/> Add cleared music</label><input id="reel-music-search" type="search" value={musicQuery} onChange={(e) => setMusicQuery(e.target.value)} placeholder="Search available tracks…"/><select value={selectedMusicKey} onChange={(e) => setSelectedMusicKey(e.target.value)} aria-label="Choose a cleared music track"><option value="">Use original video audio</option>{visibleMusicTracks.map((track) => <option key={track.key} value={track.key}>{track.title} · {track.artists.join(', ') || track.resourceReference || 'Track'}</option>)}</select><small>{catalogLoading ? 'Loading cleared catalog…' : musicTracks.length ? `${visibleMusicTracks.length} cleared track${visibleMusicTracks.length === 1 ? '' : 's'} available` : 'No cleared tracks available in your territory.'}</small>{catalogNotice && <small className="reel-music-notice">{catalogNotice}</small>}</section>
    <div className="reel-caption-field"><label htmlFor="reel-caption">Caption your Reel</label><textarea id="reel-caption" className="caption-input" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Write a caption…" maxLength={1200}/></div>
    {error && <p className="auth-error" role="alert">{error}</p>}{progress && <p className="upload-progress">{progress}</p>}
    <footer className="reel-upload-foot"><span className="muted tiny">Private AWS S3/R2 storage; uploaded audio is preserved. Tap Sound on in a Reel to hear it.</span><button className="primary-button" disabled={busy || !file}>{busy ? 'Publishing…' : 'Share Reel'}</button></footer>
  </form></div>
}
