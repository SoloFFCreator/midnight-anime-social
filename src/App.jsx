import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { onDisconnect, onValue, push, ref, remove, set, update } from 'firebase/database'
import { signOut } from 'firebase/auth'
import { auth, db } from './firebase'
import { useSession } from './session'
const FeedPage = lazy(() => import('./pages.jsx').then((module) => ({ default: module.FeedPage })))
const ExplorePage = lazy(() => import('./pages.jsx').then((module) => ({ default: module.ExplorePage })))
const InboxPage = lazy(() => import('./pages.jsx').then((module) => ({ default: module.InboxPage })))
const ProfilePage = lazy(() => import('./pages.jsx').then((module) => ({ default: module.ProfilePage })))
const SavedPage = lazy(() => import('./pages.jsx').then((module) => ({ default: module.SavedPage })))
const ReelsPage = lazy(() => import('./reels.jsx').then((module) => ({ default: module.ReelsPage })))
const AuthScreen = lazy(() => import('./AuthScreen.jsx'))
const MidnightOAuthCallback = lazy(() => import('./MidnightOAuthCallback.jsx'))
const ProfileEditor = lazy(() => import('./ProfileEditor.jsx'))
const AnimePage = lazy(() => import('./AnimePage.jsx'))
const AnimeReelPlayer = lazy(() => import('./AnimeReelPlayer.jsx'))
const DistributionAdmin = lazy(() => import('./DistributionAdmin.jsx'))
const DistributionCatalog = lazy(() => import('./DistributionCatalog.jsx'))
const DistributorPortal = lazy(() => import('./DistributorPortal.jsx'))
import InstagramVideo from './InstagramVideo.jsx'
import { Avatar, BrandMark, createVideoThumbnail, uploadPrivateMedia, uploadShareThumbnail } from './ui.jsx'
import { Home, Compass, MessageCircle, Plus, Search, Bell, LogOut, Menu, X, UserRound, Sparkles, SunMoon, Play, Disc3 } from 'lucide-react'

const links = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/explore', label: 'Explore', icon: Compass },
  { to: '/music', label: 'Music', icon: Disc3 },
  { to: '/reels', label: 'Reels', icon: Play },
  { to: '/inbox', label: 'Messages', icon: MessageCircle },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/profile', label: 'My profile', icon: UserRound },
]

function OpeningSplash() {
  return <div className="opening-splash" role="status" aria-live="polite" aria-label="Opening Midnight Anime Social"><div className="splash-glow"/><img className="splash-logo" src="/midnight-anime-logo.svg" alt="Midnight Anime Social"/><p>Opening your midnight feed…</p><div className="splash-loader" aria-hidden="true"><i/></div><span className="sr-only">Please wait while the app loads.</span></div>
}

