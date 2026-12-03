// app/cosmos.js — the live space wallpaper behind the sign-in page: the view from a ship turning slowly in deep space
// on a voyage past the Sun, Earth and its Moon, Mars, Jupiter, Saturn and Uranus (25 s each, then round again), with
// thousands of twinkling stars, the Milky Way and its dust lanes, faint nebulae and now and then a comet.
//
// Drawn by the graphics card (WebGL); no pictures are downloaded and nothing comes from outside the app, so the
// security policy stays as it is. The surfaces (the Milky Way and nebulae, each body's own colours) are painted once,
// in the background, by cosmosBake.js; the drawing program only looks them up and adds the light, the stars, the rings,
// the glow and the comet — a small program the graphics card prepares quickly. The voyage (where each body is, how it
// turns, the ship's turn, the comet) is worked out here each frame.
// The view leans with the mouse, a finger, or the tablet itself, and nearby planets shift more than the far stars.
// Kind to the device: the page never waits for it (it fades in when ready), the picture size adapts to how fast the
// device draws, tablets draw 30 frames a second, it stops while the tab is hidden, and "reduce motion" gets one still
// picture. Without a usable graphics chip the page keeps its plain dark sky.
import { bakeFace } from './cosmosBake'

const FOCAL = 1.7

const VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uTime;
uniform mat3 uRoll;        // camera -> ship (a sway: the bodies keep to their paths)
uniform mat3 uYaw;         // ship -> space (the ship turning: the stars wheel slowly)
uniform vec3 uOrigin;      // where the eye is (it moves with the lean: near things shift more than the stars)
uniform vec4 uBody;        // ship-space centre, radius (radius 0: nothing passing)
uniform vec4 uLook;        // x: which body, y: fade
uniform mat3 uSpin;        // ship -> the body's own frame (axis tilt and turning)
uniform vec3 uAxis;        // its north pole, ship space (for rings)
uniform vec4 uMoon;        // Earth's Moon: centre, radius (0: none)
uniform vec3 uSun;         // towards the sun, ship space
uniform vec3 uAir;         // the colour of the body's air (the glow at its edge)
uniform vec4 uShade;       // x: how soft its line into night, y: air on the disc, z: halo strength, w: halo width
uniform vec4 uComet;       // head (screen units), direction of travel
uniform vec2 uCometLife;   // brightness 0..1, tail length
uniform vec2 uTilt;        // the lean of the view
uniform samplerCube uSky;      // the Milky Way and nebulae, stored as sqrt(colour / 0.4)
uniform samplerCube uSurf;     // the passing body's own colours
uniform samplerCube uSurf2;    // the Earth's sea, cloud and towns
uniform samplerCube uMoonMap;  // the Moon's colours

const float FOCAL = ${FOCAL.toFixed(2)};
const vec3 MW = vec3(0.27, 0.89, 0.37);       // the Milky Way's plane (normal), as painted

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float hash11(float p) { return fract(sin(p * 127.1 + 311.7) * 43758.5453); }
float noise1(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(hash11(i), hash11(i + 1.0), f * f * (3.0 - 2.0 * f));
}

// ── the sky ─────────────────────────────────────────────────────────────────────────────────────────────────────────
vec3 stars(vec3 rd, float px, float scale, float density, float size, float bright) {
  vec3 cell = floor(rd * scale);
  vec3 h = hash33(cell);
  if (h.x > density) return vec3(0.0);
  vec3 c = normalize(cell + 0.3 + 0.4 * hash33(cell + 17.0));
  float d = length(rd - c) / px;
  float b = bright * (0.25 + 0.75 * h.y * h.y * h.y);
  float tw = 0.82 + 0.18 * sin(uTime * (0.6 + 2.4 * h.z) + h.y * 61.0);
  float core = exp(-d * d / (size * size));
  float halo = exp(-d / (size * 3.0)) * 0.05 * smoothstep(0.6, 0.95, h.y) * step(1.5, bright);
  vec3 tint = mix(vec3(0.66, 0.78, 1.0), vec3(1.0, 0.84, 0.66), h.z);
  return mix(tint, vec3(1.0), 0.4) * b * tw * (core + halo);
}

