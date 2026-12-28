// The picture of the setup: the film of the phone (AV1, ten bits), and on it words, buttons and the ring of light. Everything is mixed here, pixel by
// pixel, so it looks the same on every Windows, with or without a graphics card.
#include <emmintrin.h>
#include <math.h>
#include "dav1d/dav1d.h"

enum { FW = 1440, FH = 900, LW = 960, LH = 600 };           // the film; the window, in points
typedef struct { uint8_t b, g, r, a; } Px;
typedef struct { int w, h; uint8_t *a; } Ink;               // how much ink, 0..255
static int W, H; static float S = 1; static Px *back; static HDC memdc; static HBITMAP dib, oldbmp;

static float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static float ease(float x) { x = clampf(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); }
static float slow(float x) { x = clampf(x, 0, 1); return 1 - powf(1 - x, 4.2f); }                                  // quick away, long to rest
static double now(void) { static LARGE_INTEGER f; LARGE_INTEGER t; if (!f.QuadPart) QueryPerformanceFrequency(&f); QueryPerformanceCounter(&t); return (double)t.QuadPart / (double)f.QuadPart; }

// ---- a plane made larger or smaller: first its height, then its width, eight weights for every point ----
typedef struct { int *from; int16_t *k; } Weights;
static Weights weigh(int s, int d) {
  float r = (float)s / d, reach = r > 1 ? r : 1; Weights w; w.from = malloc(sizeof(int) * d); w.k = calloc(d * 8, 2);
  for (int i = 0; i < d; i++) { float c = (i + .5f) * r - .5f, sum = 0, t[8]; int f = (int)floorf(c - reach) + 1; if (f > s - 8) f = s - 8; if (f < 0) f = 0; w.from[i] = f; int top = 0; for (int j = 0; j < 8; j++) { t[j] = f + j < s ? 1 - fabsf(f + j - c) / reach : 0; if (t[j] < 0) t[j] = 0; sum += t[j]; if (t[j] > t[top]) top = j; } int left = 16384; for (int j = 0; j < 8; j++) { int v = (int)(t[j] / sum * 16384 + .5f); w.k[i * 8 + j] = (int16_t)v; left -= v; } w.k[i * 8 + top] += (int16_t)left; }
  return w;
}
static void unweigh(Weights *w) { free(w->from); free(w->k); w->from = NULL; w->k = NULL; }
static void fit(const uint16_t *s, ptrdiff_t stride, int sw, uint16_t *d, int dw, int dh, const Weights *x, const Weights *y) { // values below 32768
  uint16_t *row = malloc(2u * (sw + 16)); const __m128i half = _mm_set1_epi32(8192);
  for (int j = 0; j < dh; j++) { const uint16_t *at[8]; int k[8], n = 0; for (int i = 0; i < 8; i++) if (y->k[j * 8 + i]) { at[n] = s + (y->from[j] + i) * stride; k[n++] = y->k[j * 8 + i]; } if (n & 1) { at[n] = at[0]; k[n++] = 0; }
    int i = 0; for (; i + 8 <= sw; i += 8) { __m128i lo = half, hi = half; for (int q = 0; q < n; q += 2) { __m128i a = _mm_loadu_si128((const __m128i *)(at[q] + i)), b = _mm_loadu_si128((const __m128i *)(at[q + 1] + i)), w = _mm_set1_epi32((int)((unsigned)k[q + 1] << 16 | (unsigned)(k[q] & 65535))); lo = _mm_add_epi32(lo, _mm_madd_epi16(_mm_unpacklo_epi16(a, b), w)); hi = _mm_add_epi32(hi, _mm_madd_epi16(_mm_unpackhi_epi16(a, b), w)); } _mm_storeu_si128((__m128i *)(row + i), _mm_packs_epi32(_mm_srai_epi32(lo, 14), _mm_srai_epi32(hi, 14))); }
    for (; i < sw; i++) { int v = 8192; for (int q = 0; q < n; q++) v += at[q][i] * k[q]; row[i] = (uint16_t)(v >> 14); }
    uint16_t *o = d + j * dw; if (sw < 8) { memset(o, 0, 2u * dw); continue; } for (i = 0; i + 4 <= dw; i += 4) { __m128i v[4]; for (int q = 0; q < 4; q++) v[q] = _mm_madd_epi16(_mm_loadu_si128((const __m128i *)(row + x->from[i + q])), _mm_loadu_si128((const __m128i *)(x->k + (i + q) * 8))); __m128i a = _mm_add_epi32(_mm_unpacklo_epi32(v[0], v[1]), _mm_unpackhi_epi32(v[0], v[1])), b = _mm_add_epi32(_mm_unpacklo_epi32(v[2], v[3]), _mm_unpackhi_epi32(v[2], v[3])); a = _mm_add_epi32(_mm_unpacklo_epi64(a, b), _mm_unpackhi_epi64(a, b)); a = _mm_srai_epi32(_mm_add_epi32(a, half), 14); _mm_storel_epi64((__m128i *)(o + i), _mm_packs_epi32(a, a)); }
    for (; i < dw; i++) { int v = 8192; for (int q = 0; q < 8; q++) v += row[x->from[i] + q] * x->k[i * 8 + q]; o[i] = (uint16_t)(v >> 14); } }
  free(row);
}