function AppShell() {
  const { user, profile, loading, saveProfile } = useSession()
  const [menuOpen, setMenuOpen] = useState(false)
  const [profiles, setProfiles] = useState([])
  const [artistTrackCounts, setArtistTrackCounts] = useState({})
  const [artistHandleTrackCounts, setArtistHandleTrackCounts] = useState({})
  const activePresenceRef = useRef(null)
  const [stories, setStories] = useState([])
  const [posts, setPosts] = useState([])
  const [reels, setReels] = useState([])
  const [showCreate, setShowCreate] = useState(false)
  const [editProfileOpen, setEditProfileOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (!user?.uid || profile?.uid !== user.uid) return undefined
    const connectedRef = ref(db, '.info/connected')
    const connectionRef = push(ref(db, `profiles/${user.uid}/connections`))
    activePresenceRef.current = connectionRef
    const stop = onValue(connectedRef, snapshot => {
      if (snapshot.val() !== true) return
      onDisconnect(connectionRef).remove()
        .then(() => set(connectionRef, true))
        .catch(error => console.warn('Presence could not be updated:', error?.message || error))
    })
    return () => { stop(); onDisconnect(connectionRef).cancel().catch(() => {}); remove(connectionRef).catch(() => {}); if (activePresenceRef.current === connectionRef) activePresenceRef.current = null }
  }, [user?.uid, profile?.uid])
  async function handleSignOut() {
    if (activePresenceRef.current) await remove(activePresenceRef.current).catch(() => {})
    await signOut(auth)
  }
  useEffect(() => { if (!user) return; return onValue(ref(db, 'profiles'), s => setProfiles(Object.values(s.val() || {}).filter(p => p?.uid))) }, [user])
  useEffect(() => {
    let alive = true
    const refreshCounts = () => fetch('/api/distributor?action=catalog', { cache: 'no-store' }).then(async (response) => {
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Artist catalogue unavailable')
      const counts = {}
      const handleCounts = {}
      for (const track of data.tracks || []) {
        if (track.artistUid) counts[track.artistUid] = (counts[track.artistUid] || 0) + 1
        else if (track.artistHandle) { const handle = String(track.artistHandle).replace(/^@+/, '').toLowerCase(); handleCounts[handle] = (handleCounts[handle] || 0) + 1 }
      }
      if (alive) { setArtistTrackCounts(counts); setArtistHandleTrackCounts(handleCounts) }
    }).catch(() => {})
    refreshCounts()
    const timer = window.setInterval(refreshCounts, 60_000)
    window.addEventListener('focus', refreshCounts)
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('focus', refreshCounts) }
  }, [])
  const profilesWithBadges = useMemo(() => profiles.map((item) => artistTrackCounts[item.uid] >= 5 || artistHandleTrackCounts[String(item.username || '').replace(/^@+/, '').toLowerCase()] >= 5 ? { ...item, artistBadge: true } : item), [profiles, artistTrackCounts, artistHandleTrackCounts])
  useEffect(() => { if (!user) return; return onValue(ref(db, 'stories'), s => setStories(Object.values(s.val() || {}).filter(x => x?.expiresAt > Date.now()).sort((a,b) => b.createdAt-a.createdAt))) }, [user])
  useEffect(() => { if (!user) return; return onValue(ref(db, 'posts'), s => setPosts(Object.values(s.val() || {}).filter(x => x?.visibility !== 'private').sort((a,b) => b.createdAt-a.createdAt))) }, [user])
  useEffect(() => { if (!user) return; return onValue(ref(db, 'reels'), s => setReels(Object.values(s.val() || {}).filter(x => x?.visibility !== 'private').sort((a,b) => b.createdAt-a.createdAt))) }, [user])
  const baseProfile = profile || { username: 'midnightfan', displayName: 'Anime fan', avatar: '' }
  const activeProfile = artistTrackCounts[user?.uid] >= 5 || artistHandleTrackCounts[String(baseProfile.username || '').replace(/^@+/, '').toLowerCase()] >= 5 ? { ...baseProfile, artistBadge: true } : baseProfile
  if (location.pathname === '/distributor' || location.pathname.startsWith('/distributor/')) return <DistributorPortal />
  if (loading) return <OpeningSplash />
  if (location.pathname === '/oauth/midnight-anime/callback') return <MidnightOAuthCallback />
  if (!user) return <AuthScreen />
  const handleCreate = (kind = 'post') => setShowCreate(kind)
  const activeTab = location.pathname === '/profile' ? `/profile/@${encodeURIComponent(activeProfile.username || user.uid)}` : location.pathname
  const suggestions = profilesWithBadges.filter(p => p.uid !== user.uid).slice(0, 4)
  return <div className="app-shell">
    <header className="topbar"><div className="topbar-inner"><button className="mobile-menu icon-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menu">{menuOpen ? <X/> : <Menu/>}</button><BrandMark /><div className="top-search"><Search size={16}/><input placeholder="Search anime, people, moments…" value={searchText} onChange={e=>setSearchText(e.target.value)} onKeyDown={e=>e.key==='Enter' && navigate(`/explore?q=${encodeURIComponent(searchText)}`)}/><kbd>↵</kbd></div>{(location.pathname === '/profile' || location.pathname === `/profile/@${encodeURIComponent(activeProfile.username || user.uid)}`) ? <button className="icon-button create-top" onClick={() => setEditProfileOpen(true)}><UserRound/><span>Edit profile</span></button> : <button className="icon-button create-top" onClick={handleCreate}><Plus/><span>New post</span></button>}<NavLink to="/notifications" className="icon-button bell-top" aria-label="Notifications"><Bell/></NavLink><button className="profile-chip" onClick={()=>navigate(`/profile/@${encodeURIComponent(activeProfile.username || user.uid)}`)}><Avatar src={activeProfile.avatar} mediaKey={activeProfile.avatarKey} name={activeProfile.displayName} size="xs"/><span>{activeProfile.username}</span></button></div></header>
    <div className="layout">
      <aside className={`left-rail ${menuOpen ? 'rail-open' : ''}`}><div className="rail-nav">{links.map(({to,label,icon:Icon}) => <NavLink key={to} to={to} end={to==='/'} className={({isActive})=>`rail-link ${isActive?'selected':''}`} onClick={()=>setMenuOpen(false)}><Icon size={19}/><span>{label}</span>{label==='Notifications' && <i className="unread-dot"/>}</NavLink>)}<button className="rail-link" onClick={handleCreate}><Plus size={19}/><span>Create post</span></button></div><div className="rail-spacer"/><div className="rail-note"><Sparkles size={16}/><p><b>Made for the after-hours.</b><br/>Your next fandom friend is one post away.</p></div><button className="rail-link signout" onClick={handleSignOut}><LogOut size={17}/><span>Sign out</span></button><div className="rail-version">MIDNIGHT ANIME SOCIAL · BETA</div></aside>
      <main className="main-column"><Routes><Route path="/" element={<FeedPage user={user} profile={activeProfile} profiles={profilesWithBadges} stories={stories} posts={posts} onCreate={handleCreate} onStory={setShowCreate}/>} /><Route path="/explore" element={<ExplorePage posts={posts} profiles={profilesWithBadges} user={user} />} /><Route path="/music" element={<DistributionCatalog />} /><Route path="/distribution-admin" element={<DistributionAdmin />} /><Route path="/reels" element={<ReelsPage user={user} profile={activeProfile} profiles={profilesWithBadges} reels={reels} />} /><Route path="/reels/:reelId" element={<ReelsPage user={user} profile={activeProfile} profiles={profilesWithBadges} reels={reels} />} /><Route path="/saved" element={<SavedPage user={user} />} /><Route path="/reels/anime/:mediaType/:id/:season/:episode" element={<AnimeReelPlayer user={user} />} /><Route path="/anime" element={<AnimePage />} /><Route path="/inbox/*" element={<InboxPage user={user} profile={activeProfile} profiles={profilesWithBadges} />} /><Route path="/notifications" element={<NotificationsPage user={user}/>} /><Route path="/profile" element={<ProfilePage user={user} ownProfile={activeProfile} profiles={profilesWithBadges} saveProfile={saveProfile} posts={posts} reels={reels} onEdit={() => setEditProfileOpen(true)} />} /><Route path="/profile/:uid" element={<ProfilePage user={user} ownProfile={activeProfile} profiles={profilesWithBadges} saveProfile={saveProfile} posts={posts} reels={reels} onEdit={() => setEditProfileOpen(true)} />} /><Route path="/@:handle" element={<ProfilePage user={user} ownProfile={activeProfile} profiles={profilesWithBadges} saveProfile={saveProfile} posts={posts} reels={reels} onEdit={() => setEditProfileOpen(true)} />} /><Route path="*" element={<FeedPage user={user} profile={activeProfile} profiles={profilesWithBadges} stories={stories} posts={posts} onCreate={handleCreate} onStory={setShowCreate}/>} /></Routes></main>
      <aside className="right-rail"><section className="self-card"><div className="self-card-top"><Avatar src={activeProfile.avatar} mediaKey={activeProfile.avatarKey} name={activeProfile.displayName} size="lg"/><div><b>{activeProfile.displayName}</b><span>@{activeProfile.username}</span></div></div><div className="self-stats"><span><b>{posts.filter(p=>p.authorId===user.uid).length}</b> posts</span><span><b>—</b> followers</span><span><b>—</b> following</span></div><Link className="text-link" to={`/profile/@${encodeURIComponent(activeProfile.username || user.uid)}`}>View your profile <span>↗</span></Link></section><section className="suggestions"><div className="section-head"><h3>People to follow</h3><button onClick={()=>navigate('/explore')}>See all</button></div>{suggestions.length ? suggestions.map(p=><Suggestion key={p.uid} person={p} me={user.uid}/>) : <p className="muted tiny">Follow other fans to fill this space.</p>}</section><section className="quote-card"><div className="quote-glyph">“</div><p>Share what you love.<br/><em>Find your people.</em></p><span>THE MIDNIGHT PROMISE</span></section><footer className="site-footer">About · Guidelines · Privacy<br/>© 2026 Midnight Anime Social</footer></aside>
    </div>
    <nav className="mobile-tabs">{links.filter(({to})=>['/','/explore','/reels','/inbox'].includes(to)).map(({to,label,icon:Icon})=><NavLink key={to} to={to} end={to==='/'} className={({isActive})=>isActive?'mobile-active':''}><Icon size={20}/><span>{label==='Messages'?'Inbox':label}</span></NavLink>)}<button onClick={()=>navigate(`/profile/@${encodeURIComponent(activeProfile.username || user.uid)}`)}><Avatar src={activeProfile.avatar} mediaKey={activeProfile.avatarKey} name={activeProfile.displayName} size="xs"/></button></nav>
    {showCreate && <CreateModal user={user} profile={activeProfile} onClose={()=>setShowCreate(false)} initialStory={showCreate==='story'} />}{editProfileOpen && <ProfileEditor user={user} profile={activeProfile} onClose={() => setEditProfileOpen(false)} />}
  </div>
}
function Suggestion({ person, me }) {
  const [following, setFollowing] = useState(false)
  useEffect(() => onValue(ref(db, `follows/${me}/${person.uid}`), (snapshot) => setFollowing(Boolean(snapshot.val()))), [me, person.uid])
  async function toggle() {
    const next = !following
    const changes = {}
    changes[`follows/${me}/${person.uid}`] = next ? true : null
    changes[`followers/${person.uid}/${me}`] = next ? true : null
    await update(ref(db), changes)
    if (next) {
      const notice = push(ref(db, `notifications/${person.uid}`))
      await set(notice, { id: notice.key, fromId: me, fromName: 'A Midnight fan', text: 'started following you', createdAt: Date.now() })
    }
  }
  return <div className="suggestion"><Avatar src={person.avatar} mediaKey={person.avatarKey} name={person.displayName} size="sm"/><div className="suggestion-info"><b>{person.displayName}</b><span>@{person.username}</span></div><button className={`follow-button ${following?'following':''}`} onClick={toggle}>{following?'Following':'Follow'}</button></div>
}
function NotificationsPage({user}) { const [items,setItems]=useState([]);useEffect(()=>onValue(ref(db,`notifications/${user.uid}`),s=>setItems(Object.values(s.val()||{}).sort((a,b)=>b.createdAt-a.createdAt))),[user.uid]);return <section className="page-card"><PageHeading eyebrow="YOUR CORNER OF THE COMMUNITY" title="Notifications" sub="The little moments that bring us together."/><div className="notification-list">{items.length?items.map((n,i)=><div className="notification-row" key={n.id||i}><Avatar src={n.avatar} name={n.fromName} size="md"/><div><b>{n.text||'Someone shared a moment with you.'}</b><span>{new Date(n.createdAt||Date.now()).toLocaleString()}</span></div><span className="notif-dot"/></div>):<EmptyState icon={<Bell/>} title="All caught up" text="When someone follows, likes, or replies to you, it will show up here."/>}</div></section>}
function PageHeading({eyebrow,title,sub}) {return <div className="page-heading"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{sub&&<p className="muted">{sub}</p>}</div>}
function EmptyState({icon,title,text}) {return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p></div>}
function CreateModal({user,profile,onClose,initialStory=false}) {
  const [kind,setKind]=useState(initialStory?'story':'post')
  const [caption,setCaption]=useState('')
  const [file,setFile]=useState(null)
  const [preview,setPreview]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [progress,setProgress]=useState('')
  useEffect(()=>{if(!file){setPreview('');return}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url)},[file])
  async function submit(e){
    e.preventDefault()
    if(!file){setError('Choose a photo or video to share.');return}
    setBusy(true);setError('')
    try{
      const shouldMakePoster=kind==='post'&&file.type.startsWith('video/')
      const [key,poster]=await Promise.all([
        uploadPrivateMedia(file,user,setProgress),
        shouldMakePoster?createVideoThumbnail(file).catch(()=>null):Promise.resolve(null),
      ])
      let thumbnailKey=''
      if(poster){try{setProgress('Uploading the private share preview…');thumbnailKey=await uploadShareThumbnail(poster,user,setProgress)}catch(error){console.warn('Could not upload optional post preview image.',error)}}
      setProgress('Sharing with the community…')
      const path=kind==='story'?'stories':'posts'
      const node=push(ref(db,path))
      const common={id:node.key,authorId:user.uid,authorName:profile.displayName,username:profile.username,avatar:profile.avatar||'',avatarKey:profile.avatarKey||'',mediaKey:key,mediaUrl:'',mediaType:file.type.startsWith('video/')?'video':'image',...(thumbnailKey?{thumbnailKey}:{}),caption:caption.trim(),createdAt:Date.now(),visibility:'public'}
      await set(node,kind==='story'?{...common,expiresAt:Date.now()+24*60*60*1000}:{...common,likesCount:0,commentsCount:0})
      onClose()
    }catch(e){
      const details=`${e?.code||''} ${e?.message||''}`
      if(/PERMISSION_DENIED|permission.denied/i.test(details))setError(`Firebase denied this ${kind} write. Apply the reviewed database.rules.json to the mid-night-anime Realtime Database in Firebase Console, then retry. See README.md → Firebase setup and rules.`)
      else setError(e?.message||'Upload failed.')
    }finally{setBusy(false);setProgress('')}
  }
  const previewVideo=file?.type.startsWith('video/')
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><form className="create-modal" onSubmit={submit}>
    <div className="modal-head"><div><p className="eyebrow">MAKE A LITTLE MAGIC</p><h2>{kind==='story'?'Add to your story':'Create a post'}</h2></div><button type="button" className="icon-button" onClick={onClose}><X/></button></div>
    <div className="create-tabs"><button type="button" className={kind==='post'?'active':''} onClick={()=>setKind('post')}>Post</button><button type="button" className={kind==='story'?'active':''} onClick={()=>setKind('story')}>Story · 24h</button></div>
    {preview?<div className="upload-preview-wrap">{previewVideo?<InstagramVideo src={preview} autoPlay loop className="upload-preview-video" title="Upload preview"/>:<img src={preview} alt="Selected upload preview"/>}<label className="upload-replace">Change media<input type="file" accept="image/*,video/*" onChange={e=>setFile(e.target.files?.[0]||null)} hidden/></label></div>:<label className="upload-zone"><div className="upload-plus"><Plus/></div><b>Drop your moment here</b><span>Photo or video · choose a file to begin</span><i>Images and video supported</i><input type="file" accept="image/*,video/*" onChange={e=>setFile(e.target.files?.[0]||null)} hidden/></label>}
    <textarea className="caption-input" placeholder="What are you watching, feeling, or obsessing over?" value={caption} onChange={e=>setCaption(e.target.value)} maxLength={1200}/>{error&&<p className="error-text" role="alert">{error}</p>}{progress&&<p className="upload-progress">{progress}</p>}
    <div className="modal-foot"><span className="muted tiny">Shared with the Midnight community</span><button className="primary-button" disabled={busy}>{busy?'Sharing…':kind==='story'?'Share story':'Share post'}</button></div>
  </form></div>
}
export default function App(){return <Suspense fallback={<OpeningSplash />}><AppShell/></Suspense>}