vec3 space(vec3 rd, float px) {
  vec3 s = textureCube(uSky, rd).rgb;
  vec3 col = s * s * 0.4;
  float band = dot(rd, MW);
  float core = exp(-band * band * 14.0);
  col += stars(rd, px, 330.0, 0.09, 0.55, 0.45) * (1.0 + 2.0 * core);
  col += stars(rd, px, 160.0, 0.06, 0.75, 0.95) * (1.0 + 1.0 * core);
  col += stars(rd, px, 64.0, 0.045, 1.1, 2.6);
  return col;
}

// light on a surface: the day side, a soft line into night, the glow of its air at the edge, a little starlight
vec3 light(vec3 albedo, vec3 n, vec3 rd, float soft, vec3 air, float airAmt) {
  float ndl = dot(n, uSun);
  float mu = clamp(dot(n, -rd), 0.0, 1.0);
  float day = clamp(ndl * soft + 0.06, 0.0, 1.0);
  vec3 c = albedo * day * 1.35 * (0.7 + 0.3 * pow(mu, 0.4)) + albedo * 0.025;
  float rim = pow(1.0 - mu, 2.6);
  return c + air * rim * clamp(ndl + 0.3, 0.0, 1.0) * airAmt;
}

// where a ray from o meets a sphere: t (or -1), plus the closest pass and how far along it is (for the soft edge).
// A ray that misses gets t at its closest pass, so a surface direction is still defined there.
float hitSphere(vec3 o, vec3 rd, vec3 c, float r, out float dist, out float along) {
  vec3 oc = c - o;
  along = dot(rd, oc);
  float d2 = dot(oc, oc) - along * along;
  dist = sqrt(max(d2, 0.0));
  if (along <= 0.0) return -1.0;
  return along - sqrt(max(r * r - d2, 0.0));
}

// rings round the body's equator: inner/outer edge (in radii), how dense, the colour; lit, in the body's shadow
vec4 rings(vec3 o, vec3 rd, vec3 c, float r, float kind, out float tr) {
  tr = -1.0;
  float den = dot(rd, uAxis);
  if (abs(den) < 0.0001) return vec4(0.0);
  tr = dot(c - o, uAxis) / den;
  if (tr <= 0.0) return vec4(0.0);
  vec3 p = o + rd * tr;
  float x = length(p - c) / r;
  float a = 0.0;
  vec3 col = vec3(0.0);
  if (kind < 1.5) {                                        // Saturn: the C, B and A rings, the Cassini division
    if (x < 1.23 || x > 2.27) return vec4(0.0);
    float b = 0.55 + 0.45 * noise1(x * 34.0);
    b *= 0.62 + 0.38 * noise1(x * 150.0 + 7.0);
    b *= mix(0.35, 1.0, smoothstep(1.50, 1.56, x));        // the faint inner C ring
    b *= smoothstep(1.23, 1.30, x) * smoothstep(2.27, 2.10, x);
    b *= smoothstep(0.012, 0.035, abs(x - 1.95));          // Cassini division
    b *= smoothstep(0.004, 0.010, abs(x - 2.16));          // Encke gap
    a = b * 0.88;
    col = mix(vec3(0.97, 0.90, 0.74), vec3(0.76, 0.68, 0.55), noise1(x * 60.0 + 3.0));
  } else {                                                 // Uranus: a few thin, dark rings
    if (x < 1.55 || x > 2.05) return vec4(0.0);
    float lines = smoothstep(0.85, 1.0, noise1(x * 90.0 + 1.0)) + smoothstep(0.006, 0.0, abs(x - 2.0));
    a = clamp(lines, 0.0, 1.0) * 0.45;
    col = vec3(0.55, 0.62, 0.66);
  }
  vec3 toC = c - p;
  float s = dot(toC, uSun);
  float shade = (s > 0.0 && length(toC - uSun * s) < r) ? 0.12 : 1.0;
  col *= (0.35 + 0.65 * abs(dot(uAxis, uSun))) * shade * 1.1;
  return vec4(col, a);
}