// ---- the film ----
enum { ENTER, HELLO, PLUG, WORK, DONE, OFF, CLIPS }; typedef struct { const uint8_t *p; uint32_t len; } Clip; static Clip clips[CLIPS];
static struct { HANDLE th; CRITICAL_SECTION lock; Px *shown, *spare, *prev; double fadeAt; float fadeLong; int want, then, asked, stop, clip, frame, ready, calm; float cost, dec; } film;
static int32_t grain[128 * 64];
static void to_rgb(const uint16_t *Y, const uint16_t *U, const uint16_t *V, ptrdiff_t s, Px *d, int w, int h, unsigned seed) { // BT.709; the grain hides the steps between dark shades
  const __m128i z = _mm_setzero_si128(), o64 = _mm_set1_epi16(64), o512 = _mm_set1_epi16(512), kr = _mm_set1_epi32((1836 << 16) | 1192), kb = _mm_set1_epi32((2163 << 16) | 1192), kg = _mm_set1_epi32((int)((unsigned)(uint16_t)-218 << 16) | 1192), kv = _mm_set1_epi32((uint16_t)-546), full = _mm_set1_epi8((char)255);
  for (int j = 0; j < h; j++) { const uint16_t *y = Y + j * s, *u = U + j * s, *v = V + j * s; Px *o = d + j * w; const int32_t *g = grain + ((j * 7 + seed * 13) & 63) * 128; int off = (int)((seed * 37 + (unsigned)j * 29) & 63) & ~3; int i = 0;
    for (; i + 8 <= w; i += 8) {
      __m128i a = _mm_sub_epi16(_mm_loadu_si128((const __m128i *)(y + i)), o64), b = _mm_sub_epi16(_mm_loadu_si128((const __m128i *)(u + i)), o512), c = _mm_sub_epi16(_mm_loadu_si128((const __m128i *)(v + i)), o512); const int32_t *q = g + ((i + off) & 63); __m128i n0 = _mm_loadu_si128((const __m128i *)q), n1 = _mm_loadu_si128((const __m128i *)(q + 4));
#define TWO(k, x, y2) _mm_packs_epi32(_mm_srai_epi32(_mm_add_epi32(_mm_madd_epi16(_mm_unpacklo_epi16(x, y2), k), n0), 12), _mm_srai_epi32(_mm_add_epi32(_mm_madd_epi16(_mm_unpackhi_epi16(x, y2), k), n1), 12))
      __m128i R = TWO(kr, a, c), B = TWO(kb, a, b), G = _mm_packs_epi32(_mm_srai_epi32(_mm_add_epi32(_mm_add_epi32(_mm_madd_epi16(_mm_unpacklo_epi16(a, b), kg), _mm_madd_epi16(_mm_unpacklo_epi16(c, z), kv)), n0), 12), _mm_srai_epi32(_mm_add_epi32(_mm_add_epi32(_mm_madd_epi16(_mm_unpackhi_epi16(a, b), kg), _mm_madd_epi16(_mm_unpackhi_epi16(c, z), kv)), n1), 12));
      __m128i r8 = _mm_packus_epi16(R, R), g8 = _mm_packus_epi16(G, G), b8 = _mm_packus_epi16(B, B), bg = _mm_unpacklo_epi8(b8, g8), ra = _mm_unpacklo_epi8(r8, full); _mm_storeu_si128((__m128i *)(o + i), _mm_unpacklo_epi16(bg, ra)); _mm_storeu_si128((__m128i *)(o + i + 4), _mm_unpackhi_epi16(bg, ra)); }
    for (; i < w; i++) { int a = (y[i] - 64) * 1192 + g[i & 63], b = u[i] - 512, c = v[i] - 512; o[i].r = (uint8_t)clampf((float)((a + 1836 * c) >> 12), 0, 255); o[i].g = (uint8_t)clampf((float)((a - 218 * b - 546 * c) >> 12), 0, 255); o[i].b = (uint8_t)clampf((float)((a + 2163 * b) >> 12), 0, 255); o[i].a = 255; } }
}
static DWORD WINAPI film_run(void *x) {
  (void)x; Dav1dSettings set; dav1d_default_settings(&set); SYSTEM_INFO si; GetSystemInfo(&si); set.n_threads = si.dwNumberOfProcessors > 4 ? 4 : si.dwNumberOfProcessors > 1 ? 2 : 1; set.max_frame_delay = 1; Dav1dContext *c = NULL; if (dav1d_open(&c, &set) < 0) return 1;
  int asked = 0, clip = -1, then = -1, frame = 0; uint32_t at = 0; double next = now(); unsigned seed = 0; Weights wx = {0}, wy = {0}; uint16_t *part[3] = {0}; int direct = W == FW && H == FH; if (!direct) { wx = weigh(FW, W); wy = weigh(FH, H); for (int i = 0; i < 3; i++) part[i] = malloc(2u * W * H); }
  while (!film.stop) {
    EnterCriticalSection(&film.lock); if (asked != film.asked) { asked = film.asked; clip = film.want; then = film.then; frame = 0; at = 32; dav1d_flush(c); if (film.fadeLong > 0) { memcpy(film.prev, film.shown, sizeof(Px) * W * H); film.fadeAt = now(); } next = now(); } LeaveCriticalSection(&film.lock);
    if (clip < 0) { Sleep(4); continue; } if (film.calm && frame > 0 && clip != OFF) { Sleep(20); continue; } /* without movement: one picture, or the last one */
    if (at + 12 > clips[clip].len) { if (then < 0) { clip = -1; continue; } clip = then; frame = 0; at = 32; dav1d_flush(c); }
    const uint8_t *p = clips[clip].p + at; uint32_t n = p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24; at += 12 + n; Dav1dData d = {0}; uint8_t *b = dav1d_data_create(&d, n); if (!b) break; memcpy(b, p + 12, n); double t0 = now(); Dav1dPicture pic = {0}; int got = 0;
    while (d.sz) { int r = dav1d_send_data(c, &d); if (r < 0 && r != DAV1D_ERR(EAGAIN)) { dav1d_data_unref(&d); break; } if (!got && dav1d_get_picture(c, &pic) == 0) got = 1; } if (!got && dav1d_get_picture(c, &pic) == 0) got = 1;
    double t = now(); film.dec = film.dec * .95f + (float)(t - t0) * .05f; int late = (film.calm ? clip == OFF : t - next > 1 / 45.0) && at + 12 <= clips[clip].len; if (got && !late && pic.p.w == FW && pic.p.h == FH && pic.p.bpc == 10 && pic.p.layout == DAV1D_PIXEL_LAYOUT_I444) { ptrdiff_t s0 = pic.stride[0] / 2, s1 = pic.stride[1] / 2;
      if (direct) { if (s0 == s1) to_rgb(pic.data[0], pic.data[1], pic.data[2], s0, film.spare, W, H, seed++); } else { for (int i = 0; i < 3; i++) fit(pic.data[i], i ? s1 : s0, FW, part[i], W, H, &wx, &wy); to_rgb(part[0], part[1], part[2], W, film.spare, W, H, seed++); }
      film.cost = film.cost * .95f + (float)(now() - t0) * .05f; double w = next - now(); if (w > .001 && w < .1 && !film.calm) Sleep((DWORD)(w * 1000)); EnterCriticalSection(&film.lock); if (asked == film.asked) { Px *q = film.shown; film.shown = film.spare; film.spare = q; film.clip = clip; film.frame = frame; film.ready = 1; } LeaveCriticalSection(&film.lock); }
    if (got) dav1d_picture_unref(&pic); frame++; next += 1 / 60.0; if (now() - next > .25) next = now();
  }
  dav1d_close(&c); if (!direct) { unweigh(&wx); unweigh(&wy); for (int i = 0; i < 3; i++) free(part[i]); } return 0;
}
static void film_go(int clip, int then, float fade) { if (film.calm && then >= 0) clip = then; EnterCriticalSection(&film.lock); film.want = clip; film.then = then; film.fadeLong = fade; film.asked++; LeaveCriticalSection(&film.lock); }
static void film_open(void) { for (int i = 0; i < 128 * 64; i++) grain[i] = (i & 127) < 64 ? (int32_t)(((unsigned)rand() * 32768u + (unsigned)rand()) % 4096) : grain[i - 64]; film.shown = malloc(4u * W * H); film.spare = malloc(4u * W * H); film.prev = malloc(4u * W * H); for (int i = 0; i < W * H; i++) film.shown[i] = film.prev[i] = (Px){4, 6, 3, 255}; film.stop = 0; film.th = CreateThread(NULL, 0, film_run, NULL, 0, NULL); }
static void film_close(void) { film.stop = 1; if (film.th) { WaitForSingleObject(film.th, 3000); CloseHandle(film.th); film.th = NULL; } free(film.shown); free(film.spare); free(film.prev); film.shown = film.spare = film.prev = NULL; }

