import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { onValue, push, ref, remove, set, update } from 'firebase/database'
import { auth, db } from './firebase'
import { Avatar, EmptyState, PageHeading, VerifiedBadge, createVideoThumbnail, createVideoThumbnailFromUrl, getPrivateMediaUrl, uploadPrivateMedia, uploadShareThumbnail } from './ui.jsx'
import ReelCommentsSheet from './ReelCommentsSheet.jsx'
import InstagramVideo from './InstagramVideo.jsx'
import { findCatalogAudioMatch } from './audioMatch.js'
import { sendChatMessage } from './chat.js'
import { ArrowLeft, Bookmark, Check, Clapperboard, Disc3, Heart, MessageCircle, Music2, Pause, Play, Plus, Search, Send, ChevronRight, X } from 'lucide-react'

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

function flattenMusicCatalog(result) {
  return (result.releases || []).flatMap((release) => (release.tracks || []).filter((track) => track.id).map((track) => {
    const artists = (release.artists || []).map((artist) => String(artist).slice(0, 80)).slice(0, 10)
    return {
      key: `${release.id}:${track.id}`, releaseId: release.id, trackId: track.id, url: track.url || '',
      resourceReference: track.resourceReference || '', title: String(release.title || 'Untitled release').slice(0, 120),
      artists, artist: artists.join(', '), artistUid: release.artistUid || '', artistHandle: release.artistHandle || '', artworkUrl: release.artwork?.url || '', label: release.label || '', releaseDate: release.releaseDate || '',
    }
  }))
}

function MusicPickerSheet({ open, tracks, loading, notice, selectedKey, onSelect, onSelectOriginal, originalTitle = 'Use original audio', originalDetail = 'Keep the sound from your video', onClose, mode = 'select' }) {
  const [query, setQuery] = useState('')
  const [previewKey, setPreviewKey] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)
  const audioRef = useRef(null)
  useEffect(() => {
    if (!open) { setQuery(''); setPreviewKey(''); setPreviewUrl(''); setPreviewLoading(false); return }
    setPreviewKey(''); setPreviewUrl('')
  }, [open])
  if (!open) return null
  const visible = tracks.filter((track) => !query.trim() || `${track.title} ${track.artist} ${track.resourceReference}`.toLowerCase().includes(query.trim().toLowerCase()))
  async function preview(track) {
    if (previewKey === track.key && audioRef.current && !audioRef.current.paused) { audioRef.current.pause(); setPreviewKey(''); return }
    setPreviewLoading(true)
    try { const url = await getLicensedAudioUrl(track.releaseId, track.trackId); setPreviewUrl(url); setPreviewKey(track.key); window.setTimeout(() => audioRef.current?.play().catch(() => {}), 0) }
    catch { setPreviewKey(''); setPreviewUrl('') }
    finally { setPreviewLoading(false) }
  }
  return <div className="reel-music-sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="reel-music-sheet" role="dialog" aria-modal="true" aria-label="Choose Reel music">
      <div className="reel-music-sheet-grab" aria-hidden="true"/>
      <header><div><p className="eyebrow">MIDNIGHT SOCIAL · SOUND LIBRARY</p><h2>Choose a sound</h2><span>Rights-cleared music for Reels</span></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close music picker"><X size={18}/></button></header>
      <label className="reel-music-search"><Search size={16}/><input autoFocus type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search songs or artists"/></label>
      {onSelectOriginal && <button className={`reel-music-original ${!selectedKey ? 'selected' : ''}`} type="button" onClick={onSelectOriginal}><span className="reel-music-art"><Music2 size={19}/></span><span><b>{originalTitle}</b><small>{originalDetail}</small></span>{!selectedKey && <Check size={17}/>}</button>}
      {loading ? <div className="reel-music-empty"><Disc3 className="spin"/><span>Loading cleared music…</span></div> : visible.length ? <div className="reel-music-results">{visible.map((track) => <article className={`reel-music-result ${selectedKey === track.key ? 'selected' : ''}`} key={track.key}>
        <button className="reel-music-result-main" type="button" onClick={() => onSelect(track)}><span className="reel-music-art">{track.artworkUrl ? <img src={track.artworkUrl} alt=""/> : <Disc3 size={20}/>}</span><span className="reel-music-result-copy"><b>{track.title}</b><small>{track.artist || track.resourceReference || 'Licensed track'}</small></span>{selectedKey === track.key && <Check size={17}/>}</button>
        {track.artistHandle && <Link to={`/profile/@${encodeURIComponent(track.artistHandle)}`} className="reel-music-artist-link">@{track.artistHandle}</Link>}
        <button className="reel-music-preview" type="button" disabled={previewLoading} onClick={() => preview(track)} aria-label={`${previewKey === track.key ? 'Pause' : 'Preview'} ${track.title}`}>{previewKey === track.key ? <Pause size={15}/> : <Play size={15}/>}</button>
      </article>)}</div> : <div className="reel-music-empty"><Disc3 size={25}/><b>{tracks.length ? 'No matching songs' : 'No cleared songs yet'}</b><span>{tracks.length ? 'Try a different search.' : 'Music appears here after a distributor clears it for use.'}</span>{notice && <small>{notice}</small>}</div>}
      {notice && tracks.length > 0 && <p className="reel-music-sheet-notice">{notice}</p>}
      <footer><span>{mode === 'use' ? 'Tap a song to start a Reel with that sound.' : 'Only licensed tracks available in the catalogue are shown.'}</span></footer>
      {previewUrl && <audio ref={audioRef} src={previewUrl} onEnded={() => setPreviewKey('')} onError={() => { setPreviewUrl(''); setPreviewKey('') }} />}
    </section>
  </div>
}

