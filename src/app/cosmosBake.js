// app/cosmosBake.js — paints the space wallpaper's surfaces once, as cube maps (six square faces round a ball): the
// Milky Way and nebulae behind the stars, and each body's own colours (Jupiter's bands, the Earth's land, seas and
// clouds, the Moon's seas and craters …). The drawing program then only looks them up, so the graphics card has a
// small program to prepare instead of a very large one (that took over 20 seconds on an office laptop's first visit).
// Runs on a few background workers (cosmosBake.worker.js), a face each; a row at a time, so it can also be spread
// over short slices between frames when workers cannot start.

const PI = Math.PI

const mix = (a, b, t) => a + (b - a) * t
const smooth = (a, b, x) => {
  let t = (x - a) / (b - a)
  t = t < 0 ? 0 : t > 1 ? 1 : t
  return t * t * (3 - 2 * t)
}

// a random number 0..1 for a whole-number corner of the noise grid (integer mixing: several times faster than floats)
function hash13(ix, iy, iz) {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(iz, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function noise(x, y, z) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  let fx = x - ix
  let fy = y - iy
  let fz = z - iz
  fx = fx * fx * (3 - 2 * fx)
  fy = fy * fy * (3 - 2 * fy)
  fz = fz * fz * (3 - 2 * fz)
  const a = mix(mix(hash13(ix, iy, iz), hash13(ix + 1, iy, iz), fx),
    mix(hash13(ix, iy + 1, iz), hash13(ix + 1, iy + 1, iz), fx), fy)
  const b = mix(mix(hash13(ix, iy, iz + 1), hash13(ix + 1, iy, iz + 1), fx),
    mix(hash13(ix, iy + 1, iz + 1), hash13(ix + 1, iy + 1, iz + 1), fx), fy)
  return mix(a, b, fz)
}

function fbm(x, y, z) {
  let v = 0
  let a = 0.5
  for (let i = 0; i < 5; i++) {
    v += a * noise(x, y, z)
    x = x * 2.03 + 11.7
    y = y * 2.03 + 3.1
    z = z * 2.03 + 7.9
    a *= 0.5
  }
  return v
}

const ridge = (x, y, z) => 1 - Math.abs(noise(x, y, z) * 2 - 1)      // crater rims

// each painter: a point on the unit ball (y = north) → out[0..2] colour 0..1 (out[3..5]: extra layers)
function mixInto(out, r, g, b, t) {
  out[0] = mix(out[0], r, t)
  out[1] = mix(out[1], g, t)
  out[2] = mix(out[2], b, t)
}
function scale(out, k) {
  out[0] *= k
  out[1] *= k
  out[2] *= k
}

const MW = [0.27, 0.89, 0.37]          // the Milky Way's plane (normal) — the same as in the drawing program
const MWC = [0.80, -0.28, 0.53]        // towards the galaxy's bright centre
const SKY_RANGE = 0.4                  // the sky is stored as sqrt(colour / 0.4): fine steps in the dark parts

function sky(x, y, z, out) {
  out[0] = 0.004
  out[1] = 0.007
  out[2] = 0.018
  const n1 = fbm(x * 1.7 + 1.3, y * 1.7 + 4.1, z * 1.7 + 2.7)
  if (n1 > 0.40) {
    const n2 = fbm(x * 3.1 + 7.2, y * 3.1 + 1.9, z * 3.1 + 5.3)
    const t = smooth(0.35, 0.75, n2)
    const k = smooth(0.40, 0.85, n1) * 0.55
    out[0] += mix(0.02, 0.17, t) * k
    out[1] += mix(0.06, 0.05, t) * k
    out[2] += mix(0.20, 0.22, t) * k
  }
  const band = x * MW[0] + y * MW[1] + z * MW[2]
  const core = Math.exp(-band * band * 14)
  if (core > 0.002) {
    const glow = fbm(x * 4 + 3, y * 4 + 3, z * 4 + 3)
    const dust = smooth(0.45, 0.72, fbm(x * 7 + 9, y * 7 + 9, z * 7 + 9)) * Math.exp(-band * band * 55)
    const w = smooth(0.55, 1, x * MWC[0] + y * MWC[1] + z * MWC[2])
    const k = core * (0.06 + 0.20 * glow) * (1 - 0.8 * dust)
    out[0] += mix(0.30, 0.62, w) * k
    out[1] += mix(0.37, 0.50, w) * k
    out[2] += mix(0.58, 0.40, w) * k
  }
  for (let i = 0; i < 3; i++) out[i] = Math.sqrt(out[i] / SKY_RANGE)
}

const GRS = (() => { const l = Math.hypot(0.70, -0.38, 0.60); return [0.70 / l, -0.38 / l, 0.60 / l] })()

function jupiter(x, y, z, out) {
  const lat = y
  const t1 = fbm(x * 2, lat * 6, z * 2)
  const t2 = fbm(x * 5, lat * 22 + t1 * 2, z * 5)
  const warp = lat * 11 + 1.6 * Math.sin(lat * 4.3 + 0.7) + t1 * 1.2 + t2 * 0.6      // uneven band widths
  const zone = 0.5 + 0.5 * Math.sin(warp * PI)
  const bf = fbm(lat * 7, 1, 2)
  out[0] = mix(0.72, 0.78, bf)
  out[1] = mix(0.56, 0.58, bf)
  out[2] = mix(0.42, 0.40, bf)
  mixInto(out, 0.90, 0.85, 0.75, smooth(0.18, 0.82, zone))
  mixInto(out, 0.83, 0.74, 0.62, 0.18)                                                // softer contrast
  scale(out, 0.88 + 0.22 * fbm(x * 12, lat * 64 + t2 * 3, z * 12))                    // fine swirls
  mixInto(out, 0.55, 0.53, 0.52, smooth(0.62, 0.95, Math.abs(lat)) * 0.7)             // greyer poles
  const s = Math.hypot(x - GRS[0], (y - GRS[1]) * 2.4, z - GRS[2])                    // the Great Red Spot
  if (s < 0.17) {
    const k = 0.85 + 0.3 * fbm(x * 18 + s * 6, y * 18 + s * 6, z * 18 + s * 6)
    mixInto(out, 0.78 * k, 0.40 * k, 0.27 * k, smooth(0.17, 0.07, s))
  }
  mixInto(out, 0.93, 0.86, 0.76, smooth(0.025, 0, Math.abs(s - 0.18)) * 0.5)
}

function saturn(x, y, z, out) {
  const lat = y
  const t1 = fbm(x * 2, lat * 8, z * 2)
  const zone = 0.5 + 0.5 * Math.sin((lat * 12 + t1 * 0.6) * PI)
  out[0] = mix(0.79, 0.93, zone)
  out[1] = mix(0.68, 0.86, zone)
  out[2] = mix(0.48, 0.66, zone)
  scale(out, 0.93 + 0.10 * fbm(x * 10, lat * 50, z * 10))
  mixInto(out, 0.56, 0.62, 0.70, smooth(0.75, 0.98, lat) * 0.45)                     // the bluish north
}

function uranus(x, y, z, out) {
  const k = 0.97 + 0.05 * Math.sin(y * 14 + fbm(x * 3, y * 3, z * 3) * 0.8)
  out[0] = 0.60 * k
  out[1] = 0.83 * k
  out[2] = 0.87 * k
  mixInto(out, 0.78, 0.92, 0.93, smooth(0.45, 1, y) * 0.4)                            // its bright pole
}

function mars(x, y, z, out) {
  const a = fbm(x * 3, y * 3, z * 3)
  out[0] = mix(0.55, 0.80, a)
  out[1] = mix(0.25, 0.47, a)
  out[2] = mix(0.13, 0.28, a)
  mixInto(out, 0.30, 0.17, 0.12, smooth(0.48, 0.62, fbm(x * 1.6 + 4, y * 1.6 + 1, z * 1.6 + 2)) * 0.65)   // dark lands
  scale(out, 0.85 + 0.30 * fbm(x * 9 + 2, y * 9 + 2, z * 9 + 2))
  scale(out, 0.93 + 0.12 * smooth(0.86, 1, ridge(x * 22, y * 22, z * 22)))           // craters
  mixInto(out, 0.93, 0.92, 0.95, smooth(0.93, 0.965, y) * 0.9)                        // the ice cap
}

function moon(x, y, z, out) {
  const t = smooth(0.40, 0.62, fbm(x * 2.2 + 5, y * 2.2 + 5, z * 2.2 + 5))           // the dark seas
  out[0] = mix(0.33, 0.64, t)
  out[1] = mix(0.32, 0.63, t)
  out[2] = mix(0.31, 0.61, t)
  scale(out, 0.90 + 0.15 * smooth(0.80, 1, ridge(x * 16, y * 16, z * 16))
    + 0.08 * smooth(0.85, 1, ridge(x * 40, y * 40, z * 40)))
}

// the Earth: oceans, land (forest, desert, rock), ice and clouds; extra layers: sea, cloud, where the towns are
function earth(x, y, z, out) {
  const h = fbm(x * 1.8 + 3.1, y * 1.8 + 7.7, z * 1.8 + 1.3) + 0.35 * fbm(x * 5 + 1, y * 5 + 1, z * 5 + 1)
  const land = smooth(0.64, 0.665, h)
  const lat = Math.abs(y)
  const w = smooth(0.52, 0.64, h)
  out[0] = mix(0.015, 0.03, w)
  out[1] = mix(0.06, 0.17, w)
  out[2] = mix(0.18, 0.33, w)
  let towns = 0
  if (land > 0) {
    const dry = fbm(x * 4 + 9, y * 4 + 9, z * 4 + 9) + Math.exp(-(((lat - 0.42) * 4.5) ** 2)) * 0.35
    const d = smooth(0.55, 0.78, dry)
    let gr = mix(0.12, 0.64, d)
    let gg = mix(0.25, 0.53, d)
    let gb = mix(0.09, 0.34, d)
    const rock = smooth(0.62, 0.72, fbm(x * 9, y * 9, z * 9)) * 0.4
    gr = mix(gr, 0.40, rock)
    gg = mix(gg, 0.34, rock)
    gb = mix(gb, 0.27, rock)
    mixInto(out, gr, gg, gb, land)
    towns = smooth(0.55, 0.75, fbm(x * 7, y * 7, z * 7))
  }
  if (lat > 0.72) mixInto(out, 0.92, 0.94, 0.97, smooth(0.80, 0.86, lat + 0.06 * fbm(x * 6, y * 6, z * 6)))   // ice
  const swirl = fbm(x * 2.4, y * 2.4, z * 2.4) * 2
  const cloud = smooth(0.50, 0.74, fbm(x * 3 + swirl, y * 5 + swirl, z * 3 + swirl)) * 0.9
  mixInto(out, 0.95, 0.96, 0.98, cloud)
  out[3] = 1 - land
  out[4] = cloud
  out[5] = towns
}

function sun(x, y, z, out) {                       // its granulation; the drawing program adds the heat and the limb
  const g = fbm(x * 22, y * 22, z * 22)
  out[0] = g
  out[1] = g
  out[2] = g
}

const PAINTERS = { sky, jupiter, saturn, uranus, mars, moon, earth, sun }
export const SURFACES = Object.keys(PAINTERS)

const byte = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0)