// the film's newest picture, blended out of the one before when the scene has just changed
static void lay_film(void) {
  EnterCriticalSection(&film.lock); float k = film.fadeLong > 0 && film.fadeAt > 0 ? (float)((now() - film.fadeAt) / film.fadeLong) : 1; if (k >= 1 || !film.ready) memcpy(back, film.ready ? film.shown : film.prev, 4u * W * H);
  else { int t = (int)(ease(k) * 256); const __m128i z = _mm_setzero_si128(), a = _mm_set1_epi16((short)(256 - t)), b = _mm_set1_epi16((short)t); int n = W * H, i = 0; for (; i + 4 <= n; i += 4) { __m128i p = _mm_loadu_si128((__m128i *)(film.prev + i)), q = _mm_loadu_si128((__m128i *)(film.shown + i)); _mm_storeu_si128((__m128i *)(back + i), _mm_packus_epi16(_mm_srli_epi16(_mm_add_epi16(_mm_mullo_epi16(_mm_unpacklo_epi8(p, z), a), _mm_mullo_epi16(_mm_unpacklo_epi8(q, z), b)), 8), _mm_srli_epi16(_mm_add_epi16(_mm_mullo_epi16(_mm_unpackhi_epi8(p, z), a), _mm_mullo_epi16(_mm_unpackhi_epi8(q, z), b)), 8))); } }
  LeaveCriticalSection(&film.lock);
}

