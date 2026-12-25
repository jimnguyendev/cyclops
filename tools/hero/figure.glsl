#version 300 es
// The man on the landing page: a signed distance field, marched once and saved as a picture.
// He kneels and throws his head back. The light out of his eyes is drawn live by the page.
precision highp float;
uniform vec2 size;
out vec4 color;

const float KNEEL = .47;                 // how far down he is from standing
const float FAR = 14.0;

float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float ball(vec3 p, vec3 c, vec3 r) { p -= c; float k = length(p / r); return k * (k - 1.) / length(p / (r * r)); }
// A limb that is thick at `a` and thin at `b`.
float limb(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - mix(ra, rb, h * h * (3. - 2. * h));
}

float body(vec3 p) {
  vec3 q = vec3(abs(p.x), p.yz);          // the trunk is symmetric
  float d = ball(q, vec3(0., 1.36, .00), vec3(.205, .225, .142));                 // ribs
  d = smin(d, ball(q, vec3(.0, 1.08, .010), vec3(.158, .2, .112)), .12);          // belly
  d = smin(d, ball(q, vec3(.0, .93, .0), vec3(.170, .12, .122)), .08);            // hips
  d = smin(d, ball(q, vec3(.095, 1.405, .090), vec3(.108, .085, .052)), .06);    // chest
  d = smin(d, limb(q, vec3(.150, 1.41, -.05), vec3(.1, 1.08, -.03), .088, .03), .07); // back
  d = smin(d, limb(q, vec3(.03, 1.60, -.03), vec3(.17, 1.525, -.03), .058, .05), .07); // neck to shoulder
  d = smin(d, ball(p, vec3(0., 1.575, .0), vec3(.082, .042, .080)), .03);         // the collar
  return d;
}
float neck(vec3 p) { return limb(p, vec3(0., 1.55, -.01), vec3(0., 1.665, .0), .070, .062); }

// The harness, as a distance on his surface: two straps, one down the middle, a belt.
float harness(vec3 p) {
  float x = abs(p.x), d = 1.;
  vec2 a = vec2(.115, 1.60), b = vec2(.0, 1.425), v = vec2(x, p.y), e = b - a;
  d = length(v - a - e * clamp(dot(v - a, e) / dot(e, e), 0., 1.)) - .019;
  if (p.z > 0.) d = min(d, max(x - .021, max(p.y - 1.425, .98 - p.y)));
  else d = min(d, max(x - .021, p.y - 1.60));
  return d;
}
float buckle(vec3 p) { return p.z > 0. ? abs(length(p.xy - vec2(0., 1.425)) - .031) - .008 : 1.; }
float belt(vec3 p) { return abs(p.y - .955) - .036; }

float arm(vec3 p, vec3 s, vec3 e, vec3 w, vec3 out_) {
  float d = ball(p, s + out_ * .004, vec3(.098, .102, .094));                       // shoulder
  d = smin(d, limb(p, s, e, .066, .045), .05);
  vec3 m = mix(s, e, .5); d = smin(d, ball(p, m + vec3(0., .0, .024), vec3(.055, .085, .052)), .04);
  d = smin(d, limb(p, e, w, .055, .031), .03);
  d = smin(d, ball(p, mix(e, w, .28), vec3(.056, .075, .056)), .04);
  // A fist: four fingers rolled in, across the direction of the arm, and a thumb over them.
  vec3 h = normalize(w - e), side = normalize(cross(h, vec3(0., 0., 1.))), up = cross(side, h), c = w + h * .062;
  vec3 k = vec3(dot(p - c, side), dot(p - c, h), dot(p - c, up));
  float fist = ball(k, vec3(0.), vec3(.043, .05, .036));
  for (int i = 0; i < 4; i++) {
    float x = (float(i) - 1.5) * .0215;
    fist = smin(fist, limb(k, vec3(x, .034 - abs(x) * .2, -.014), vec3(x, .030, .034), .0145, .0135), .007);
    fist = smin(fist, limb(k, vec3(x, .030, .034), vec3(x, -.006, .036), .0135, .012), .007);
  }
  fist = smin(fist, limb(k, vec3(-.046, -.02, .02), vec3(.0, .008, .054), .015, .012), .008);
  d = smin(d, fist, .02);
  return d;
}

float thighBand(vec3 p) { return abs(p.y - .665 + abs(p.x) * .12) - .017; }
float leg(vec3 p, vec3 h, vec3 k, vec3 a) {
  float d = limb(p, h, k, .112, .078);
  d = smin(d, ball(p, mix(h, k, .45) + vec3(0., 0., .03), vec3(.096, .18, .09)), .05);
  d = smin(d, ball(p, k + vec3(0., .012, .022), vec3(.072, .070, .066)), .03);
  d = smin(d, limb(p, k, a, .070, .048), .04);
  d = smin(d, ball(p, a + vec3(0., .01, -.10), vec3(.048, .05, .12)), .04);
  return d;
}