// the passing body along a ray: its colour and how much of the pixel it covers (w), and how far away (t).
// Its painted colours are looked up before anything else, so the graphics card picks the right detail everywhere.
vec4 body(vec3 o, vec3 rd, vec3 c, float r, float kind, float px, out float t) {
  float dist;
  float along;
  t = hitSphere(o, rd, c, r, dist, along);
  vec3 p = o + rd * t;
  vec3 n = normalize(p - c);
  vec3 q = uSpin * n;
  vec3 surf = textureCube(uSurf, q).rgb;
  vec3 more = textureCube(uSurf2, q).rgb;
  float cover = along > 0.0 ? clamp((r - dist) / (px * along) + 0.5, 0.0, 1.0) : 0.0;
  vec3 col;
  if (kind > 4.5) {                                          // the Sun: a glowing surface, darker towards its edge
    float mu = clamp(dot(n, -rd), 0.0, 1.0);
    vec3 hot = mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.93, 0.78), pow(mu, 0.55));
    col = hot * (0.78 + 0.44 * surf.r) * (0.35 + 0.65 * pow(mu, 0.5)) * 1.9;
  } else {
    col = light(surf, n, rd, uShade.x, uAir, uShade.y);
    if (kind > 0.5 && kind < 1.5) {                          // Saturn: the rings' shadow across the planet
      float den = dot(uSun, uAxis);
      if (abs(den) > 0.0001) {
        float ts = dot(c - p, uAxis) / den;
        float x = length(p + uSun * ts - c) / r;
        if (ts > 0.0 && x > 1.3 && x < 2.25) col *= 1.0 - 0.6 * smoothstep(0.012, 0.035, abs(x - 1.95));
      }
    }
    if (kind > 3.5) {                                        // the Earth: sunlight off the sea, towns at night
      float sea = more.r;
      float cloud = more.g;
      float ndl = dot(n, uSun);
      vec3 refl = reflect(-uSun, n);
      col += vec3(1.0, 0.95, 0.85) * pow(max(dot(refl, -rd), 0.0), 60.0) * sea * (1.0 - cloud) * 0.9 * step(0.0, ndl);
      float night = smoothstep(0.05, -0.15, ndl);
      float town = smoothstep(0.72, 0.95, hash13(floor(q * 260.0))) * more.b;
      col += vec3(1.0, 0.68, 0.32) * town * (1.0 - sea) * (1.0 - cloud) * night * 0.9;
    }
  }
  return vec4(col, cover);
}

// the Moon: no air, a sharp line into night
vec4 moonDisc(vec3 o, vec3 rd, float px, out float t) {
  float dist;
  float along;
  t = hitSphere(o, rd, uMoon.xyz, uMoon.w, dist, along);
  vec3 n = normalize(o + rd * t - uMoon.xyz);
  vec3 surf = textureCube(uMoonMap, uSpin * n).rgb;
  float cover = along > 0.0 ? clamp((uMoon.w - dist) / (px * along) + 0.5, 0.0, 1.0) : 0.0;
  return vec4(light(surf, n, rd, 3.0, vec3(0.0), 0.0), cover);
}

vec3 passing(vec3 rd, vec3 col, float px) {
  float r = uBody.w;
  if (r <= 0.0) return col;
  vec3 o = uOrigin;
  vec3 c = uBody.xyz;
  float kind = uLook.x;
  float fade = uLook.y;
  float tb;
  vec4 b = body(o, rd, c, r, kind, px, tb);
  float tm = -1.0;
  vec4 m = vec4(0.0);
  if (uMoon.w > 0.0) m = moonDisc(o, rd, px, tm);
  float dist;
  float along;
  hitSphere(o, rd, c, r, dist, along);
  if (along <= 0.0) return col;
  vec3 toward = normalize(o + rd * along - c);
  if (kind > 4.5) {                                          // the Sun's corona and glare light up the sky round it
    float e = max(dist - r, 0.0) / r;
    float ang = atan(toward.y, toward.x);
    float rays = 0.75 + 0.25 * (0.5 + 0.25 * sin(ang * 7.0 + uTime * 0.05) + 0.25 * sin(ang * 13.0 - uTime * 0.03 + 1.7));
    col += (vec3(1.0, 0.62, 0.28) * exp(-e * 5.0) * 0.85 * rays + vec3(1.0, 0.55, 0.30) * exp(-e * 1.6) * 0.10) * fade;
  } else {                                                   // the thin glow of air just outside the edge, sunlit side
    float halo = exp(-max(dist - r, 0.0) / (r * uShade.w)) * step(r, dist);
    col += uAir * uShade.z * halo * clamp(dot(toward, uSun) + 0.25, 0.0, 1.0) * 0.9 * fade;
  }
  float tr = -1.0;
  vec4 ring = vec4(0.0);
  if (kind > 0.5 && kind < 2.5) ring = rings(o, rd, c, r, kind, tr);
  ring.a *= fade;
  bool ringFront = ring.a > 0.0 && (b.a <= 0.0 || tr < tb);
  if (ring.a > 0.0 && !ringFront) col = mix(col, ring.rgb, ring.a);
  if (m.a > 0.0 && b.a > 0.0 && tm < tb) {                   // the Moon in front of the Earth
    col = mix(col, b.rgb, b.a * fade);
    col = mix(col, m.rgb, m.a * fade);
  } else {
    if (m.a > 0.0) col = mix(col, m.rgb, m.a * fade);
    if (b.a > 0.0) col = mix(col, b.rgb, b.a * fade);
  }
  if (ringFront) col = mix(col, ring.rgb, ring.a);
  return col;
}

