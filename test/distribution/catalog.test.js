import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCatalogTrackFilter } from '../../server/distribution/catalog.js'
import { normalizeArtistHandle } from '../../server/distribution/artist.js'

test('catalog listing accepts no track filter', () => {
  assert.deepEqual(parseCatalogTrackFilter({}), { releaseId: '', trackId: '' })
})

test('track playback requires a stable release and track ID pair', () => {
  assert.deepEqual(parseCatalogTrackFilter({ releaseId: 'release_1', trackId: 'asset-2' }), { releaseId: 'release_1', trackId: 'asset-2' })
  assert.throws(() => parseCatalogTrackFilter({ releaseId: 'release_1' }), (error) => error.statusCode === 400)
  assert.throws(() => parseCatalogTrackFilter({ trackId: 'asset-2' }), (error) => error.statusCode === 400)
})

test('track playback rejects malformed identifiers before lookup', () => {
  assert.throws(() => parseCatalogTrackFilter({ releaseId: '../secret', trackId: 'asset-2' }), (error) => error.statusCode === 400)
  assert.throws(() => parseCatalogTrackFilter({ releaseId: 'release_1', trackId: 'https://example.com' }), (error) => error.statusCode === 400)
})

test('artist account handles normalize an optional @ and match profile handle rules', () => {
  assert.equal(normalizeArtistHandle('@Night_Artist.7'), 'night_artist.7')
  assert.equal(normalizeArtistHandle(''), '')
  assert.throws(() => normalizeArtistHandle('@ab'), (error) => error.statusCode === 400)
  assert.throws(() => normalizeArtistHandle('@not a handle'), (error) => error.statusCode === 400)
})