// The head, thrown back. Its own axes: x to its left, y up, z where the face looks.
const float BACK = .40;
const vec3 NAPE = vec3(-.002, 1.664, -.026);
vec3 headed(vec3 p) { p -= NAPE; p.yz *= rot(BACK); return p - vec3(0., .095, .022); }
vec3 eye() { vec3 e = vec3(0., .123, .122); e.yz *= rot(-BACK); return NAPE + e - vec3(0., KNEEL, 0.); }
// What he wears over his eyes: a band with a slit of light in it.
float visor(vec3 h) {
  float d = ball(h, vec3(0., .012, -.006), vec3(.090, .118, .130));
  return smax(max(d, -h.z + .004), abs(h.y - .028 + .10 * abs(h.x) * step(.05, abs(h.x)) * .3) - .021, .006);
}
float slit(vec3 h) { return max(abs(h.y - .028) - .0085, abs(h.x) - .066); }
// Thick hair, swept up and back from his forehead, with sideburns.
float hair(vec3 h) {
  vec3 q = vec3(abs(h.x), h.yz);
  float d = ball(h, vec3(0., .066, -.036), vec3(.097, .098, .106));
  d = max(d, h.z - .058 + max(.075 - h.y, 0.) * 1.3);                                // the hairline
  d = smin(d, limb(q, vec3(.084, .070, .010), vec3(.081, -.024, .012), .017, .006), .012);
  for (int i = 0; i < 13; i++) {                                                       // locks, each to a point, all to his left
    float f = float(i) - 6., w = sin(f * 2.4 + .6), x = f * .0132;
    vec3 a = vec3(x, .100 - x * x * 5., .050 - x * x * 5.), b = vec3(x * 1.12 + .010, .150 + .007 * w - x * x * 6., .030), c = vec3(x * 1.22 + .020 + .010 * w, .176 + .014 * w - x * x * 11., -.030);
    d = smin(d, min(limb(h, a, b, .012, .017), limb(h, b, c, .017, .002)), .010);
  }
  for (int i = 0; i < 4; i++) {                                                        // and a few that fell over his forehead
    float f = float(i); vec3 a = vec3(-.030 + .020 * f, .128, .046), b = vec3(-.006 + .022 * f, .112 - .004 * f, .078 - .005 * f), c = vec3(.020 + .017 * f, .070 + .005 * sin(f * 2.), .090 - .008 * f);
    d = smin(d, min(limb(h, a, b, .014, .011), limb(h, b, c, .011, .002)), .006);
  }
  return d - .007 * (fbm(vec3((h.x - h.y * .22) * 130., h.y * 7., h.z * 7.)) - .45);
}
float shout(vec3 h) { return ball(h, vec3(0., -.073, .092), vec3(.021, .019, .034)); }
float head(vec3 h) {
  float x = abs(h.x); vec3 q = vec3(x, h.yz);
  float d = ball(h, vec3(0., .040, -.018), vec3(.080, .096, .100));                 // the skull
  d = smin(d, ball(h, vec3(0., -.012, .034), vec3(.062, .092, .064)), .04);          // the face
  d = smin(d, limb(q, vec3(.056, -.040, -.004), vec3(.016, -.124, .062), .024, .020), .035); // the jaw
  d = smin(d, ball(h, vec3(0., -.126, .070), vec3(.024, .018, .019)), .02);          // the chin
  d = smin(d, limb(q, vec3(.020, .032, .088), vec3(.052, .024, .068), .013, .011), .016);  // the brow
  d = smin(d, ball(q, vec3(.044, -.012, .066), vec3(.020, .018, .018)), .02);        // the cheekbones
  d = smin(d, limb(h, vec3(0., .022, .094), vec3(0., -.022, .116), .008, .012), .012); // the nose
  d = smin(d, ball(q, vec3(.009, -.026, .106), vec3(.009, .008, .010)), .006);
  d = smin(d, limb(q, vec3(0., -.048, .096), vec3(.022, -.058, .083), .0085, .005), .010); // the mouth, wide open
  d = smin(d, limb(q, vec3(0., -.098, .088), vec3(.020, -.086, .080), .0090, .005), .010);
  d = smax(d, -shout(h), .004);
  d = smin(d, ball(q, vec3(.082, -.004, -.012), vec3(.010, .028, .018)), .010);      // the ears
  return min(min(d, visor(h)), hair(h) * .8);
}

