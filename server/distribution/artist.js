export function normalizeArtistHandle(value) {
  const handle = String(value || '').trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 32).replace(/^@+/, '').toLowerCase()
  if (handle && !/^[a-z0-9](?:[a-z0-9._]{1,28}[a-z0-9])$/.test(handle)) {
    throw Object.assign(new Error('Enter a valid existing artist @handle (3–30 letters, numbers, dots or underscores).'), { statusCode: 400 })
  }
  return handle
}
