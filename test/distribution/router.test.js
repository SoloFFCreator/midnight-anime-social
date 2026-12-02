import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../../api/distribution/[...path].js'

function response() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(key, value) { this.headers[key] = value },
    status(code) { this.statusCode = code; return this },
    json(value) { this.body = value; return this },
  }
}

test('dispatches a distribution subroute through the catch-all function', async () => {
  const res = response()
  await handler({ method: 'PUT', query: { path: ['intake'] }, url: '/api/distribution/intake', headers: {} }, res)
  assert.equal(res.statusCode, 405)
  assert.deepEqual(res.body, { error: 'Method not allowed.' })
})

test('rejects unknown or nested distribution paths', async () => {
  for (const path of [['not-a-route'], ['admin', 'nested']]) {
    const res = response()
    await handler({ method: 'GET', query: { path }, url: '/api/distribution/unknown', headers: {} }, res)
    assert.equal(res.statusCode, 404)
    assert.deepEqual(res.body, { error: 'Distribution route not found.' })
  }
})

test('falls back to the request URL path when the route parameter is absent', async () => {
  const res = response()
  await handler({ method: 'PUT', query: {}, url: '/api/distribution/assets', headers: {} }, res)
  assert.equal(res.statusCode, 405)
  assert.deepEqual(res.body, { error: 'Method not allowed.' })
})