float ground(vec3 p) {
  float r = length(p.xz);
  float h = fbm(vec3(p.xz * 1.5, 2.)) * .34 + fbm(vec3(p.xz * 6., 5.)) * .075 - .235;
  h += smoothstep(1.2, 6., r) * (fbm(vec3(p.xz * .7, 9.)) - .32) * 1.0;
  return p.y - h * smoothstep(.0, .7, r + .12);
}
// Broken slabs thrown up round the feet.
float slabs(vec3 p) {
  float d = 1e3;
  for (int i = 0; i < 22; i++) {
    float f = float(i), a = f * 2.399 + .4, r = .55 + 2.3 * fract(f * .618);
    vec3 c = vec3(cos(a) * r, .02 + .06 * fract(f * .37), sin(a) * r * .8 - .2), q = p - c;
    q.xz *= rot(f * 1.7); q.xy *= rot(.5 + fract(f * .71) * .9); q.yz *= rot(fract(f * .53) - .5);
    float big = .35 + .65 * pow(fract(f * .77), 2.); vec3 b = vec3(.09 + .13 * fract(f * .43), .02 + .05 * fract(f * .29), .08 + .10 * fract(f * .83)) * big;
    b.xz *= 1. - .35 * q.y / (b.y + .05) * fract(f * .19);
    vec3 e = abs(q) - b; d = min(d, length(max(e, 0.)) + min(max(e.x, max(e.y, e.z)), 0.) - .008);
  }
  return d - (fbm(p * 7.) - .5) * .09;
}

float figure(vec3 p) {
  p.y += KNEEL;
  float bound = length((p - vec3(0., 1.18, 0.)) * vec3(1., .95, 1.)) - .80;
  if (bound > .25) return bound;
  vec3 q = p; q.yz *= rot(-.10 * smoothstep(.9, 1.7, p.y));                       // leaning back
  float b = body(q), h = harness(q), k = belt(q);
  b -= .010 * smoothstep(.004, -.004, h);
  float d = b;
  d = smin(d, arm(q, vec3(-.238, 1.490, -.02), vec3(-.395, 1.235, -.075), vec3(-.560, 1.005, .03), vec3(-1., 0., 0.)), .045);
  d = smin(d, arm(q, vec3(.238, 1.490, -.02), vec3(.410, 1.250, -.075), vec3(.560, 1.010, .04), vec3(1., 0., 0.)), .045);
  float l = min(leg(p, vec3(-.098, .9, 0.), vec3(-.215, .53, .10), vec3(-.25, .50, -.36)), leg(p, vec3(.098, .9, 0.), vec3(.225, .53, .08), vec3(.26, .50, -.38)));
  d = smin(d, l - .008 * smoothstep(.004, -.004, thighBand(p)), .035);
  // Pouches all the way round the belt.
  float a = atan(q.x, q.z), pouch = smoothstep(.40, .30, abs(fract(a * 1.75 + .5) - .5));
  d = min(d, max(body(q) - .014 - .016 * pouch * smoothstep(.034, .026, abs(q.y - .953)), k));
  // Folds of cloth where he bends.
  d -= (fbm(p * vec3(9., 16., 9.)) - .5) * .014 + (fbm(p * 40.) - .5) * .002;
  return min(d, smin(neck(q), head(headed(q)), .030));
}
vec2 map(vec3 p) {
  float f = figure(p), g = min(ground(p) * .62, slabs(p) * .75);
  return f < g ? vec2(f, 1.) : vec2(g, 2.);
}
vec3 normal(vec3 p, float e) {
  vec2 k = vec2(1., -1.);
  return normalize(k.xyy * map(p + k.xyy * e).x + k.yyx * map(p + k.yyx * e).x + k.yxy * map(p + k.yxy * e).x + k.xxx * map(p + k.xxx * e).x);
}
float shadow(vec3 o, vec3 l, float far) {
  float s = 1., t = .02;
  for (int i = 0; i < 48 && t < far; i++) { float d = map(o + l * t).x; s = min(s, 14. * d / t); if (s < .01) return 0.; t += clamp(d, .012, .15); }
  return clamp(s, 0., 1.);
}
float hollow(vec3 p, vec3 n) { float a = 0., w = 1.; for (int i = 1; i <= 5; i++) { float h = .035 * float(i); a += (h - map(p + n * h).x) * w; w *= .72; } return clamp(1. - 3.4 * a, 0., 1.); }