vec3 comet(vec2 uv) {
  if (uCometLife.x <= 0.0) return vec3(0.0);
  vec2 dir = uComet.zw;
  vec2 rel = uv - uComet.xy;
  float along = -dot(rel, dir);
  float across = dot(rel, vec2(-dir.y, dir.x));
  float len = uCometLife.y;
  float tail = 0.0;
  if (along > 0.0 && along < len) {
    float w = 0.0022 + along * 0.02;
    float k = 1.0 - along / len;
    tail = exp(-across * across / (w * w)) * k * k * 0.5;
    tail += exp(-across * across / (w * w * 0.08)) * k * 0.25;
  }
  float r = length(rel);
  float head = exp(-r / 0.0035) * 1.6 + exp(-r / 0.02) * 0.22;
  return (vec3(0.68, 0.84, 1.0) * tail + vec3(0.92, 0.96, 1.0) * head) * uCometLife.x;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y);
  float px = 2.0 / (uRes.y * FOCAL);
  vec3 rc = normalize(vec3(uv + uTilt, FOCAL));
  vec3 rl = uRoll * rc;
  vec3 col = space(uYaw * rl, px);
  col = passing(rl, col, px);
  col += comet(uv);
  vec2 v = uv * vec2(0.5, 0.72);
  col *= 1.0 - 0.32 * dot(v, v);
  col = 1.0 - exp(-col * 1.35);
  col = pow(col, vec3(0.94));
  col += (hash13(vec3(gl_FragCoord.xy, uTime * 7.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`

// ── the voyage: worked out here each frame ──────────────────────────────────────────────────────────────────────────
//  kind 0 Jupiter · 1 Saturn · 2 Uranus · 3 Mars · 4 Earth (with the Moon) · 5 the Sun
//  x / y: the way it slides out as it comes near — over the top, behind the sign-in card, under the middle: never
//  across the headline. tilt: its axis (Uranus lies on its side). air: the colour of its air; shade: how soft its line
//  into night, air on the disc, the halo's strength and width.
const BODIES = [
  { kind: 5, surface: 'sun', radius: 8.5, x: -4, y: 15, tilt: 0.12, spin: 0.02, air: [1, 0.62, 0.28], shade: [1, 0, 0, 0.05] },
  { kind: 4, surface: 'earth', radius: 5.2, x: 8, y: 11, tilt: 0.41, spin: 0.10, moon: true, air: [0.32, 0.58, 1.0], shade: [1.3, 1.25, 1.0, 0.05] },
  { kind: 3, surface: 'mars', radius: 3.8, x: 1, y: -12, tilt: 0.44, spin: 0.10, air: [0.95, 0.58, 0.42], shade: [1.5, 0.35, 0.3, 0.035] },
  { kind: 0, surface: 'jupiter', radius: 9.0, x: -9, y: 14, tilt: 0.05, spin: 0.08, air: [0.95, 0.82, 0.66], shade: [1.1, 0.5, 0.45, 0.035] },
  { kind: 1, surface: 'saturn', radius: 7.0, x: 9, y: 13, tilt: 0.47, spin: 0.07, air: [0.92, 0.86, 0.70], shade: [1.1, 0.4, 0.35, 0.035] },
  { kind: 2, surface: 'uranus', radius: 5.6, x: 6, y: -11, tilt: 1.71, spin: 0.05, air: [0.55, 0.85, 1.0], shade: [1.0, 0.9, 0.8, 0.035] },
]
const LEG = 25                      // seconds per body: far ahead, nearer, past
const START = 1 * LEG + 7           // the page opens on the Earth and its Moon
const SUN = normalize([0.48, 0.42, -0.77])          // ahead of us and to the right: three-quarter lit planets
// the surfaces to paint, in the order they are first needed (the sky, then the voyage from where the page opens),
// and how fine: the faces of each cube map are this many pixels square
const PAINT = [['sky', 256], ['moon', 128], ['earth', 256], ['mars', 256], ['jupiter', 256], ['saturn', 256],
  ['uranus', 128], ['sun', 128]]

function normalize(v) {
  const l = Math.hypot(...v) || 1
  return v.map((x) => x / l)
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
// column-major 3 × 3 rotations
const rotZ = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [c, s, 0, -s, c, 0, 0, 0, 1] }
const rotY = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [c, 0, -s, 0, 1, 0, s, 0, c] }
const rotX = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [1, 0, 0, 0, c, s, 0, -s, c] }
function mul(a, b) {                // a · b, both column-major
  const out = new Array(9)
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      out[col * 3 + row] = a[row] * b[col * 3] + a[3 + row] * b[col * 3 + 1] + a[6 + row] * b[col * 3 + 2]
    }
  }
  return out
}
const apply = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]
const transpose = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
const random = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

function bodyAt(t) {
  const k = Math.floor(t / LEG)
  const tau = t - k * LEG
  const p = BODIES[((k % BODIES.length) + BODIES.length) % BODIES.length]
  const z = 104 - tau * 4.6                                              // it comes from far ahead and slides past
  const fade = smooth(0, 3, tau) * (1 - smooth(LEG - 3, LEG, tau))
  const tilt = rotX(p.tilt)
  const spin = mul(rotY(tau * p.spin + k * 1.7), transpose(tilt))     // ship space → the body's own frame
  const axis = [tilt[3], tilt[4], tilt[5]]                              // its north pole in ship space
  const centre = [p.x, p.y, z]
  let moon = [0, 0, 0, 0]
  if (p.moon) {                     // the Moon, a quarter the Earth's size, on its slow way round
    const at = apply(rotY(0.9 + tau * 0.06), [p.radius * 2.9, -p.radius * 0.35, 0])
    moon = [centre[0] + at[0], centre[1] + at[1], centre[2] + at[2], z > 1 ? p.radius * 0.27 : 0]
  }
  return { centre, radius: z > 1 ? p.radius : 0, kind: p.kind, surface: p.surface, air: p.air, shade: p.shade, fade,
    spin, axis, moon }
}

function cometAt(t, aspect) {
  const every = 31
  const life = 11
  const k = Math.floor((t + 6) / every)
  const tau = t + 6 - k * every
  if (tau > life) return { on: 0 }
  const fromLeft = random(k) > 0.5
  const start = [(fromLeft ? -1 : 1) * aspect * (0.55 + 0.4 * random(k + 1)), 0.55 + 0.4 * random(k + 2)]
  const dir = normalize([(fromLeft ? 1 : -1) * (0.75 + 0.3 * random(k + 3)), -(0.3 + 0.35 * random(k + 4))])
  const speed = 0.075 + 0.04 * random(k + 5)
  return {
    on: smooth(0, 1.5, tau) * (1 - smooth(life - 2.5, life, tau)) * 0.9,
    head: [start[0] + dir[0] * speed * tau, start[1] + dir[1] * speed * tau],
    dir,
    length: 0.32 + 0.18 * random(k + 6),
  }
}

/**
 * Starts the wallpaper on `canvas`. Returns a function that stops it, or null when it cannot run here (then the page
 * keeps its plain dark sky). `still`: one picture.
 *
 * The page never waits for it: the drawing program is prepared in the background (the browser's parallel shader
 * compile) while workers paint the surfaces; the sky fades in once both are ready and each body as soon as its own
 * surface is. Computers that would draw it in software (no usable graphics chip) keep the plain sky.
 */
export function startCosmos(canvas, { still = false } = {}) {
  const anyGpu = import.meta.env.MODE === 'e2e' && window.__cosmosAnyGpu      // test pictures without a graphics chip
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false,
    powerPreference: 'high-performance', preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: !anyGpu })
  if (!gl) return null
  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  const job = startLink(gl, VERTEX, FRAGMENT)
  if (!job) return null

  const maps = makeMaps(gl)
  let stopped = false
  let waiting = 0
  let program = null
  let scene = null
  const begin = () => {             // both the program and the sky are ready
    if (stopped || scene || !program || !maps.ready('sky')) return
    scene = run(canvas, gl, program, maps, still)
  }
  const stopPainting = startPainting(PAINT, (task, result) => {
    if (stopped) return
    if (maps.add(task, result)) {
      if (scene) scene.refresh()
      else begin()
    }
  })
  const check = () => {
    waiting = 0
    if (stopped) return
    if (parallel && !gl.getProgramParameter(job.program, parallel.COMPLETION_STATUS_KHR)) {
      waiting = setTimeout(check, 50)
      return
    }
    program = finishLink(gl, job)
    if (program) begin()
    else stopPainting()
  }
  waiting = setTimeout(check, parallel ? 30 : 400)   // without the parallel compile: once the form is on screen

  return () => {
    stopped = true
    clearTimeout(waiting)
    stopPainting()
    if (scene) scene.stop()
    gl.deleteProgram(program || job.program)
    maps.free()
  }
}

// the painted surfaces as cube-map textures, filled face by face as the painters finish them
function makeMaps(gl) {
  const UPLOAD = gl.TEXTURE7        // a unit kept for uploads, so the drawing units are left alone
  const cube = () => {
    const tex = gl.createTexture()
    gl.activeTexture(UPLOAD)
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex)
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return tex
  }
  const blank = cube()               // black, 1 × 1: bound wherever a surface is not painted yet
  const dark = new Uint8Array([0, 0, 0, 255])
  for (let f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, dark)
  gl.generateMipmap(gl.TEXTURE_CUBE_MAP)
  const all = {}
  const put = (tex, face, size, data) => {
    gl.activeTexture(UPLOAD)
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex)
    gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
  }
  const finish = (tex) => {
    gl.activeTexture(UPLOAD)
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex)
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP)
  }
  return {
    blank,
    // one painted face; true when that surface is now complete
    add({ name, size, face }, { data, extra }) {
      const m = all[name] || (all[name] = { tex: cube(), more: null, faces: 0, readyAt: 0 })
      put(m.tex, face, size, data)
      if (extra) {
        if (!m.more) m.more = cube()
        put(m.more, face, size, extra)
      }
      m.faces += 1
      if (m.faces < 6) return false
      finish(m.tex)
      if (m.more) finish(m.more)
      m.readyAt = performance.now()
      return true
    },
    ready: (name) => !!all[name]?.readyAt,
    // 0 → 1 over a second and a bit from when it was painted (so a body fades in rather than popping up)
    shown: (name, now) => (all[name]?.readyAt ? smooth(0, 1200, now - all[name].readyAt) : 0),
    tex: (name) => (all[name]?.readyAt ? all[name].tex : blank),
    more: (name) => (all[name]?.readyAt && all[name].more ? all[name].more : blank),
    count: () => Object.values(all).filter((m) => m.readyAt).length,
    free() {
      for (const m of Object.values(all)) {
        gl.deleteTexture(m.tex)
        if (m.more) gl.deleteTexture(m.more)
      }
      gl.deleteTexture(blank)
    },
  }
}

// paints the surfaces face by face: on a few background workers, or — if workers cannot start — here, in short slices
// between frames. onFace(task, { data, extra }) gets each face. Returns a function that stops it.
function startPainting(list, onFace) {
  const tasks = []
  for (const [name, size] of list) for (let face = 0; face < 6; face++) tasks.push({ name, size, face })
  let next = 0
  let stopped = false
  let timer = 0
  let workers = []

  const here = () => {
    let current = null
    const slice = () => {
      timer = 0
      if (stopped) return
      const until = performance.now() + 8
      while (performance.now() < until) {
        if (!current) {
          if (next >= tasks.length) return
          const task = tasks[next++]
          current = { task, steps: bakeFace(task.name, task.size, task.face) }
        }
        const step = current.steps.next()
        if (step.done) {
          onFace(current.task, step.value)
          current = null
        }
      }
      timer = setTimeout(slice, 16)
    }
    slice()
  }
  const give = (w) => {
    if (stopped || next >= tasks.length) return
    w.task = tasks[next++]
    w.postMessage(w.task)
  }
  const fail = () => {              // a worker could not start or broke: put its faces back and paint here instead
    if (stopped || !workers.length) return
    const back = workers.filter((w) => w.task).map((w) => w.task)
    workers.forEach((w) => w.terminate())
    workers = []
    tasks.splice(next, 0, ...back)
    here()
  }
  try {
    const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL('./cosmosBake.worker.js', import.meta.url), { type: 'module' })
      w.onmessage = (e) => {
        const task = w.task
        w.task = null
        if (stopped) return
        onFace(task, e.data)
        give(w)
      }
      w.onerror = (e) => { e.preventDefault(); fail() }
      workers.push(w)
    }
  } catch {
    workers.forEach((w) => w.terminate())
    workers = []
  }
  if (workers.length) workers.forEach(give)
  else here()

  return () => {
    stopped = true
    clearTimeout(timer)
    workers.forEach((w) => w.terminate())
    workers = []
  }
}

// draws the voyage with the prepared program; returns { refresh (a surface was painted), stop }
function run(canvas, gl, program, maps, still) {
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)     // one big triangle
  const aPos = gl.getAttribLocation(program, 'aPos')
  gl.enableVertexAttribArray(aPos)
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)
  const u = Object.fromEntries(['uRes', 'uTime', 'uRoll', 'uYaw', 'uOrigin', 'uBody', 'uLook', 'uSpin', 'uAxis', 'uMoon',
    'uSun', 'uAir', 'uShade', 'uComet', 'uCometLife', 'uTilt', 'uSky', 'uSurf', 'uSurf2', 'uMoonMap']
    .map((name) => [name, gl.getUniformLocation(program, name)]))
  gl.uniform1i(u.uSky, 0)
  gl.uniform1i(u.uSurf, 1)
  gl.uniform1i(u.uSurf2, 2)
  gl.uniform1i(u.uMoonMap, 3)
  const bind = (unit, tex) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex)
  }

  const touch = (navigator.maxTouchPoints || 0) > 0 || !!window.matchMedia?.('(pointer: coarse)').matches
  const frameGap = touch ? 31 : 0   // tablets: 30 frames a second is smooth for a slow sky, and kinder to the battery
  let quality = 1                   // share of the full resolution drawn (lowered on slow devices)
  let width = 0
  let height = 0
  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.75) * quality
    width = Math.max(1, Math.round(canvas.clientWidth * ratio))
    height = Math.max(1, Math.round(canvas.clientHeight * ratio))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, width, height)
  }

  // the lean: the mouse, a finger, or the tablet tilted in the hand
  const lean = [0, 0]
  const target = [0, 0]
  const onPointer = (e) => {
    target[0] = (e.clientX / window.innerWidth - 0.5) * 0.16
    target[1] = -(e.clientY / window.innerHeight - 0.5) * 0.11
  }
  let level = null
  const onTurn = (e) => {
    if (e.beta === null || e.gamma === null) return
    if (!level) level = [e.beta, e.gamma]
    target[0] = Math.max(-1, Math.min(1, (e.gamma - level[1]) / 25)) * 0.08
    target[1] = Math.max(-1, Math.min(1, (e.beta - level[0]) / 25)) * 0.055
  }

  let shift = START                 // seconds into the voyage when the page opened
  let begun = performance.now()
  const draw = (t) => {
    resize()
    const now = performance.now()
    lean[0] += (target[0] - lean[0]) * 0.05
    lean[1] += (target[1] - lean[1]) * 0.05
    const roll = rotZ(0.15 * Math.sin(t * 0.05))                       // the ship swaying as it turns
    const yaw = mul(rotY(t * 0.006 + 0.03 * Math.sin(t * 0.013)), rotZ(t * 0.012))   // the sky wheeling round
    const b = bodyAt(t)
    const shown = maps.shown(b.surface, now)
    const comet = cometAt(t, width / height)
    bind(0, maps.tex('sky'))
    bind(1, maps.tex(b.surface))
    bind(2, maps.more(b.surface))
    bind(3, maps.tex('moon'))
    gl.uniform2f(u.uRes, width, height)
    gl.uniform1f(u.uTime, t % 600)
    gl.uniformMatrix3fv(u.uRoll, false, roll)
    gl.uniformMatrix3fv(u.uYaw, false, yaw)
    gl.uniform3f(u.uOrigin, lean[0] * 26, lean[1] * 26, 0)            // near bodies shift more than the stars
    gl.uniform4f(u.uBody, ...b.centre, shown > 0 ? b.radius : 0)
    gl.uniform4f(u.uLook, b.kind, b.fade * shown, 0, 0)
    gl.uniformMatrix3fv(u.uSpin, false, b.spin)
    gl.uniform3f(u.uAxis, ...b.axis)
    gl.uniform4f(u.uMoon, b.moon[0], b.moon[1], b.moon[2], maps.ready('moon') ? b.moon[3] : 0)
    gl.uniform3f(u.uSun, ...SUN)
    gl.uniform3f(u.uAir, ...b.air)
    gl.uniform4f(u.uShade, ...b.shade)
    gl.uniform4f(u.uComet, ...(comet.head || [0, 0]), ...(comet.dir || [1, 0]))
    gl.uniform2f(u.uCometLife, comet.on, comet.length || 0)
    gl.uniform2f(u.uTilt, lean[0], lean[1])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  let frame = 0
  let running = false
  let samples = 0
  let spent = 0
  let last = 0
  let drawn = 0
  let settle = 0                    // still picture: draw again while a newly painted body fades in
  const loop = (now) => {
    if (!running) return
    frame = requestAnimationFrame(loop)
    if (frameGap && now - drawn < frameGap) return
    const dt = last ? now - last : 16
    last = now
    drawn = now
    samples += 1
    spent += dt
    if (samples === 60) {           // every couple of seconds: fewer pixels if the device struggles, more if it can
      const average = spent / samples
      const budget = frameGap ? 40 : 24
      if (average > budget && quality > 0.5) quality = Math.max(0.5, quality * 0.85)
      else if (average < budget * 0.55 && quality < 1) quality = Math.min(1, quality * 1.08)
      samples = 0
      spent = 0
    }
    draw(shift + (now - begun) / 1000)
  }
  const play = () => {
    if (running || still) return
    running = true
    last = 0
    frame = requestAnimationFrame(loop)
  }
  const pause = () => { running = false; cancelAnimationFrame(frame) }
  const drawStill = () => {
    cancelAnimationFrame(settle)
    const until = performance.now() + 1400
    const step = () => {
      draw(shift)
      if (performance.now() < until) settle = requestAnimationFrame(step)
    }
    step()
  }
  const onVisibility = () => (document.hidden ? pause() : play())
  const onLost = (e) => { e.preventDefault(); pause() }
  const onResize = () => { if (still) draw(shift) }

  canvas.addEventListener('webglcontextlost', onLost)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('resize', onResize)
  if (!still) {
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('deviceorientation', onTurn, { passive: true })
  }
  if (import.meta.env.MODE === 'e2e') {
    window.__cosmos = {
      jump: (seconds) => { shift = seconds; begun = performance.now(); if (still) drawStill() },
      painted: () => maps.count(),
    }
  }
  if (still) drawStill()
  else play()
  requestAnimationFrame(() => canvas.classList.add('ready'))      // fade in over the plain sky

  return {
    refresh: () => { if (still) drawStill() },
    stop: () => {
      pause()
      cancelAnimationFrame(settle)
      canvas.classList.remove('ready')
      canvas.removeEventListener('webglcontextlost', onLost)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('deviceorientation', onTurn)
      gl.deleteBuffer(buffer)
    },
  }
}

// hands the program to the graphics card without asking how it went (asking early would wait for it: see startCosmos)
function startLink(gl, vertexSource, fragmentSource) {
  const shader = (type, source) => {
    const s = gl.createShader(type)
    gl.shaderSource(s, source)
    gl.compileShader(s)
    return s
  }
  const vs = shader(gl.VERTEX_SHADER, vertexSource)
  const fs = shader(gl.FRAGMENT_SHADER, fragmentSource)
  const program = gl.createProgram()
  if (!vs || !fs || !program) return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  return { program, vs, fs }
}

// once it is ready: the program, or null (and why, in the console) if the graphics card could not prepare it
function finishLink(gl, { program, vs, fs }) {
  const ok = gl.getProgramParameter(program, gl.LINK_STATUS)
  if (!ok) {
    console.warn('Space wallpaper: the graphics card could not prepare it.',
      gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(program))
  }
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  return ok ? program : null
}
