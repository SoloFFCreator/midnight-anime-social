const FRAME_MS = 500
const MAX_SAMPLE_SECONDS = 12
const FFT_SIZE = 4096

function normalize(vector) {
  const sum = Math.sqrt(vector.reduce((total, value) => total + value * value, 0)) || 1
  return vector.map((value) => value / sum)
}

function chroma(spectrum, sampleRate) {
  const bins = new Array(12).fill(0)
  const binHz = sampleRate / FFT_SIZE
  for (let i = 2; i < spectrum.length; i += 1) {
    const hz = i * binHz
    if (hz < 55 || hz > 5000) continue
    const midi = 69 + 12 * Math.log2(hz / 440)
    const note = ((Math.round(midi) % 12) + 12) % 12
    const magnitude = spectrum[i] > 0 ? spectrum[i] : 10 ** (spectrum[i] / 20)
    bins[note] += magnitude ** 2
  }
  return normalize(bins.map((value) => Math.sqrt(value)))
}

function averageSimilarity(a, b) {
  let dot = 0
  for (let i = 0; i < 12; i += 1) dot += a[i] * b[i]
  return dot
}

function sequenceSimilarity(sample, candidate) {
  if (sample.length < 5 || candidate.length < 5) return 0
  let best = 0
  for (let sourceOffset = 0; sourceOffset <= sample.length - 5; sourceOffset += 2) {
    for (let offset = 0; offset <= candidate.length - 5; offset += 1) {
      let score = 0
      for (let i = 0; i < 5; i += 1) score += averageSimilarity(sample[sourceOffset + i], candidate[offset + i])
      best = Math.max(best, score / 5)
    }
  }
  return best
}

async function sampleVideoAudio(file) {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) throw new Error('Audio matching is not supported by this browser.')
  const context = new AudioContextClass()
  try {
    video.playsInline = true
    video.muted = false
    const source = context.createMediaElementSource(video)
    const analyser = context.createAnalyser()
    analyser.fftSize = FFT_SIZE
    analyser.smoothingTimeConstant = 0
    const silent = context.createGain()
    silent.gain.value = 0
    source.connect(analyser)
    analyser.connect(silent)
    silent.connect(context.destination)
    video.src = url
    const metadataReady = new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve
      video.onerror = () => reject(new Error('Could not read audio from this video.'))
    })
    const resume = context.resume().catch(() => {})
    video.load()
    // Invoke play in the Share button's gesture before awaiting metadata; the audio is routed only to a zero-gain node.
    const playback = video.play()
    await metadataReady
    await resume
    await playback
    if (!Number.isFinite(video.duration) || video.duration < 3) throw new Error('This video is too short to identify a song.')
    const bins = new Float32Array(analyser.frequencyBinCount)
    const sequence = []
    const started = performance.now()
    let nextFrame = started
    while (video.currentTime < Math.min(video.duration, MAX_SAMPLE_SECONDS) && sequence.length < 24) {
      const now = performance.now()
      if (now >= nextFrame) {
        analyser.getFloatFrequencyData(bins)
        sequence.push(chroma(bins, context.sampleRate))
        nextFrame += FRAME_MS
      }
      await new Promise((resolve) => window.setTimeout(resolve, 35))
    }
    video.pause()
    if (sequence.length < 5 || sequence.every((frame) => frame.every((x) => x === 0))) throw new Error('No usable audio track was detected in this video.')
    return sequence
  } finally {
    video.pause()
    video.removeAttribute('src')
    URL.revokeObjectURL(url)
    await context.close().catch(() => {})
  }
}

async function sampleTrack(url) {
  const response = await fetch(url, { mode: 'cors', cache: 'force-cache' })
  if (!response.ok) throw new Error('Track audio is not reachable for matching.')
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  const context = new AudioContextClass()
  try {
    const buffer = await context.decodeAudioData(await response.arrayBuffer())
    const channel = buffer.getChannelData(0)
    const sequence = []
    const frameSamples = Math.floor(buffer.sampleRate * FRAME_MS / 1000)
    const bins = new Float32Array(FFT_SIZE / 2)
    const fft = createRadix2Fft(FFT_SIZE)
    for (let start = 0; start + FFT_SIZE < channel.length && sequence.length < 300; start += frameSamples) {
      const frame = new Float32Array(FFT_SIZE)
      for (let i = 0; i < FFT_SIZE; i += 1) {
        const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FFT_SIZE - 1))
        frame[i] = channel[start + i] * window
      }
      fft(frame, bins)
      sequence.push(chroma(bins, buffer.sampleRate))
    }
    return sequence
  } finally { await context.close().catch(() => {}) }
}

function createRadix2Fft(size) {
  const real = new Float32Array(size)
  const imag = new Float32Array(size)
  const reverse = new Uint32Array(size)
  const bits = Math.log2(size)
  for (let i = 0; i < size; i += 1) {
    let value = i
    let reversed = 0
    for (let j = 0; j < bits; j += 1) { reversed = (reversed << 1) | (value & 1); value >>>= 1 }
    reverse[i] = reversed
  }
  return (input, output) => {
    for (let i = 0; i < size; i += 1) { real[reverse[i]] = input[i]; imag[reverse[i]] = 0 }
    for (let length = 2; length <= size; length <<= 1) {
      const half = length >>> 1
      const angle = -2 * Math.PI / length
      for (let start = 0; start < size; start += length) {
        for (let j = 0; j < half; j += 1) {
          const wr = Math.cos(angle * j)
          const wi = Math.sin(angle * j)
          const even = start + j
          const odd = even + half
          const tr = wr * real[odd] - wi * imag[odd]
          const ti = wr * imag[odd] + wi * real[odd]
          real[odd] = real[even] - tr
          imag[odd] = imag[even] - ti
          real[even] += tr
          imag[even] += ti
        }
      }
    }
    for (let i = 0; i < output.length; i += 1) output[i] = 20 * Math.log10(Math.hypot(real[i], imag[i]) / size + 1e-8)
  }
}

export async function findCatalogAudioMatch(videoFile, tracks, onProgress = () => {}, refreshTracks = null) {
  const sample = await sampleVideoAudio(videoFile)
  if (refreshTracks) { try { const latest = await refreshTracks(); if (Array.isArray(latest) && latest.length) tracks = latest } catch { /* use the already loaded signed track URLs if refresh is unavailable */ } }
  const matches = []
  for (let i = 0; i < tracks.length; i += 1) {
    const track = tracks[i]
    if (!track?.url) continue
    onProgress({ current: i + 1, total: tracks.length, title: track.title || 'catalog track' })
    try {
      const score = sequenceSimilarity(sample, await sampleTrack(track.url))
      matches.push({ track, score })
    } catch { /* CORS, codec, or expired URL: safely skip and preserve original audio. */ }
  }
  matches.sort((a, b) => b.score - a.score)
  const best = matches[0]
  const runnerUp = matches[1]
  if (!best || best.score < 0.84 || (runnerUp && best.score - runnerUp.score < 0.045)) return null
  return { ...best, confidence: best.score }
}