// ---- shapes and words. Places in points, colours as 0xRRGGBB ----
enum { CREAM = 0xf5e9d0, DARK = 0x07130f, GREEN = 0x6fe0b4, CORAL = 0xff9a86 };
static inline void mix(Px *p, int c, float a) { int k = (int)(a * 256 + .5f); if (k <= 0) return; if (k > 256) k = 256; p->r += (uint8_t)((((c >> 16 & 255) - p->r) * k) >> 8); p->g += (uint8_t)((((c >> 8 & 255) - p->g) * k) >> 8); p->b += (uint8_t)((((c & 255) - p->b) * k) >> 8); }
static void ink(const Ink *n, float x, float y, int c, float a) { // y may lie between two rows: words that move do not tremble
  if (!n || !n->a || a <= .002f) return; int X = (int)floorf(x * S + .5f); float fy = y * S; int Y = (int)floorf(fy), k = (int)((fy - Y) * 256); if (k < 6) k = 0; if (k > 250) { k = 0; Y++; } int A = (int)(clampf(a, 0, 1) * 256);
  for (int j = 0; j <= n->h; j++) { int q = Y + j; if (q < 0 || q >= H) continue; const uint8_t *u = j < n->h ? n->a + j * n->w : NULL, *o = j ? n->a + (j - 1) * n->w : NULL; Px *d = back + q * W; for (int i = 0; i < n->w; i++) { int p = X + i; if (p < 0 || p >= W) continue; int v = ((u ? u[i] * (256 - k) : 0) + (o ? o[i] * k : 0)) >> 8; if (v) mix(d + p, c, (v * A) / 65280.f); } }
}
static float box_far(float x, float y, float w, float h, float r) { float qx = fabsf(x - w / 2) - w / 2 + r, qy = fabsf(y - h / 2) - h / 2 + r, ax = qx > 0 ? qx : 0, ay = qy > 0 ? qy : 0, in = qx > qy ? qx : qy; return sqrtf(ax * ax + ay * ay) + (in < 0 ? in : 0) - r; }
static void pill(float x, float y, float w, float h, float r, float line, int c, float a) { // line: only its edge, that thick
  if (a <= .002f) return; x *= S; y *= S; w *= S; h *= S; r *= S; line *= S; int x0 = (int)x - 2, x1 = (int)(x + w) + 3, y0 = (int)y - 2, y1 = (int)(y + h) + 3;
  for (int j = y0 < 0 ? 0 : y0; j < y1 && j < H; j++) for (int i = x0 < 0 ? 0 : x0; i < x1 && i < W; i++) { float d = box_far(i + .5f - x, j + .5f - y, w, h, r); if (line > 0) d = fabsf(d + line / 2) - line / 2; float k = clampf(.5f - d, 0, 1); if (k > 0) mix(back + j * W + i, c, k * a); }
}
static void stroke(const float *q, int n, float thick, float upto, int c, float a) { // a line through n points, drawn as far as upto (0..1)
  if (a <= .002f || upto <= 0) return; float all = 0; for (int i = 1; i < n; i++) all += hypotf(q[2 * i] - q[2 * i - 2], q[2 * i + 1] - q[2 * i - 1]); float left = all * upto, x0 = 1e9f, y0 = 1e9f, x1 = -1e9f, y1 = -1e9f, seg[16][4]; int m = 0;
  for (int i = 1; i < n && left > 0 && m < 16; i++) { float ax = q[2 * i - 2], ay = q[2 * i - 1], bx = q[2 * i], by = q[2 * i + 1], l = hypotf(bx - ax, by - ay), k = l > left ? left / l : 1; left -= l; bx = ax + (bx - ax) * k; by = ay + (by - ay) * k; seg[m][0] = ax * S; seg[m][1] = ay * S; seg[m][2] = bx * S; seg[m][3] = by * S; for (int e = 0; e < 4; e += 2) { if (seg[m][e] < x0) x0 = seg[m][e]; if (seg[m][e] > x1) x1 = seg[m][e]; if (seg[m][e + 1] < y0) y0 = seg[m][e + 1]; if (seg[m][e + 1] > y1) y1 = seg[m][e + 1]; } m++; }
  float t = thick * S / 2; for (int j = (int)(y0 - t - 1) < 0 ? 0 : (int)(y0 - t - 1); j < y1 + t + 2 && j < H; j++) for (int i = (int)(x0 - t - 1) < 0 ? 0 : (int)(x0 - t - 1); i < x1 + t + 2 && i < W; i++) { float best = 1e9f, px = i + .5f, py = j + .5f; for (int s = 0; s < m; s++) { float vx = seg[s][2] - seg[s][0], vy = seg[s][3] - seg[s][1], u = clampf(((px - seg[s][0]) * vx + (py - seg[s][1]) * vy) / (vx * vx + vy * vy + 1e-6f), 0, 1), d = hypotf(px - seg[s][0] - vx * u, py - seg[s][1] - vy * u); if (d < best) best = d; } mix(back + j * W + i, c, clampf(t + .5f - best, 0, 1) * a); }
}