function ReelSoundDetail({ track, onClose, onUseAudio, videos = [], user }) {
  const [audioUrl, setAudioUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef(null)
  useEffect(() => { setAudioUrl(''); setPlaying(false); if (audioRef.current) audioRef.current.pause() }, [track?.key])
  if (!track) return null
  async function togglePreview() {
    if (playing) { audioRef.current?.pause(); setPlaying(false); return }
    setLoading(true)
    try {
      const url = audioUrl || await getLicensedAudioUrl(track.releaseId, track.trackId)
      setAudioUrl(url)
      window.setTimeout(() => audioRef.current?.play().then(() => setPlaying(true)).catch(() => setPlaying(false)), 0)
    } catch { setAudioUrl('') }
    finally { setLoading(false) }
  }
  return <div className="reel-music-sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="reel-sound-detail" role="dialog" aria-modal="true" aria-label={`${track.title || 'Sound'} details`}>
      <div className="reel-music-sheet-grab" aria-hidden="true"/>
      <header><button type="button" className="reel-sound-back" onClick={onClose}><ArrowLeft size={18}/>Back</button><span className="eyebrow">SOUND DETAILS</span><button type="button" className="icon-button" onClick={onClose} aria-label="Close sound details"><X size={18}/></button></header>
      <div className="reel-sound-detail-art">{track.artworkUrl ? <img src={track.artworkUrl} alt="" draggable="false" onContextMenu={(e) => e.preventDefault()}/> : <Disc3 size={58}/>}</div>
      <h2>{track.title || track.resourceReference || 'Sound'}</h2><p>{track.artist || track.artists?.join(', ') || 'Midnight Social sound'}</p>
      {track.artistHandle && <Link to={`/profile/@${encodeURIComponent(track.artistHandle)}`} className="reel-sound-profile" onClick={onClose}>View artist @{track.artistHandle}</Link>}
      <button className="reel-sound-preview" type="button" onClick={togglePreview} disabled={loading || !track.releaseId || !track.trackId}>{loading ? <Disc3 className="spin" size={18}/> : playing ? <Pause size={18}/> : <Play size={18}/>}<span>{loading ? 'Loading preview…' : playing ? 'Pause preview' : 'Play sound'}</span></button>
      <button className="reel-sound-use" type="button" onClick={() => onUseAudio(track)}><Music2 size={17}/> Use sound</button>
      <small>Rights-cleared audio · Preview and use this sound in your own Reel.</small>
      <section className="reel-sound-used-videos"><h3>Videos using this sound <span>{videos.length}</span></h3>{videos.length ? <div>{videos.map((item) => <SoundUseReel key={item.id} reel={item} user={user}/>)}</div> : <p>No videos have used this sound yet.</p>}</section>
      {audioUrl && <audio ref={audioRef} src={audioUrl} controlsList="nodownload" onEnded={() => setPlaying(false)} onError={() => { setAudioUrl(''); setPlaying(false) }} onContextMenu={(e) => e.preventDefault()}/>}
    </section>
  </div>
}

function SoundUseReel({ reel, user }) {
  const [poster, setPoster] = useState('')
  useEffect(() => {
    let alive = true
    if (!reel.thumbnailKey) { setPoster(''); return undefined }
    getPrivateMediaUrl(reel.thumbnailKey, user).then((url) => { if (alive && url) setPoster(url) }).catch(() => {})
    return () => { alive = false }
  }, [reel.thumbnailKey, user])
  return <Link className="reel-sound-used-video" to={`/reels/${encodeURIComponent(reel.id)}`}>
    <span className="reel-sound-used-poster">{poster ? <img src={poster} alt="" draggable="false" onContextMenu={(event) => event.preventDefault()}/> : <Clapperboard size={20}/>}<Play size={13} fill="currentColor"/></span>
    <span><b>{reel.caption || 'Reel'}</b><small>@{reel.username || 'animefan'}</small></span><ChevronRight size={15}/>
  </Link>
}

export function ReelsPage({ user, profile, profiles, reels }) {
  const { reelId } = useParams()
  const requestedId = reelId || new URLSearchParams(window.location.search).get('reel')
  const [showUpload, setShowUpload] = useState(false)
  const [musicTracks, setMusicTracks] = useState([])
  const [musicLoading, setMusicLoading] = useState(true)
  const [musicNotice, setMusicNotice] = useState('')
  const [initialMusicKey, setInitialMusicKey] = useState(() => new URLSearchParams(window.location.search).get('sound') || '')
  useEffect(() => {
    for (const item of reels) {
      if (!item?.id || item.visibility !== 'public') continue
      const safeRecord = { id: item.id, authorId: item.authorId || '', username: String(item.username || 'animefan').slice(0, 30), authorName: String(item.authorName || item.username || 'Midnight fan').slice(0, 80), caption: String(item.caption || '').slice(0, 1200), createdAt: Number(item.createdAt) || 0, contentType: 'reel' }
      set(ref(db, `publicContent/reels/${item.id}`), safeRecord).catch(() => {})
    }
  }, [reels])
  useEffect(() => {
    if (!requestedId) return
    const timer = window.setTimeout(() => document.getElementById(`reel-${requestedId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 100)
    return () => window.clearTimeout(timer)
  }, [requestedId, reels.length])
  useEffect(() => {
    let alive = true
    distributionCatalogRequest().then((result) => {
      if (alive) { setMusicTracks(flattenMusicCatalog(result)); if (result.geoLimitedReleasesRequireConfiguredTrustedProvider) setMusicNotice('Region-limited tracks stay unavailable until trusted territory lookup is enabled.') }
    }).catch(() => { if (alive) setMusicNotice('Cleared music is unavailable right now. Original video audio is still available.') }).finally(() => { if (alive) setMusicLoading(false) })
    return () => { alive = false }
  }, [])
  useEffect(() => { if (initialMusicKey && musicTracks.some((track) => track.key === initialMusicKey)) setShowUpload(true) }, [initialMusicKey, musicTracks])
  function useAudio(track) { setInitialMusicKey(track?.key || ''); setShowUpload(true) }
  return <section className="reels-page">
    <Link className="reels-back-button" to="/" aria-label="Back to Home"><ArrowLeft size={16}/><span>Back</span></Link>
    <div className="reels-heading"><div><PageHeading eyebrow="SHORT-FORM FAN MOMENTS" title="Reels" sub="A quick scroll through your fandom."/><Link className="text-link anime-reels-entry" to="/anime"><Clapperboard size={14}/> Watch anime episodes as Reels ↗</Link></div><button className="primary-button reel-create-button" onClick={() => { setInitialMusicKey(''); setShowUpload(true) }}><Plus size={16}/> Create Reel</button></div>
    {reels.length ? <div className="reels-feed">{reels.map((item) => <ReelCard key={item.id} reel={item} reels={reels} user={user} profile={profile} profiles={profiles} musicTracks={musicTracks} catalogLoading={musicLoading} musicNotice={musicNotice} onUseAudio={useAudio}/>)}</div> : <div className="reels-empty"><EmptyState icon={<Clapperboard/>} title="The Reel is yours to make" text="Share a short video or image from your anime world with licensed music or original audio."/><button className="primary-button" onClick={() => { setInitialMusicKey(''); setShowUpload(true) }}><Plus size={16}/> Create your first Reel</button></div>}
    {showUpload && <ReelUploadModal user={user} profile={profile} musicTracks={musicTracks} musicLoading={musicLoading} musicNotice={musicNotice} initialMusicKey={initialMusicKey} onClose={() => { setShowUpload(false); setInitialMusicKey('') }}/ >}
  </section>
}

function ReelCard({ reel, reels, user, profile, profiles, musicTracks, catalogLoading, musicNotice, onUseAudio }) {
  const isImage = reel.mediaType === 'image'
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
  const [showMusic, setShowMusic] = useState(false)
  const [showFriendShare, setShowFriendShare] = useState(false)
  const muted = false
  const [playing, setPlaying] = useState(true)
  const [following, setFollowing] = useState(false)
  const lastTapAt = useRef(0)
  const singleTapTimer = useRef(null)
  const burstTimer = useRef(null)
  const [likeBurst, setLikeBurst] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const controlsTimer = useRef(null)
  const activePlayback = useRef(false)
  const gestureStartedPlayback = useRef(false)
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
    const stage = document.getElementById(`media-${reel.id}`)
    if (!stage || !('IntersectionObserver' in window)) return
    const video = document.getElementById(`video-${reel.id}`)
    const audio = document.getElementById(`audio-${reel.id}`)
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.72 && !showMusic) {
        activePlayback.current = true
        document.querySelectorAll('.reel-video-wrap video,.reel-video-wrap audio').forEach((media) => { if (media !== video && media !== audio) media.pause() })
        if (video) video.muted = Boolean(musicUrl)
        video?.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
        if (audio && musicUrl) { audio.muted = false; audio.play().catch(() => {}) }
      } else {
        if (activePlayback.current) { if (video?.readyState > 0) video.currentTime = 0; if (audio?.readyState > 0) audio.currentTime = 0 }
        activePlayback.current = false
        video?.pause(); audio?.pause(); setPlaying(false)
      }
    }, { threshold: [0, 0.72, 0.9] })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [reel.id, src, musicUrl, isImage, showMusic])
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

  function unlockAudioOnGesture(event) {
    revealControls()
    if (!activePlayback.current || event.target.closest('.reel-actions, button, a, input, textarea')) return
    const videoElement = document.getElementById(`video-${reel.id}`)
    const audioElement = document.getElementById(`audio-${reel.id}`)
    if (videoElement) {
      videoElement.muted = Boolean(musicUrl)
      if (videoElement.paused) { gestureStartedPlayback.current = true; videoElement.play().then(() => setPlaying(true)).catch(() => { gestureStartedPlayback.current = false }) }
    }
    if (audioElement && musicUrl) { audioElement.muted = false; if (audioElement.paused) { gestureStartedPlayback.current = true; audioElement.play().then(() => setPlaying(true)).catch(() => { gestureStartedPlayback.current = false }) } }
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
      gestureStartedPlayback.current = false
      lastTapAt.current = 0
      window.clearTimeout(singleTapTimer.current)
      likeFromGesture()
      return
    }
    lastTapAt.current = now
    singleTapTimer.current = window.setTimeout(() => {
      if (gestureStartedPlayback.current) { gestureStartedPlayback.current = false; return }
      const el = document.getElementById(`video-${reel.id}`)
      const audio = document.getElementById(`audio-${reel.id}`)
      if (el?.paused) { el.muted = Boolean(musicUrl); el.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); if (musicUrl && audio) { audio.muted = false; audio.play().catch(() => {}) } }
      else if (el) { el.pause(); audio?.pause(); setPlaying(false) }
      else if (audio) { if (audio.paused) audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); else { audio.pause(); setPlaying(false) } }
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

  return <article className="reel-card" id={`reel-${reel.id}`}>
      <div className="reel-video-wrap" id={`media-${reel.id}`} onPointerDown={unlockAudioOnGesture} onContextMenu={(event) => event.preventDefault()} onDragStart={(event) => event.preventDefault()} onPointerMove={() => playing && revealControls()} onClick={handleVideoTap}>
      {src ? isImage ? <img className="reel-image" id={`image-${reel.id}`} src={src} alt={reel.caption || 'Reel image'} draggable="false" onContextMenu={(event) => event.preventDefault()} onDragStart={(event) => event.preventDefault()}/> : <video id={`video-${reel.id}`} src={src} autoPlay muted={Boolean(musicUrl)} loop playsInline preload="metadata" controlsList="nodownload noplaybackrate" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}/> : <div className="reel-media-loading"><Clapperboard/><span>{reel.mediaKey ? 'Loading private media…' : 'Reel media unavailable'}</span></div>}
      {musicUrl && <audio id={`audio-${reel.id}`} src={musicUrl} muted={false} loop preload="none" onCanPlay={() => { const videoElement = document.getElementById(`video-${reel.id}`); if (videoElement && !videoElement.paused) document.getElementById(`audio-${reel.id}`)?.play().catch(() => {}) }} onPlaying={() => { musicRefreshAttempts.current = 0 }} onError={async () => { const track = reel.musicTrack; if (!track?.releaseId || !track?.trackId || musicRefreshAttempts.current > 0) { setMusicUrl(''); setMusicUnavailable(true); return } musicRefreshAttempts.current += 1; setMusicLoading(true); try { setMusicUrl(await getLicensedAudioUrl(track.releaseId, track.trackId, true)); setMusicUnavailable(false) } catch { setMusicUrl(''); setMusicUnavailable(true) } finally { setMusicLoading(false) } }}/>}
      <div className="reel-scrim"/>
      {!playing && src && <span className="reel-play-cue">▶</span>}
      {likeBurst && <span className="reel-doubletap-heart" aria-hidden="true"><Heart fill="currentColor"/></span>}
      <div className="reel-author"><Avatar src={author.avatar || reel.avatar} mediaKey={author.avatarKey || reel.avatarKey} name={author.displayName || reel.authorName} size="sm"/><div><b>{reel.username || author.username || 'animefan'} <VerifiedBadge uid={reel.authorId} profile={author}/></b><span>{reel.authorName || author.displayName || 'Midnight fan'}</span></div>{reel.authorId !== user.uid && <button className={`reel-follow ${following ? 'following' : ''}`} onClick={toggleFollow}>{following ? 'Following' : 'Follow'}</button>}</div>
      <p className="reel-caption">{reel.caption || 'A moment from my anime world.'}</p>
      <div className="reel-audio-combo"><button className={`reel-audio-label ${reel.musicTrack ? 'has-sound' : ''}`} type="button" onClick={(event) => { event.stopPropagation(); revealControls(); setShowMusic(true) }} aria-label={reel.musicTrack ? `Open ${reel.musicTrack.title || 'sound'} details` : 'Add music to this Reel'}>{reel.musicTrack?.artworkUrl ? <img className="reel-sound-cube" src={reel.musicTrack.artworkUrl} alt="" draggable="false" onContextMenu={(e) => e.preventDefault()}/> : <span className="reel-sound-cube"><Music2 size={17}/></span>}<span className="reel-sound-tile-copy"><b>{reel.musicTrack?.title || (isImage ? 'Add sound' : 'Original audio')}</b><small>{reel.musicTrack?.artist || 'Tap to view sound'}</small></span>{!reel.musicTrack && <span className="reel-audio-open">Add</span>}</button>{reel.musicTrack?.artistHandle && <Link to={`/profile/@${encodeURIComponent(reel.musicTrack.artistHandle)}`} className="reel-audio-handle" onClick={(event) => event.stopPropagation()}>@{reel.musicTrack.artistHandle}</Link>}</div>
      <div className="reel-actions" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        <button className={liked ? 'is-liked' : ''} onClick={toggleLike} aria-label={liked ? 'Unlike Reel' : 'Like Reel'}><Heart fill={liked ? 'currentColor' : 'none'}/><span>{likeCount.toLocaleString()}</span></button>
        <button onClick={() => setShowComments((v) => !v)} aria-label="Show comments"><MessageCircle/><span>{comments.length.toLocaleString()}</span></button>
        <button onClick={() => setShowFriendShare(true)} aria-label="Share Reel with a friend"><Send/><span>Share</span></button>
        <button className={saved ? 'is-saved' : ''} onClick={toggleSave} aria-label={saved ? 'Unsave Reel' : 'Save Reel'}><Bookmark fill={saved ? 'currentColor' : 'none'}/><span>{saved ? 'Saved' : 'Save'}</span></button>
      </div>
    </div>
    <ReelCommentsSheet open={showComments} comments={comments} caption={reel.caption} profile={profile} username={profile?.username || 'you'} value={comment} onChange={setComment} onSubmit={postComment} onClose={() => setShowComments(false)} />
    {reel.musicTrack?.releaseId && reel.musicTrack?.trackId ? <ReelSoundDetail track={showMusic ? (musicTracks.find((track) => track.key === `${reel.musicTrack.releaseId}:${reel.musicTrack.trackId}`) || { ...reel.musicTrack, key: `${reel.musicTrack.releaseId}:${reel.musicTrack.trackId}`, artists: [reel.musicTrack.artist].filter(Boolean) }) : null} videos={reels.filter((item) => item.mediaType === 'video' && item.visibility !== 'private' && item.musicTrack?.releaseId === reel.musicTrack.releaseId && item.musicTrack?.trackId === reel.musicTrack.trackId)} user={user} onClose={() => setShowMusic(false)} onUseAudio={(track) => { setShowMusic(false); onUseAudio(track) }}/> : <MusicPickerSheet open={showMusic} tracks={musicTracks} loading={catalogLoading} notice={musicNotice} selectedKey="" mode="use" onSelect={(track) => { setShowMusic(false); onUseAudio(track) }} onClose={() => setShowMusic(false)} />}
    <ReelFriendShareSheet open={showFriendShare} reel={reel} user={user} profile={profile} profiles={profiles} onClose={() => setShowFriendShare(false)} onShareExternally={share}/>
  </article>
}


function ReelUploadModal({ user, profile, musicTracks, musicLoading, musicNotice, initialMusicKey, onClose }) {
  const [file, setFile] = useState(null)
  const [caption, setCaption] = useState('')
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [selectedMusicKey, setSelectedMusicKey] = useState('')
  const [showMusicPicker, setShowMusicPicker] = useState(false)
  const [audioMatchState, setAudioMatchState] = useState('')
  const [audioMatchTitle, setAudioMatchTitle] = useState('')
  const [audioMatchProgress, setAudioMatchProgress] = useState('')
  const matchRun = useRef(0)
  const manualAudioChoice = useRef(false)
  useEffect(() => {
    if (!file) { setPreview(''); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const selectedMusicTrack = musicTracks.find((track) => track.key === selectedMusicKey)
  useEffect(() => { if (initialMusicKey && musicTracks.some((track) => track.key === initialMusicKey)) { manualAudioChoice.current = true; setSelectedMusicKey(initialMusicKey) } }, [initialMusicKey, musicTracks])

  async function inspectVideoAudio(nextFile) {
    const run = ++matchRun.current
    setAudioMatchState('checking')
    setAudioMatchTitle('')
    setAudioMatchProgress('')
    try {
      // Prefer the direct cleared library while preserving recently released catalog tracks as candidates.
      const candidates = musicTracks.filter((track) => track.url).sort((a, b) => Number(b.label === 'Midnight Social distributor') - Number(a.label === 'Midnight Social distributor')).slice(0, 20)
      const result = await findCatalogAudioMatch(nextFile, candidates, ({ current, total }) => { const progress = `Matching cleared track ${current} of ${total}…`; setAudioMatchProgress(progress); setProgress(progress) }, async () => {
        const latest = flattenMusicCatalog(await distributionCatalogRequest())
        return latest.filter((track) => track.url).sort((a, b) => Number(b.label === 'Midnight Social distributor') - Number(a.label === 'Midnight Social distributor')).slice(0, 20)
      })
      if (run !== matchRun.current || manualAudioChoice.current) return null
      if (result) {
        setSelectedMusicKey(result.track.key)
        setAudioMatchTitle(result.track.title)
        setAudioMatchState('matched')
        return result
      } else {
        setSelectedMusicKey('')
        setAudioMatchState('none')
        return null
      }
    } catch (error) {
      if (run !== matchRun.current || manualAudioChoice.current) return null
      setAudioMatchState('unsupported')
      setAudioMatchTitle(error?.message || '')
      return { unavailable: true }
    }
  }

  async function upload(event) {
    event.preventDefault()
    if (!file || (!file.type.startsWith('video/') && !file.type.startsWith('image/'))) return setError('Choose a supported image or video for your Reel.')
    setBusy(true); setError('')
    try {
      const isVideo = file.type.startsWith('video/')
      let uploadMusicTrack = selectedMusicTrack
      if (isVideo && !manualAudioChoice.current) {
        setAudioMatchState('checking'); setAudioMatchProgress(''); setProgress('Checking the video for a cleared music match…')
        const match = await inspectVideoAudio(file)
        uploadMusicTrack = match?.track || null
        if (uploadMusicTrack) { setAudioMatchTitle(uploadMusicTrack.title); setAudioMatchState('matched') }
        else if (match?.unavailable) setAudioMatchState('unsupported')
        else setAudioMatchState('none')
      }
      setProgress('Preparing your Reel…')
      const [key, poster] = await Promise.all([
        uploadPrivateMedia(file, user, setProgress),
        isVideo ? createVideoThumbnail(file).catch(() => null) : Promise.resolve(null),
      ])
      let thumbnailKey = ''
      if (poster) { try { setProgress('Uploading the private share preview…'); thumbnailKey = await uploadShareThumbnail(poster, user, setProgress) } catch (error) { console.warn('Could not upload optional Reel preview image.', error) } }
      setProgress('Publishing your Reel…')
      const node = push(ref(db, 'reels'))
      const createdAt = Date.now()
      const captionText = caption.trim().slice(0, 1200)
      const musicTrack = uploadMusicTrack ? { releaseId: uploadMusicTrack.releaseId, trackId: uploadMusicTrack.trackId, resourceReference: uploadMusicTrack.resourceReference, title: uploadMusicTrack.title, artist: uploadMusicTrack.artists.join(', ').slice(0, 800), artistUid: uploadMusicTrack.artistUid, artistHandle: uploadMusicTrack.artistHandle, artworkUrl: uploadMusicTrack.artworkUrl } : null
      await set(node, { id: node.key, authorId: user.uid, authorName: profile.displayName || user.displayName || 'Midnight fan', username: profile.username || 'animefan', avatar: profile.avatar || '', avatarKey: profile.avatarKey || '', mediaKey: key, mediaUrl: '', mediaType: isVideo ? 'video' : 'image', ...(thumbnailKey ? { thumbnailKey } : {}), ...(musicTrack ? { musicTrack } : {}), caption: captionText, createdAt, visibility: 'public' })
      try { await set(ref(db, `publicContent/reels/${node.key}`), { id: node.key, authorId: user.uid, username: profile.username || 'animefan', authorName: String(profile.displayName || user.displayName || 'Midnight fan').slice(0, 80), caption: captionText, createdAt, contentType: 'reel' }) }
      catch (publicError) { console.warn('Public Reel metadata sync was deferred until publicContent rules are applied:', publicError.code || publicError.message) }
      onClose()
    } catch (e) { const detail=`${e?.code||''} ${e?.message||''}`;setError(/PERMISSION_DENIED|permission.denied/i.test(detail)?'Firebase denied this Reel write. Apply the reviewed database.rules.json to the mid-night-anime Realtime Database, then retry.':e?.message||'Could not publish this Reel.') }
    finally { setBusy(false); setProgress('') }
  }

  return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}><form className="reel-upload-modal" onSubmit={upload}>
    <header className="reel-upload-head"><div><p className="eyebrow">SHARE A SHORT MOMENT</p><h2>Create a Reel</h2></div><button type="button" className="icon-button" onClick={onClose} disabled={busy}><X/></button></header>
    <label className={`reel-upload-zone ${preview ? 'has-preview' : ''}`}>{preview ? <>{file?.type.startsWith('video/') ? <InstagramVideo src={preview} autoPlay loop className="reel-upload-instagram-video" title="Reel video preview"/> : <img className="reel-upload-image-preview" src={preview} alt="Reel image preview"/>}<span className="reel-preview-change">Tap to change media</span></> : <><Clapperboard size={28}/><b>Choose an image or video</b><span>Images and MP4, WebM or QuickTime</span></>}<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,video/x-m4v" onChange={(e) => { const chosen = e.target.files?.[0] || null; setFile(chosen); setError(''); manualAudioChoice.current = false; if (!chosen?.type.startsWith('video/')) { matchRun.current += 1; setAudioMatchState(''); setAudioMatchTitle(''); setAudioMatchProgress(''); setSelectedMusicKey('') } }} hidden/></label>
    {file && <p className="reel-file-size" title={file.name}>{file.name} · {file.size >= 1024 ** 3 ? `${(file.size / 1024 ** 3).toFixed(1)} GB` : `${(file.size / 1024 ** 2).toFixed(1)} MB`}</p>}
    <button className="reel-music-box" type="button" disabled={busy} onClick={() => setShowMusicPicker(true)}><span className="reel-music-box-icon">{selectedMusicTrack?.artworkUrl ? <img src={selectedMusicTrack.artworkUrl} alt=""/> : <Music2 size={18}/>}</span><span><small>ADD SOUND</small><b>{selectedMusicTrack ? `${selectedMusicTrack.title} · ${selectedMusicTrack.artist || 'Licensed track'}` : 'Choose music'}</b>{audioMatchState && <em className={`reel-auto-match ${audioMatchState}`}>{audioMatchState === 'checking' ? (audioMatchProgress || 'Reading audio from your video…') : audioMatchState === 'matched' ? `Matched official library track: ${audioMatchTitle}` : audioMatchState === 'none' ? 'No confident match; keeping the video’s original audio.' : 'Could not check audio here; original audio is unchanged.'}</em>}</span><Search size={16}/></button>
    <div className="reel-caption-field"><label htmlFor="reel-caption">Caption your Reel</label><textarea id="reel-caption" className="caption-input" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Write a caption…" maxLength={1200}/></div>
    {error && <p className="auth-error" role="alert">{error}</p>}{progress && <p className="upload-progress">{progress}</p>}
    <footer className="reel-upload-foot"><span className="muted tiny">Private media · cleared sounds only</span><button className="primary-button" disabled={busy || !file || (file?.type.startsWith('video/') && musicLoading)}>{busy ? (audioMatchState === 'checking' ? 'Matching audio…' : 'Publishing…') : musicLoading && file?.type.startsWith('video/') ? 'Preparing music…' : 'Share Reel'}</button></footer>
  </form><MusicPickerSheet open={showMusicPicker} tracks={musicTracks} loading={musicLoading} notice={musicNotice} selectedKey={selectedMusicKey} onSelect={(track) => { manualAudioChoice.current = true; setSelectedMusicKey(track.key); setAudioMatchState(''); setAudioMatchProgress(''); setShowMusicPicker(false) }} onSelectOriginal={file ? () => { manualAudioChoice.current = true; setSelectedMusicKey(''); setAudioMatchState(''); setAudioMatchProgress(''); setShowMusicPicker(false) } : undefined} originalTitle={file?.type.startsWith('video/') ? 'Use original audio' : 'No added music'} originalDetail={file?.type.startsWith('video/') ? 'Keep the sound from your video' : 'Share this image without a soundtrack'} onClose={() => setShowMusicPicker(false)}/></div>
}


function ReelFriendShareSheet({ open, reel, user, profile, profiles, onClose, onShareExternally }) {
  const [query, setQuery] = useState('')
  const [sendingUid, setSendingUid] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { if (!open) { setQuery(''); setSendingUid(''); setNotice('') } }, [open])
  if (!open) return null
  const people = (profiles || []).filter((person) => person?.uid && person.uid !== user.uid && `${person.displayName || ''} ${person.username || ''}`.toLowerCase().includes(query.trim().replace(/^@+/, '').toLowerCase()))
  async function sendTo(person) {
    setSendingUid(person.uid); setNotice('')
    try {
      await sendChatMessage({
        user,
        profile,
        peer: person,
        text: '',
        attachment: {
          type: 'reel',
          reelId: reel.id,
          title: String(reel.caption || 'A Reel was shared with you').replace(/\s+/g, ' ').slice(0, 120),
          username: String(reel.username || profile?.username || 'fan').slice(0, 30),
          url: `${window.location.origin}/reels/${encodeURIComponent(reel.id)}`,
        },
      })
      setNotice(`Sent to ${person.displayName || 'your friend'}.`)
    } catch (error) { setNotice(error?.message || 'Could not send this Reel.') }
    finally { setSendingUid('') }
  }
  return <div className="reel-share-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="reel-share-sheet" role="dialog" aria-modal="true" aria-label="Share Reel">
      <header><div><p className="eyebrow">MIDNIGHT SOCIAL</p><h2>Share this Reel</h2><span>Send it to someone in your inbox.</span></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close share sheet"><X size={18}/></button></header>
      <button type="button" className="reel-share-external" onClick={onShareExternally}><Send size={16}/> Share outside Midnight Social</button>
      <label className="reel-share-search"><Search size={16}/><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a friend by name or @handle"/></label>
      {notice && <p className="reel-share-notice" role="status">{notice}</p>}
      <div className="reel-share-people">{people.length ? people.map((person) => <button key={person.uid} type="button" className="reel-share-person" onClick={() => sendTo(person)} disabled={Boolean(sendingUid)}><Avatar src={person.avatar} mediaKey={person.avatarKey} name={person.displayName} size="sm"/><span><b>{person.displayName || 'Midnight fan'} <VerifiedBadge uid={person.uid} profile={person} size={13}/></b><small>@{person.username || 'fan'}</small></span><span className="reel-share-send">{sendingUid === person.uid ? 'Sending…' : 'Send'}</span></button>) : <p className="reel-share-empty">No people match that search yet.</p>}</div>
    </section>
  </div>
}
