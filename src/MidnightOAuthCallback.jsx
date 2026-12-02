import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { signInWithCustomToken } from 'firebase/auth'
import { auth } from './firebase'
import { BrandMark } from './ui.jsx'

const FLOW_KEY = 'midnight-anime-oauth-flow'

export default function MidnightOAuthCallback() {
  const navigate = useNavigate()
  const signInPromise = useRef(null)
  const [message, setMessage] = useState('Verifying your Midnight Anime account…')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function finishSignIn() {
      const params = new URLSearchParams(window.location.search)
      window.history.replaceState(null, '', window.location.pathname)
      for (const key of ['code', 'state', 'error']) {
        if (params.getAll(key).length > 1) throw new Error('The sign-in response is malformed. Start again from the login screen.')
      }
      const code = params.get('code') || ''
      const returnedState = params.get('state') || ''
      const providerError = params.get('error') || ''

      if (code.length > 264 || returnedState.length > 128 || providerError.length > 128) {
        throw new Error('The sign-in response is malformed. Start again from the login screen.')
      }

      let flow = null
      try { flow = JSON.parse(sessionStorage.getItem(FLOW_KEY) || 'null') } catch { /* invalid local flow state is rejected below */ }
      try { sessionStorage.removeItem(FLOW_KEY) } catch { /* callback still validates the in-memory copy */ }

      if (!flow?.state || !flow?.codeVerifier || !returnedState || flow.state !== returnedState) {
        throw new Error('This sign-in response did not match the request. Start again from the login screen.')
      }
      if (providerError) {
        throw new Error(providerError === 'access_denied' ? 'You declined Midnight Anime sign-in.' : 'Midnight Anime could not approve this sign-in.')
      }
      if (!code) throw new Error('Midnight Anime did not return a sign-in code. Please try again.')

      const response = await fetch('/api/midnight-oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ code, codeVerifier: flow.codeVerifier }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || typeof result?.firebaseCustomToken !== 'string') {
        throw new Error(result?.error || 'Midnight Anime sign-in could not be completed. Please try again.')
      }

      await signInWithCustomToken(auth, result.firebaseCustomToken)
    }

    if (!signInPromise.current) signInPromise.current = finishSignIn()
    signInPromise.current.catch((failure) => {
      if (!active) return
      setError(failure?.message || 'Midnight Anime sign-in failed. Please try again.')
      setMessage('Your account was not signed in.')
    })
    signInPromise.current.then(() => {
      if (active) navigate('/', { replace: true })
    }).catch(() => {})
    return () => { active = false }
  }, [navigate])

  return <main className="auth-screen">
    <section className="auth-card-shell">
      <div className="auth-header"><BrandMark/><span className="auth-header-note">Secure account sign-in</span></div>
      <div className="auth-card">
        <p className="auth-kicker">MIDNIGHT ANIME IDENTITY</p>
        <h1>{error ? 'Sign-in paused' : 'Connecting your account'}</h1>
        <p className="auth-intro" role={error ? 'alert' : 'status'}>{error || message}</p>
        {error && <button type="button" className="auth-submit" onClick={() => navigate('/login', { replace: true })}>Return to login</button>}
        <p className="auth-terms">Your Midnight Anime password is never shared with this app.</p>
      </div>
    </section>
  </main>
}