// ---- the ring of light around the phone. The same light as in the program: a thin line, the part that is done, its glow, and the head that runs ahead ----
static struct { int n, *at; float *d, *a; } halo; static const float RX = 272.f, RY = 289.3f, RR = 224.6f, RU = 23.155f; // its centre, its radius, and one unit of the stage
static void halo_make(void) { free(halo.at); free(halo.d); free(halo.a); halo.at = malloc(sizeof(int) * W * H); halo.d = malloc(sizeof(float) * W * H); halo.a = malloc(sizeof(float) * W * H); halo.n = 0; float cx = RX * S, cy = RY * S, R = RR * S, u = RU * S; for (int j = 0; j < H; j++) for (int i = 0; i < W; i++) { float x = i + .5f - cx, y = j + .5f - cy, d = fabsf(hypotf(x, y) - R) / u; if (d > 1.5f) continue; float a = atan2f(x, -y); if (a < 0) a += 6.2831853f; halo.at[halo.n] = j * W + i; halo.d[halo.n] = d; halo.a[halo.n++] = a / 6.2831853f; } }
static void ring(float draw, float fill, float full, float k) {
  if (k <= .002f || draw <= 0) return; static float glow[1536]; if (!glow[0]) for (int i = 0; i < 1536; i++) glow[i] = expf(-i / 1024.f * 3.4f) * (1 - ease(i / 1024.f / 1.5f)); float px = 1 / (RU * S), t = (float)fmod(now(), 1000), beat = .86f + .14f * sinf(t * 2.4f), ha = fill * 6.2831853f, hx = RX * S + sinf(ha) * RR * S, hy = RY * S - cosf(ha) * RR * S;
  for (int n = 0; n < halo.n; n++) { float d = halo.d[n], a = halo.a[n], v = 0; if (a > draw) continue; v = clampf((.03f + px - d) / px, 0, 1) * .3f; if (a <= fill) { float b = fill - a, tail = b < 1 ? expf(-b * 5) : 0, body = clampf((.085f + px - d) / px, 0, 1), soft = full >= 1 ? 1 : full + (1 - full) * clampf(a / .035f, 0, 1); v += body * ((.62f + .38f * tail) * (1 - full) + full); v += glow[(int)(d * 1023.9f)] * soft * (full + (1 - full) * clampf(b / .016f, 0, 1)) * (.16f + .3f * tail * tail * (1 - full) + .06f * full); }
    if (v <= .004f) continue; Px *p = back + halo.at[n]; int lum = p->r; if (lum > 96) v *= clampf((150 - lum) / 54.f, 0, 1); /* the cable stands before the ring */ v *= k; mix(p, 0xfff1cf, v > 1 ? 1 : v); }
  if (full < 1 && fill > .0005f) { float r = 1.9f * RU * S; for (int j = (int)(hy - r); j < hy + r; j++) if (j >= 0 && j < H) for (int i = (int)(hx - r); i < hx + r; i++) if (i >= 0 && i < W) { float d = hypotf(i + .5f - hx, j + .5f - hy) * px; if (d > 1.9f) continue; float v = expf(-d * 2.1f) * .55f * beat * (1 - ease(d / 1.9f)) + clampf((.17f + px - d) / px, 0, 1); Px *p = back + j * W + i; mix(p, 0xfff6e2, clampf(v * k * (1 - full), 0, 1)); } }
}