vec3 lamp(vec3 p, vec3 n, vec3 v, vec3 at, vec3 tint, float size_, float gloss, float soft) {
  vec3 l = at - p; float d = length(l); l /= d;
  float diff = clamp((dot(n, l) + soft) / (1. + soft), 0., 1.);
  float spec = pow(clamp(dot(n, normalize(l + v)), 0., 1.), 34.) * gloss;
  float edge = pow(1. - clamp(dot(n, v), 0., 1.), 3.) * clamp(dot(n, l) + .35, 0., 1.);
  return tint * (diff + spec + edge * 1.4) * shadow(p + n * .008, l, d - .16) / (1. + d * d / (size_ * size_));
}

void main() {
  vec2 uv = (gl_FragCoord.xy * 2. - size) / size.y;
  // Low, almost on the ground with him.
  vec3 o = vec3(0., .34, 4.6), to = vec3(0., .78, 0.);
  vec3 f = normalize(to - o), r = normalize(cross(f, vec3(0, 1, 0))), u = cross(r, f);
  vec3 dir = normalize(f * 4.6 + r * uv.x + u * uv.y);
  float t = 1.5, id = 0.; bool hit = false;
  for (int i = 0; i < 260 && t < FAR; i++) { vec2 m = map(o + dir * t); if (m.x < .0006 * t) { hit = true; id = m.y; break; } t += m.x * .8; }
  if (!hit) { color = vec4(0.); return; }
  vec3 p = o + dir * t, n = normal(p, .0009 * t), v = -dir;
  float ao = hollow(p, n), grain = fbm(p * (id > 1.5 ? 11. : 30.));
  bool rock = id == 2., isLit = false, isHair = false;
  vec3 skin = rock ? mix(vec3(.035, .018, .015), vec3(.13, .065, .05), grain) : mix(vec3(.016, .013, .017), vec3(.036, .029, .034), grain);
  float gloss = rock ? .5 * smoothstep(.45, .7, grain) : .8;
  if (!rock) {
    vec3 w = p + vec3(0., KNEEL, 0.), q = w; q.yz *= rot(-.10 * smoothstep(.9, 1.7, w.y)); vec3 h = headed(q);
    bool isLeather = min(harness(q), belt(q)) < .0 && abs(q.x) < .24 && w.y > .9 || thighBand(w) < 0. && w.y < .75 && w.y > .6;
    if (isLeather) { skin = mix(vec3(.30, .12, .025), vec3(.62, .30, .07), grain) * (.85 + .3 * step(.42, abs(fract(atan(q.x, q.z) * 1.75 + .5) - .5))); gloss = .9; }
    if (buckle(q) < 0.) { skin = vec3(.45, .30, .17); gloss = 3.; }
    if (min(head(h), neck(q)) < .016 && body(q) > .008) { skin = vec3(.17, .070, .045); gloss = .7;
      if (hair(h) < .006) { isHair = true; skin = mix(vec3(.004, .002, .0015), vec3(.052, .021, .009), smoothstep(.25, .75, fbm(vec3((h.x - h.y * .22) * 150., h.yz * 8.)))); gloss = 1.6; }
      if (visor(h) < .002) { skin = vec3(.34, .20, .07); gloss = 3.; }
      if (shout(h) < .003 && h.z > .05) { skin = h.y > -.060 ? vec3(.5, .42, .36) : vec3(.012, .003, .003); gloss = .2; isHair = true; }
      isLit = visor(h) < .002 && slit(h) < 0. && h.z > 0.; }
  }
  vec3 c = vec3(0.), E = eye();
  c += lamp(p, n, v, E + vec3(0., .30, .22), vec3(1., .46, .26) * 7., .55, gloss, .15);         // the blast above him
  c += lamp(p, n, v, vec3(1.25, .55, -1.3), vec3(1., .46, .14) * 13., 1.0, gloss, .0);          // the fire behind, right
  c += lamp(p, n, v, vec3(-1.8, 1.5, -1.9), vec3(1., .16, .08) * 9., 1.2, gloss, .0);         // red haze behind, left
  c += lamp(p, n, v, vec3(-.9, 1.5, 3.0), vec3(1., .34, .22) * 5.2, 1.7, gloss * .3, .25);        // what the air throws back at him
  c += vec3(.10, .018, .012) * (.5 + .5 * n.y);
  c *= skin * ao * 1.7;
  if (!rock) c += vec3(1., .50, .24) * (isHair ? .16 : 2.6) * exp(-pow(distance(p, E) * 17., 1.7));              // the light on his own face
  if (isLit) c += vec3(6., 2.2, 1.0);
  float haze = 1. - exp(-pow(max(t - 4.4, 0.) * .34, 1.5));
  c = mix(c, vec3(.13, .018, .012), haze * .8);
  c = 1. - exp(-c * 1.35);
  float fade = rock ? 1. - smoothstep(5.2, 9.5, t) : 1.;
  color = vec4(pow(c, vec3(1. / 2.2)), fade);
}
