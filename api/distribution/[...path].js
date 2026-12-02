import { respond } from '../_distribution.js'
import admin from '../../server/distribution/admin.js'
import assets from '../../server/distribution/assets.js'
import catalog from '../../server/distribution/catalog.js'
import intake from '../../server/distribution/intake.js'
import playlists from '../../server/distribution/playlists.js'
import source from '../../server/distribution/source.js'
import status from '../../server/distribution/status.js'
import validation from '../../server/distribution/validation.js'

const handlers = { admin, assets, catalog, intake, playlists, source, status, validation }

function routeSegments(req) {
  const route = req.query?.path
  if (Array.isArray(route)) return route.map(String)
  if (typeof route === 'string' && route) return route.split('/').filter(Boolean)
  const pathname = new URL(req.url || '/', 'https://midnightsocial.bond').pathname
  return pathname.replace(/^\/api\/distribution\/?/, '').split('/').filter(Boolean)
}

export default async function handler(req, res) {
  const segments = routeSegments(req)
  if (segments.length !== 1 || !Object.hasOwn(handlers, segments[0])) {
    return respond(res, 404, { error: 'Distribution route not found.' })
  }
  return handlers[segments[0]](req, res)
}