/**
 * Paints one face of a cube map (faces in WebGL's order: +X, −X, +Y, −Y, +Z, −Z), size × size RGBA, a row at a time
 * (yields after each row). Returns { data, extra } — extra: the Earth's sea / cloud / towns layers, else null.
 */
export function* bakeFace(name, size, f) {
  const paint = PAINTERS[name]
  const data = new Uint8Array(size * size * 4)
  const extra = name === 'earth' ? new Uint8Array(size * size * 4) : null
  const out = [0, 0, 0, 0, 0, 0]
  for (let j = 0; j < size; j++) {
    const tc = ((j + 0.5) / size) * 2 - 1
    for (let i = 0; i < size; i++) {
      const sc = ((i + 0.5) / size) * 2 - 1
      let x
      let y
      let z
      if (f === 0) { x = 1; y = -tc; z = -sc }
      else if (f === 1) { x = -1; y = -tc; z = sc }
      else if (f === 2) { x = sc; y = 1; z = tc }
      else if (f === 3) { x = sc; y = -1; z = -tc }
      else if (f === 4) { x = sc; y = -tc; z = 1 }
      else { x = -sc; y = -tc; z = -1 }
      const l = 1 / Math.sqrt(x * x + y * y + z * z)
      paint(x * l, y * l, z * l, out)
      const k = (j * size + i) * 4
      data[k] = byte(out[0])
      data[k + 1] = byte(out[1])
      data[k + 2] = byte(out[2])
      data[k + 3] = 255
      if (extra) {
        extra[k] = byte(out[3])
        extra[k + 1] = byte(out[4])
        extra[k + 2] = byte(out[5])
        extra[k + 3] = 255
      }
    }
    yield
  }
  return { data, extra }
}

/** Paints a whole face at once (in a worker). */
export function bakeFaceNow(name, size, f) {
  const steps = bakeFace(name, size, f)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}
