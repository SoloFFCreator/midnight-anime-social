import { useEffect, useState } from 'react'
import { Check, Disc3, LogOut, Music2, Plus, ShieldCheck, Trash2, UploadCloud, Pencil, X } from 'lucide-react'
import './distributor.css'

async function api(action, options = {}) {
  const response = await fetch(`/api/distributor?action=${encodeURIComponent(action)}`, {
    ...options,
    credentials: 'same-origin',
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`)
  return body
}

function formatDate(value) { return value ? new Date(value).toLocaleDateString() : '' }

export default function DistributorPortal() {
  const [authenticated, setAuthenticated] = useState(false)
  const [checking, setChecking] = useState(true)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [artistHandle, setArtistHandle] = useState('')
  const [artworkUrl, setArtworkUrl] = useState('')
  const [sourceType, setSourceType] = useState('upload')
  const [streamUrl, setStreamUrl] = useState('')
  const [file, setFile] = useState(null)
  const [rightsConfirmed, setRightsConfirmed] = useState(false)
  const [videoAudio, setVideoAudio] = useState(false)
  const [filePreview, setFilePreview] = useState('')
  const [tracks, setTracks] = useState([])
  const [editingId, setEditingId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function loadTracks() {
    const result = await api('list')
    setTracks(result.tracks || [])
  }
  useEffect(() => {
    api('me').then(() => { setAuthenticated(true); return loadTracks() }).catch(() => {}).finally(() => setChecking(false))
  }, [])
  useEffect(() => {
    if (!file) { setFilePreview(''); return undefined }
    const url = URL.createObjectURL(file)
    setFilePreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function login(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    try {
      await api('login', { method: 'POST', body: JSON.stringify({ username, password }) })
      setPassword(''); setAuthenticated(true); await loadTracks()
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }

  async function logout() {
    await api('logout', { method: 'POST' }).catch(() => {})
    setAuthenticated(false); setTracks([])
  }

  function resetForm() {
    setTitle(''); setArtist(''); setArtworkUrl(''); setStreamUrl(''); setFile(null)
    setArtistHandle('')
    setRightsConfirmed(false); setVideoAudio(false)
    setEditingId('')
    const input = document.getElementById('distributor-audio-file')
    if (input) input.value = ''
  }

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    try {
      if (editingId) {
        await api('update', { method: 'POST', body: JSON.stringify({ id: editingId, title, artist, artistHandle, artworkUrl }) })
        resetForm(); setMessage('Track details updated. The original audio source was kept unchanged.')
        await loadTracks(); return
      }
      let input
      if (sourceType === 'direct') {
        input = { sourceType, streamUrl, contentType: 'audio/mpeg', title, artist, artistHandle, artworkUrl, rightsConfirmed }
      } else {
        if (!file) throw new Error('Choose an audio file or a video file containing audio you own or are licensed to use.')
        const signed = await api('upload-url', { method: 'POST', body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, rightsConfirmed, audioFromUploadedVideo: videoAudio }) })
        const form = new FormData()
        Object.entries(signed.fields || {}).forEach(([key, value]) => form.append(key, value))
        form.append('file', file)
        const uploadResponse = await fetch(signed.url, { method: 'POST', body: form })
        if (!uploadResponse.ok) throw new Error(`Private music upload failed (HTTP ${uploadResponse.status}).`)
        input = { sourceType: 'upload', audioKey: signed.key, title, artist, artistHandle, artworkUrl, rightsConfirmed, audioFromUploadedVideo: videoAudio }
      }
      await api('save', { method: 'POST', body: JSON.stringify(input) })
      resetForm(); setMessage('Added to Midnight Social music. It is now available in the music catalogue and Reel picker.')
      await loadTracks()
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }

  async function removeTrack(id) {
    if (!window.confirm('Remove this track from the Midnight Social music catalogue?')) return
    setBusy(true); setError(''); setMessage('')
    try { await api('remove', { method: 'POST', body: JSON.stringify({ id }) }); await loadTracks(); setMessage('Track removed from the catalogue.') }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }

  function editTrack(track) {
    setEditingId(track.id); setTitle(track.title || ''); setArtist(track.artist || '')
    setArtistHandle(track.artistHandle ? `@${track.artistHandle}` : '')
    setArtworkUrl(track.artworkUrl || ''); setSourceType('upload'); setStreamUrl(''); setFile(null)
    setRightsConfirmed(true); setVideoAudio(false); setError(''); setMessage('')
    document.querySelector('.distributor-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return <main className="distributor-portal">
    <header className="distributor-top"><a href="/" className="distributor-brand"><img src="/midnight-anime-logo.svg" alt=""/><span>MIDNIGHT <b>ANIME</b><small>SOCIAL · DISTRIBUTOR</small></span></a>{authenticated && <button className="distributor-logout" onClick={logout}><LogOut size={15}/>Sign out</button>}</header>
    {checking ? <div className="distributor-card"><p className="distributor-muted">Checking secure session…</p></div> : !authenticated ? <form className="distributor-card distributor-login" onSubmit={login}>
      <div className="distributor-icon"><ShieldCheck size={23}/></div><p className="distributor-eyebrow">PRIVATE MUSIC MANAGEMENT</p><h1>Distributor sign in</h1><p className="distributor-muted">Use the distributor credentials to manage audio available in Midnight Social.</p>
      <label>Username<input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required/></label>
      <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required/></label>
      {error && <p className="distributor-error" role="alert">{error}</p>}<button className="distributor-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in securely'}</button>
      <small className="distributor-footnote">The login is verified on the server. Credentials are not stored in the site code.</small>
    </form> : <div className="distributor-content">
      <section className="distributor-intro"><div><p className="distributor-eyebrow">MIDNIGHT SOCIAL · AUDIO LIBRARY</p><h1>Distributor studio</h1><p>Upload licensed audio or register a direct audio stream. Added tracks appear in the music catalogue and the Reel music picker.</p></div><div className="distributor-orb"><Disc3 size={30}/></div></section>
      {error && <div className="distributor-alert error">{error}</div>}{message && <div className="distributor-alert success"><Check size={16}/>{message}</div>}
      <section className="distributor-panel"><div className="distributor-panel-head"><div><h2>{editingId ? <><Pencil size={19}/> Edit track</> : <><Plus size={19}/> Add music</>}</h2><p>{editingId ? 'Update track details and artist linkage. The existing audio source is not changed.' : 'Only submit recordings and artwork you have the rights to use.'}</p></div>{editingId && <button type="button" className="distributor-remove" onClick={resetForm} aria-label="Cancel editing"><X size={17}/></button>}</div>
        <form className="distributor-form" onSubmit={submit}>
          <div className="distributor-fields"><label>Song title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="Track title"/></label><label>Artist<input value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={160} required placeholder="Artist name"/></label><label>Artist account <span>(optional)</span><input value={artistHandle} onChange={(e) => setArtistHandle(e.target.value)} maxLength={31} placeholder="@handle" autoCapitalize="none"/><small>Enter an existing Midnight Social @handle to link this track to its artist profile.</small></label><label className="wide">Cover image URL <span>(optional, HTTPS)</span><input type="url" value={artworkUrl} onChange={(e) => setArtworkUrl(e.target.value)} placeholder="https://…"/></label></div>
          {!editingId && <div className="distributor-source-tabs"><button type="button" className={sourceType === 'upload' ? 'active' : ''} onClick={() => setSourceType('upload')}><UploadCloud size={15}/>Upload file</button><button type="button" className={sourceType === 'direct' ? 'active' : ''} onClick={() => setSourceType('direct')}><Music2 size={15}/>Direct audio URL</button></div>}
          {editingId && <p className="distributor-muted">Audio source is locked while editing. To replace the recording, remove this item and add a new track.</p>}
          {!editingId && (sourceType === 'upload' ? <div className="distributor-upload-box"><label htmlFor="distributor-audio-file"><UploadCloud size={22}/><b>{file?.name || 'Choose audio or a video containing your audio'}</b><span>MP3, M4A, WAV, FLAC, AAC, OGG, WebM or MP4 · up to 500 MB</span></label><input id="distributor-audio-file" type="file" accept="audio/*,video/mp4,video/webm,video/quicktime,video/x-m4v" onChange={(e) => { const selected = e.target.files?.[0] || null; setFile(selected); setVideoAudio(Boolean(selected?.type.startsWith('video/'))) }} hidden/>{filePreview && <audio className="distributor-preview" controls preload="metadata" src={filePreview}>Audio preview unavailable.</audio>}{videoAudio && <small className="distributor-video-note">This video file will be exposed as an audio-only source; no picture is shown in the music player.</small>}</div> : <label className="distributor-direct">HTTPS direct audio stream<input type="url" value={streamUrl} onChange={(e) => setStreamUrl(e.target.value)} required placeholder="https://your-domain.example/audio/song.mp3"/><small>Links to YouTube, TikTok, Spotify and downloader services are not accepted.</small></label>)}
          <label className="distributor-rights"><input type="checkbox" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)}/><span>I own or have written permission for the recording and composition, and I am authorized to make this audio available for playback in Midnight Social, including as Reel audio.</span></label>
          {error && <p className="distributor-error" role="alert">{error}</p>}
          <button className="distributor-primary" disabled={busy || !rightsConfirmed}>{busy ? (editingId ? 'Saving changes…' : 'Adding track…') : editingId ? 'Save track changes' : 'Add to music library'}</button>
        </form>
      </section>
      <section className="distributor-panel"><div className="distributor-panel-head"><div><h2><Music2 size={19}/> Music library</h2><p>{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} currently available</p></div></div>
        {tracks.length ? <div className="distributor-track-list">{tracks.map((track) => <article className="distributor-track" key={track.id}><div className="distributor-art">{track.artworkUrl ? <img src={track.artworkUrl} alt="" draggable="false" onContextMenu={(e) => e.preventDefault()}/> : <Disc3 size={23}/>}</div><div className="distributor-track-info"><b>{track.title}</b><span>{track.artist} · {formatDate(track.createdAt)}{track.artistHandle ? ` · @${track.artistHandle}` : ''}</span>{track.audioFromUploadedVideo && <small>Audio from uploaded video</small>}<audio controls preload="none" controlsList="nodownload" src={track.previewUrl}>Audio preview unavailable.</audio></div><button className="distributor-remove" onClick={() => editTrack(track)} disabled={busy} aria-label={`Edit ${track.title}`}><Pencil size={16}/></button><button className="distributor-remove" onClick={() => removeTrack(track.id)} disabled={busy} aria-label={`Remove ${track.title}`}><Trash2 size={16}/></button></article>)}</div> : <div className="distributor-empty"><Music2 size={22}/><p>No tracks yet. Add the first licensed recording above.</p></div>}
      </section>
      <p className="distributor-policy"><ShieldCheck size={14}/> User-provided files and links are published under your rights attestation. Use only authorized material; the portal does not extract audio from third-party platforms.</p>
    </div>}
  </main>
}
