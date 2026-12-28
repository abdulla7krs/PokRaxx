// PokRaxx setup: puts the program on this computer and takes it away again. © 2027 Abdullah Al-Kharusi, AGPL-3.0-or-later
//   setup.exe [/S] [/D=folder] [/NODESK] [/LANG=ar|en]     Uninstall PokRaxx.exe [/S] [/WIPE]     /S: without a window; the exit code says how it went
#define COBJMACROS
#define INITGUID
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <windowsx.h>
#include <shellapi.h>
#include <mmsystem.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "work.h"
#include "draw.h"

// ---- what the file carries: the words and the film ----
static uint8_t *things; typedef struct { char lang[3], key[11]; int sc, w, h; const uint8_t *a; } Word; static Word *words; static int nwords;
static int read_things(void) { // [n]{name[12], at, len, raw} data…   the words are packed with zstd
  HANDLE f = CreateFileW(self, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, 0, NULL); if (f == INVALID_HANDLE_VALUE || !info.assetsLen) return 0; LARGE_INTEGER at; at.QuadPart = (LONGLONG)info.assets; SetFilePointerEx(f, at, NULL, FILE_BEGIN); things = malloc((size_t)info.assetsLen); DWORD n = 0; int ok = ReadFile(f, things, (DWORD)info.assetsLen, &n, NULL) && n == info.assetsLen; CloseHandle(f); if (!ok) return 0;
  static const char *film_names[CLIPS] = { "enter", "hello", "plug", "work", "done", "off" }; uint32_t c; memcpy(&c, things, 4); for (uint32_t i = 0; i < c; i++) { const uint8_t *e = things + 4 + i * 24; uint32_t v[3]; memcpy(v, e + 12, 12); for (int k = 0; k < CLIPS; k++) if (!strncmp((const char *)e, film_names[k], 12)) clips[k] = (Clip){ things + v[0], v[1] };
    if (!strncmp((const char *)e, "words", 12)) { uint8_t *b = malloc(v[2]); if (ZSTD_decompress(b, v[2], things + v[0], v[1]) != v[2]) return 0; uint32_t m; memcpy(&m, b, 4); nwords = (int)m; words = calloc(m, sizeof *words); for (uint32_t j = 0; j < m; j++) { const uint8_t *q = b + 4 + j * 24; uint16_t u[3]; uint32_t o; memcpy(words[j].lang, q, 2); memcpy(words[j].key, q + 2, 10); memcpy(u, q + 12, 6); memcpy(&o, q + 20, 4); words[j].sc = u[0]; words[j].w = u[1]; words[j].h = u[2]; words[j].a = b + 4 + m * 24 + o; } } }
  return words && clips[OFF].p != NULL;
}
static int ar = 1; typedef struct { char key[14]; Ink ink; } Made; static Made made[160]; static int nmade;
static Ink *word(const char *key) { // in the language of the window, at its size
  char full[14]; const char *l = !strcmp(key, "brand") || (key[0] == 'd' && key[1] && !key[2]) ? "xx" : ar ? "ar" : "en"; snprintf(full, sizeof full, "%s%s", l, key); for (int i = 0; i < nmade; i++) if (!strcmp(made[i].key, full)) return &made[i].ink; const Word *best = NULL; int want = (int)(S * 100 + .5f);
  for (int i = 0; i < nwords; i++) if (!strcmp(words[i].lang, l) && !strcmp(words[i].key, key) && (!best || (best->sc < want ? words[i].sc > best->sc : words[i].sc >= want && words[i].sc < best->sc))) best = &words[i]; if (!best || nmade >= 160) return NULL;
  Made *m = &made[nmade++]; strcpy(m->key, full); int w = (int)(best->w * S * 100 / best->sc + .5f), h = (int)(best->h * S * 100 / best->sc + .5f); if (best->sc == want) { w = best->w; h = best->h; } m->ink.w = w; m->ink.h = h; m->ink.a = malloc((size_t)w * h);
  if (best->sc == want) memcpy(m->ink.a, best->a, (size_t)w * h); else { uint16_t *s = malloc(2u * best->w * best->h), *d = malloc(2u * w * h); for (int i = 0; i < best->w * best->h; i++) s[i] = best->a[i] * 64; Weights x = weigh(best->w, w), y = weigh(best->h, h); fit(s, best->w, best->w, d, w, h, &x, &y); for (int i = 0; i < w * h; i++) { int v = d[i] / 64; m->ink.a[i] = (uint8_t)(v > 255 ? 255 : v); } unweigh(&x); unweigh(&y); free(s); free(d); }
  return &m->ink;
}
static Ink path_ink; static void path_make(void) { // the folder's name is the one thing Windows writes itself
  free(path_ink.a); int w = (int)(372 * S), h = (int)(24 * S); HDC d = CreateCompatibleDC(NULL); BITMAPINFO bi = { { sizeof(BITMAPINFOHEADER), w, -h, 1, 32, 0, 0, 0, 0, 0, 0 } }; uint32_t *p; HBITMAP b = CreateDIBSection(d, &bi, DIB_RGB_COLORS, (void **)&p, NULL, 0); HGDIOBJ o = SelectObject(d, b); HFONT f = CreateFontW(-(int)(14.5f * S), 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, 0, 0, ANTIALIASED_QUALITY, 0, L"Segoe UI"); HGDIOBJ q = SelectObject(d, f); SetTextColor(d, 0xffffff); SetBkMode(d, TRANSPARENT); wchar_t t[FAR_]; wcscpy(t, place); RECT r = { 0, 0, w, h }; DrawTextW(d, t, -1, &r, DT_SINGLELINE | DT_VCENTER | DT_PATH_ELLIPSIS | DT_NOPREFIX | (ar ? DT_RIGHT : DT_LEFT)); GdiFlush();
  path_ink.w = w; path_ink.h = h; path_ink.a = malloc((size_t)w * h); for (int i = 0; i < w * h; i++) path_ink.a[i] = (uint8_t)(p[i] >> 8 & 255); SelectObject(d, q); SelectObject(d, o); DeleteObject(f); DeleteObject(b); DeleteDC(d);
}

// ---- the pages ----
enum { START, OPENED, WORKING, READY, FAILED, ASKOUT, OUTING, GONE, PAGES }; enum { NONE, GO, QUIET, DESK, PLACE, OTHER, CLOSE, MIN, WIPE, SITE };
typedef struct { int what; const char *key; int id; float x, y, w, h; } Part; enum { HEAD, TEXT, NOTE, STEP, COUNT, BUTTON, LINK, TICK, FOLDER };
static Part parts[16]; static int nparts, page = -1, coming = -1, out, desk = 1, wipe, hot, down, focus, tabbed, fresh_page; static double pageAt, leaveAt, goAt, tickAt[2]; static float shown, warm[12]; static HWND win; static int calm, pulling, bar; static POINT grab; static double ringAt, ringEnd; static ITaskbarList3 *task; static const float COLX = 496, COLW = 400;
static void add(int what, const char *key, int id) { parts[nparts++] = (Part){ what, key, id, 0, 0, 0, 0 }; }
static void compose(void) { // which words a page has, and where they stand
  nparts = 0; int was = job.was; switch (page) {
    case START: add(HEAD, was ? "u_h" : "i_h", 0); add(TEXT, was ? "u_p" : "i_p", 0); if (!was) add(TICK, "o_desk", DESK); if (!was) add(FOLDER, "", 0); add(BUTTON, was ? "b_update" : "b_install", GO); if (!was) add(LINK, "q_place", PLACE); break;
    case OPENED: add(HEAD, "c_h", 0); add(TEXT, "c_p", 0); add(BUTTON, "b_shut", GO); add(LINK, "q_no", QUIET); break;
    case WORKING: add(HEAD, was ? "v_h" : "w_h", 0); add(COUNT, "", 0); add(STEP, "", 0); add(LINK, "q_stop", QUIET); break;
    case READY: add(HEAD, "d_h", 0); add(TEXT, job.desk ? "d_p" : "d_q", 0); add(BUTTON, "b_open", GO); add(LINK, "q_close", CLOSE); break;
    case FAILED: add(HEAD, "e_h", 0); add(TEXT, job.result == NOSPACE ? "e_space" : job.result == BADFILE ? "e_file" : "e_write", 0); if (job.result == BADFILE) add(BUTTON, "b_close", CLOSE); else { add(BUTTON, "b_again", GO); add(LINK, "q_place", PLACE); } break;
    case ASKOUT: add(HEAD, "x_h", 0); add(TEXT, "x_p", 0); add(TICK, "x_o", WIPE); add(NOTE, "x_n", 0); add(BUTTON, "b_del", GO); add(LINK, "q_no", CLOSE); break;
    case OUTING: add(HEAD, "y_h", 0); add(COUNT, "", 0); add(STEP, "", 0); break;
    case GONE: add(HEAD, "z_h", 0); add(TEXT, job.result == LEFT ? "z_e" : job.wipe ? "z_p" : "z_k", 0); add(BUTTON, "b_close", CLOSE); break; }
  float y = 0, x; int row = -1; for (int i = 0; i < nparts; i++) { Part *p = &parts[i]; const Ink *n = p->key[0] ? word(p->key) : NULL; float w = n ? n->w / S : COLW, h = n ? n->h / S : 0, gap = 0; switch (p->what) { case TEXT: gap = 10; break; case NOTE: gap = 14; break; case STEP: gap = 2; h = 34; break; case COUNT: gap = 14; h = 96; break; case TICK: gap = 26; w += 40; h = 34; break; case FOLDER: gap = 8; h = 24; break; case BUTTON: gap = 34; w += 64; h = 54; break; case LINK: h = 54; break; default: break; }
    if (p->what == LINK && row >= 0) { p->y = parts[row].y; p->w = w; p->h = h; p->x = ar ? parts[row].x - 28 - w : parts[row].x + parts[row].w + 28; row = i; continue; } if (p->what == LINK) gap = 30; y += i ? gap : 0; x = ar ? COLX + COLW - w : COLX + 24; p->x = x; p->y = y; p->w = w; p->h = h; y += h; row = p->what == BUTTON ? i : -1; }
  float top = 308 - y / 2; for (int i = 0; i < nparts; i++) parts[i].y += top; char t[40]; snprintf(t, sizeof t, "PokRaxx"); SetWindowTextW(win, page == ASKOUT || page == OUTING || page == GONE ? (ar ? L"حذف PokRaxx" : L"Uninstall PokRaxx") : page == READY ? (ar ? L"PokRaxx جاهز" : L"PokRaxx is ready") : (ar ? L"تثبيت PokRaxx" : L"PokRaxx setup"));
}
static void turn(int to) { if (page < 0) { page = to; pageAt = now(); compose(); } else { coming = to; leaveAt = now(); } focus = 0; }
static const Part *part_of(int id) { for (int i = 0; i < nparts; i++) if (parts[i].id == id) return &parts[i]; return NULL; }
static int shuts(void) { return page != WORKING && page != OUTING; }
static float by_x(const Ink *n) { return ar ? COLX + COLW - n->w / S : COLX + 24; }
static int at_point(float x, float y) { if (y > 548 && y < 584) { const Ink *n = word("by"); if (n && x > by_x(n) && x < by_x(n) + n->w / S) return SITE; } if (y < 52) { if (x > LW - 52) return shuts() ? CLOSE : NONE; if (x > LW - 98) return MIN; const Ink *n = word("other"); if (n && x > LW - 116 - n->w / S - 8 && x < LW - 104 && page != WORKING && page != OUTING) return OTHER; } if (coming >= 0) return NONE; for (int i = 0; i < nparts; i++) { Part *p = &parts[i]; float m = p->what == LINK ? 8 : 0; if (p->id && x >= p->x - m && x <= p->x + p->w + m && y >= p->y && y <= p->y + p->h) return p->id; } return NONE; }

static void start_job(void) { job.desk = desk; job.wipe = wipe; job.lang = ar ? 1 : 2; job_go(out); shown = 0; goAt = ringAt = now(); ringEnd = 0; film_go(out ? OFF : PLUG, out ? -1 : WORK, .32f); turn(out ? OUTING : WORKING); }
static void relabel(void) { for (int i = 0; i < nmade; i++) free(made[i].ink.a); nmade = 0; path_make(); compose(); }
static void choose(void) { IFileOpenDialog *d; if (FAILED(CoCreateInstance(&CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER, &IID_IFileOpenDialog, (void **)&d))) return; DWORD o; IFileOpenDialog_GetOptions(d, &o); IFileOpenDialog_SetOptions(d, o | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM); if (SUCCEEDED(IFileOpenDialog_Show(d, win))) { IShellItem *i; if (SUCCEEDED(IFileOpenDialog_GetResult(d, &i))) { wchar_t *p; if (SUCCEEDED(IShellItem_GetDisplayName(i, SIGDN_FILESYSPATH, &p))) { if (wcslen(p) < 200) { const wchar_t *e = wcsrchr(p, L'\\'); if (e && !_wcsicmp(e + 1, NAME)) wcscpy(place, p); else join(place, p, NAME); } CoTaskMemFree(p); } IShellItem_Release(i); } } IFileOpenDialog_Release(d); job.was = in_it(place, EXE); path_make(); if (page == FAILED || job.was) turn(START); }
static void act(int id) {
  if (coming >= 0 && id != MIN && id != CLOSE && id != SITE) return; switch (id) {
    case MIN: ShowWindow(win, SW_MINIMIZE); break; case CLOSE: if (shuts()) DestroyWindow(win); break; case OTHER: ar = !ar; relabel(); pageAt = now(); break;
    case DESK: desk = !desk; tickAt[0] = now(); break; case WIPE: wipe = !wipe; tickAt[1] = now(); break; case PLACE: choose(); break;
    case SITE: ShellExecuteW(NULL, L"open", L"https://abdullahkrs.com/", NULL, NULL, SW_SHOWNORMAL); break;
    case QUIET: if (page == WORKING) job.stop = 1; else if (page == OPENED) turn(START); break;
    case GO: if (page == READY) { wchar_t p[FAR_]; join(p, place, EXE); ShellExecuteW(NULL, L"open", p, NULL, place, SW_SHOWNORMAL); DestroyWindow(win); } else if (page == START || page == FAILED || page == ASKOUT) { if (app_open()) turn(OPENED); else start_job(); } else if (page == OPENED) start_job(); break; }
}

// ---- one picture ----
static double page_cost, ownAt; // ownAt: when the window appeared
static void draw_part(const Part *p, float k, float lift, double t) {
  float a = k; switch (p->what) {
    case HEAD: ink(word(p->key), p->x, p->y + lift, CREAM, a); break; case TEXT: ink(word(p->key), p->x, p->y + lift, CREAM, a * .72f); break; case NOTE: ink(word(p->key), p->x, p->y + lift, CREAM, a * .5f); break;
    case FOLDER: ink(&path_ink, ar ? COLX + COLW - 372 : COLX + 26, p->y + lift, CREAM, a * .5f); break;
    case STEP: { static const char *in[4] = { "s_0", "s_1", "s_2", "s_3" }, *un[2] = { "y_1", "y_2" }; static int was = -1, is = -1; static double since; int s = 0; for (int i = 1; i <= job.step && i < 4; i++) if (job.from[i] <= shown * 10000 + 1) s = i; if (s != is) { was = is; is = s; since = t; } float e = slow((float)(t - since) / .7f); const Ink *n = word(out ? un[is] : in[is]); if (n) ink(n, ar ? COLX + COLW - n->w / S : COLX + 24, p->y + lift + 14 * (1 - e), CREAM, a * .72f * e); if (was >= 0 && was != is && e < 1) { const Ink *o = word(out ? un[was] : in[was]); if (o) ink(o, ar ? COLX + COLW - o->w / S : COLX + 24, p->y + lift - 14 * e, CREAM, a * .72f * (1 - e)); } break; }
    case COUNT: { int v = (int)(shown * 100 + .5f); char q[8]; snprintf(q, sizeof q, "%d", v); const Ink *g[4]; int n = 0; float w = 0; for (char *c = q; *c && n < 3; c++) { char key[3] = { 'd', *c, 0 }; g[n] = word(key); if (g[n]) w += g[n++]->w / S; } g[n] = word("dp"); if (g[n]) w += g[n++]->w / S + 6; float x = ar ? COLX + COLW - w : COLX + 24; for (int i = 0; i < n; i++) { if (i == n - 1) x += 6; ink(g[i], x, p->y + lift, CREAM, a); x += g[i]->w / S; } break; }
    case BUTTON: { float h = warm[p->id], d = down == p->id ? 1.f : 0.f, g = 2.5f * h - 1.5f * d; pill(p->x - g, p->y - g * .5f + lift, p->w + 2 * g, p->h + g, 27, 0, h > .5f ? 0xfff6e3 : CREAM, a); const Ink *n = word(p->key); if (n) ink(n, p->x + (p->w - n->w / S) / 2, p->y + (p->h - n->h / S) / 2 + lift, DARK, a); break; }
    case LINK: { const Ink *n = word(p->key); if (!n) break; float y = p->y + (p->h - n->h / S) / 2; ink(n, p->x, y + lift, CREAM, a * (.68f + .32f * warm[p->id])); pill(p->x + 5, y + n->h / S + lift, p->w - 10, 1, .5f, 0, CREAM, a * (.2f + .5f * warm[p->id])); break; }
    case TICK: { int on = p->id == DESK ? desk : wipe; double at = tickAt[p->id == WIPE]; float e = at > 0 ? slow((float)(t - at) / .45f) : 1, f = on ? e : 1 - e; const Ink *n = word(p->key); float bx = ar ? p->x + p->w - 26 : p->x + 2, by = p->y + 5 + lift; pill(bx, by, 24, 24, 7, 2, CREAM, a * (.5f + .4f * warm[p->id])); pill(bx, by, 24, 24, 7, 0, CREAM, a * f); float q[6] = { bx + 6.2f, by + 12.6f, bx + 10.4f, by + 16.8f, bx + 17.8f, by + 8.2f }; stroke(q, 3, 2.4f, on ? e : 1, DARK, a * f); if (n) ink(n, ar ? p->x + p->w - 40 - n->w / S : p->x + 38, p->y + (p->h - n->h / S) / 2 + lift, CREAM, a * .86f); break; } }
  if (tabbed && focus == p->id && p->id) pill(p->x - 6, p->y - 5 + lift, p->w + 12, p->h + 10, p->what == BUTTON ? 32 : 9, 2, GREEN, a);
}
static void picture(void) {
  double t = now(); static double last; float dt = clampf((float)(t - last), 0, .1f); last = t; for (int i = 0; i < 12; i++) warm[i] += ((hot == i ? 1.f : 0.f) - warm[i]) * (1 - expf(-dt * 13));
  if (coming >= 0 && t - leaveAt > .26) { page = coming; coming = -1; pageAt = t; compose(); }
  // how far the work is, never faster than the cable can be plugged in
  if (page == WORKING || page == OUTING || goAt > 0) { float real = job.done / 10000.f, may = goAt > 0 ? (float)(t - goAt - (out ? .5 : 2.1)) / (out ? 2.6f : 3.4f) : 0, to = clampf(real < may ? real : may, 0, 1); if (to < shown && !job.busy) to = shown; shown += (to - shown) * (1 - expf(-dt * 7)); if (to >= 1 && shown > .995f) shown = 1; }
  if ((page == WORKING || page == OUTING) && coming < 0 && !job.busy) { if (job.result == STOPPED) { goAt = 0; ringEnd = t; film_go(HELLO, HELLO, .5f); turn(START); } else if (job.result && job.result != LEFT) { goAt = 0; ringEnd = t; film_go(HELLO, HELLO, .5f); turn(FAILED); } else if (shown >= 1 && !fresh_page) { fresh_page = 1; leaveAt = t; } if (fresh_page && t - leaveAt > (out ? .5 : .75)) { fresh_page = 0; if (!out) { film_go(DONE, WORK, .3f); ringEnd = t + .25; if (GetForegroundWindow() != win) FlashWindow(win, TRUE); } turn(out ? GONE : READY); } }
  static float whole; whole = shown >= 1 ? clampf(whole + dt / .45f, 0, 1) : 0;
  lay_film();
  if (!out && ringAt > 0) { float k = ringEnd > 0 ? 1 - ease((float)(t - ringEnd) / .8f) : 1, since = (float)(t - ringAt) - (calm ? 0 : 1); if (k > 0) ring(calm ? 1.004f : ease(since / 1.5f) * 1.004f, shown, whole, k * clampf(since / .4f, 0, 1)); else ringAt = 0; }
  if (task) { int v = page == WORKING || page == OUTING ? 1 + (int)(shown * 999) : 0; if (v != bar) { if (!v) ITaskbarList3_SetProgressState(task, win, TBPF_NOPROGRESS); else ITaskbarList3_SetProgressValue(task, win, v, 1000); bar = v; } }
  // the bar at the top
  const Ink *b = word("brand"), *o = word("other"); float in = slow((float)(t - pageAt) / 1.1f), first = page >= 0 ? 1 : 0; (void)in; if (b) ink(b, 24, 14, CREAM, .92f * first); if (o && page != WORKING && page != OUTING) ink(o, LW - 116 - o->w / S, 27 - o->h / S / 2, CREAM, .6f + .4f * warm[OTHER]);
  const Ink *by = word("by"); if (by) ink(by, by_x(by), 566 - by->h / S / 2, CREAM, (.34f + .4f * warm[SITE]) * clampf((float)(t - ownAt) / .9f, 0, 1));
  { float c = .55f + .45f * warm[CLOSE], q[4] = { LW - 32, 21, LW - 21, 32 }, r[4] = { LW - 21, 21, LW - 32, 32 }; if (!shuts()) c = .16f; stroke(q, 2, 1.6f, 1, CREAM, c); stroke(r, 2, 1.6f, 1, CREAM, c); float m[4] = { LW - 76, 27, LW - 64, 27 }; stroke(m, 2, 1.6f, 1, CREAM, .55f + .45f * warm[MIN]); }
  float leave = coming >= 0 ? 1 - ease((float)(t - leaveAt) / .24f) : 1; for (int i = 0, line = 0; i < nparts; i++) { float e = calm ? clampf((float)(t - pageAt) / .15f, 0, 1) : slow(((float)(t - pageAt) - .06f - .075f * line) / 1.05f); if (!(parts[i].what == BUTTON && i + 1 < nparts && parts[i + 1].what == LINK)) line++; draw_part(&parts[i], e * leave, calm ? 0 : 22 * (1 - e) - 8 * (1 - leave), t); }
}

// ---- the window ----
static void canvas_make(HWND w) { UINT dpi = GetDpiForWindow(w); S = (dpi ? dpi : 96) / 96.f; MONITORINFO m = { .cbSize = sizeof m }; if (GetMonitorInfoW(MonitorFromWindow(w, MONITOR_DEFAULTTOPRIMARY), &m)) { float a = (m.rcWork.right - m.rcWork.left) * .94f / LW, b = (m.rcWork.bottom - m.rcWork.top) * .94f / LH; if (S > a) S = a; if (S > b) S = b; } W = (int)(LW * S + .5f); H = (int)(LH * S + .5f); W &= ~1; H &= ~1; BITMAPINFO bi = { { sizeof(BITMAPINFOHEADER), W, -H, 1, 32, 0, 0, 0, 0, 0, 0 } }; if (memdc) { SelectObject(memdc, oldbmp); DeleteObject(dib); } else memdc = CreateCompatibleDC(NULL); dib = CreateDIBSection(memdc, &bi, DIB_RGB_COLORS, (void **)&back, NULL, 0); oldbmp = SelectObject(memdc, dib); for (int i = 0; i < W * H; i++) back[i] = (Px){ 4, 6, 3, 255 }; for (int i = 0; i < nmade; i++) free(made[i].ink.a); nmade = 0; halo_make(); path_make(); }
static void show(HWND w) { HDC d = GetDC(w); BitBlt(d, 0, 0, W, H, memdc, 0, 0, SRCCOPY); ReleaseDC(w, d); }
static LRESULT CALLBACK proc(HWND w, UINT m, WPARAM a, LPARAM b) {
  switch (m) {
    case WM_ERASEBKGND: return 1; case WM_PAINT: { PAINTSTRUCT p; HDC d = BeginPaint(w, &p); if (memdc) BitBlt(d, 0, 0, W, H, memdc, 0, 0, SRCCOPY); EndPaint(w, &p); return 0; }
    case WM_NCHITTEST: { return HTCLIENT; }
    case WM_MOUSEMOVE: { if (pulling) { POINT p; GetCursorPos(&p); SetWindowPos(w, NULL, p.x - grab.x, p.y - grab.y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE); return 0; } hot = at_point(GET_X_LPARAM(b) / S, GET_Y_LPARAM(b) / S); TRACKMOUSEEVENT t = { sizeof t, TME_LEAVE, w, 0 }; TrackMouseEvent(&t); return 0; } case WM_MOUSELEAVE: hot = 0; return 0;
    case WM_SETCURSOR: if (LOWORD(b) == HTCLIENT) { SetCursor(LoadCursorW(NULL, (const wchar_t *)(hot ? IDC_HAND : IDC_ARROW))); return TRUE; } break;
    case WM_LBUTTONDOWN: down = at_point(GET_X_LPARAM(b) / S, GET_Y_LPARAM(b) / S); tabbed = 0; if (!down) { pulling = 1; grab.x = GET_X_LPARAM(b); grab.y = GET_Y_LPARAM(b); } SetCapture(w); return 0; case WM_CAPTURECHANGED: pulling = 0; return 0; case WM_LBUTTONUP: { int d = down; down = 0; ReleaseCapture(); if (d && d == at_point(GET_X_LPARAM(b) / S, GET_Y_LPARAM(b) / S)) act(d); return 0; }
    case WM_KEYDOWN: if (a == VK_ESCAPE) { if (page == WORKING) act(QUIET); else act(CLOSE); } else if (a == VK_TAB) { int l[8], n = 0, at = -1; for (int i = 0; i < nparts; i++) if (parts[i].id) { if (parts[i].id == focus) at = n; l[n++] = parts[i].id; } if (n) { int back_ = GetKeyState(VK_SHIFT) < 0; focus = l[at < 0 ? (back_ ? n - 1 : 0) : (at + (back_ ? n - 1 : 1)) % n]; tabbed = 1; } } else if (a == VK_RETURN || a == VK_SPACE) { if (focus && part_of(focus)) act(focus); else if (a == VK_RETURN && part_of(GO)) act(GO); } return 0;
    case WM_DPICHANGED: { film_close(); RECT *r = (RECT *)b; canvas_make(w); SetWindowPos(w, NULL, r->left, r->top, W, H, SWP_NOZORDER | SWP_NOACTIVATE); int c = film.clip; film_open(); film_go(c == PLUG || c == DONE ? WORK : c == ENTER ? HELLO : c, c == OFF ? -1 : c == PLUG || c == DONE ? WORK : c == ENTER ? HELLO : c, 0); compose(); return 0; }
    case WM_CLOSE: if (shuts()) DestroyWindow(w); return 0; case WM_QUERYENDSESSION: return TRUE; case WM_DESTROY: PostQuitMessage(0); return 0; }
  return DefWindowProcW(w, m, a, b);
}
static void save_picture(const wchar_t *dir, int n) { wchar_t p[FAR_]; _snwprintf(p, FAR_, L"%ls\\%04d.bmp", dir, n); HANDLE f = CreateFileW(p, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL); if (f == INVALID_HANDLE_VALUE) return; BITMAPFILEHEADER h = { 0x4d42, 54 + 4 * W * H, 0, 0, 54 }; BITMAPINFOHEADER i = { 40, W, -H, 1, 32, 0, 0, 0, 0, 0, 0 }; DWORD o; WriteFile(f, &h, 14, &o, NULL); WriteFile(f, &i, 40, &o, NULL); WriteFile(f, back, 4 * W * H, &o, NULL); CloseHandle(f); }

// ---- the uninstaller works from a copy of itself, or it could not delete its own folder ----
static int move_out(int silent) { wchar_t t[FAR_], p[FAR_], q[2 * FAR_]; GetTempPathW(FAR_, t); WIN32_FIND_DATAW f; join(p, t, L"PokRaxx-uninstall-*.exe"); HANDLE h = FindFirstFileW(p, &f); if (h != INVALID_HANDLE_VALUE) { do { join(p, t, f.cFileName); DeleteFileW(p); } while (FindNextFileW(h, &f)); FindClose(h); } _snwprintf(q, FAR_, L"PokRaxx-uninstall-%lu.exe", GetCurrentProcessId()); join(p, t, q); if (!CopyFileW(self, p, FALSE)) return 0; _snwprintf(q, 2 * FAR_, L"\"%ls\" /FROM=\"%ls\"%ls%ls%ls", p, place, silent ? L" /S" : L"", wipe ? L" /WIPE" : L"", ar ? L" /LANG=ar" : L" /LANG=en"); STARTUPINFOW s = { .cb = sizeof s }; PROCESS_INFORMATION i; if (!CreateProcessW(p, q, NULL, NULL, FALSE, 0, NULL, t, &s, &i)) return 0; if (silent) { WaitForSingleObject(i.hProcess, INFINITE); DWORD c = 1; GetExitCodeProcess(i.hProcess, &c); ExitProcess(c); } AllowSetForegroundWindow(i.dwProcessId); return 1; }

int WINAPI wWinMain(HINSTANCE me, HINSTANCE x, wchar_t *line, int how) {
  (void)x; (void)line; (void)how; info = *(const Info *)&INFO; GetModuleFileNameW(NULL, self, FAR_); int argc; wchar_t **argv = CommandLineToArgvW(GetCommandLineW(), &argc); wchar_t from[FAR_] = L"", shots[FAR_] = L"", want[FAR_] = L""; ULONG n = 0, c = 256; wchar_t langs[256]; ar = 0; if (GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &n, langs, &c) && n) ar = !_wcsnicmp(langs, L"ar", 2); int silent = 0; if (said_lang() >= 0) ar = said_lang();
  for (int i = 1; i < argc; i++) { wchar_t *a = argv[i]; if (!_wcsicmp(a, L"/S")) silent = 1; else if (!_wcsicmp(a, L"/WIPE")) wipe = 1; else if (!_wcsicmp(a, L"/NODESK")) desk = 0; else if (!_wcsnicmp(a, L"/D=", 3) && wcslen(a) < 240) wcscpy(want, a + 3); else if (!_wcsnicmp(a, L"/FROM=", 6) && wcslen(a) < FAR_) wcscpy(from, a + 6); else if (!_wcsnicmp(a, L"/LANG=", 6)) ar = !_wcsicmp(a + 6, L"ar"); else if (!_wcsnicmp(a, L"/SHOTS=", 7) && wcslen(a) < FAR_) wcscpy(shots, a + 7); }
  out = info.payloadLen == 0; CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
  if (out) { if (from[0]) wcscpy(place, from); else { wcscpy(place, self); wchar_t *s = wcsrchr(place, L'\\'); if (s) *s = 0; } if (!in_it(place, L"files.lst")) return 2; if (!from[0]) return move_out(silent) ? 0 : 1; SetCurrentDirectoryW(L"C:\\"); }
  else { wchar_t d[FAR_]; folder(CSIDL_LOCAL_APPDATA, d); join(place, d, L"Programs\\" NAME); wchar_t old[FAR_]; if (entries(old, 0)) { wcscpy(place, old); const wchar_t *e = wcsrchr(place, L'\\'); if (e && !_wcsicmp(e + 1, NAME)) wcscpy(wcsrchr(place, L'\\') + 1, NAME); job.was = 1; } if (want[0]) { const wchar_t *e = wcsrchr(want, L'\\'); if (e && !_wcsicmp(e + 1, NAME)) wcscpy(place, want); else join(place, want, NAME); job.was = in_it(place, EXE); } if (job.was) { wchar_t p[FAR_], q[FAR_]; folder(CSIDL_DESKTOPDIRECTORY, p); join(q, p, NAME L".lnk"); desk = desk && is_there(q); } }
  if (silent) { job.desk = desk; job.wipe = wipe; int r = out ? take_out() : put_in(); return r; }
  HANDLE only = CreateMutexW(NULL, TRUE, out ? L"PokRaxxUninstall" : L"PokRaxxSetup"); if (only && GetLastError() == ERROR_ALREADY_EXISTS) { HWND w = FindWindowW(L"PokRaxxSetupWindow", NULL); if (w) { ShowWindow(w, SW_RESTORE); SetForegroundWindow(w); } return 0; }
  if (!read_things()) { MessageBoxW(NULL, ar ? L"هذا الملف ناقص أو تالف. نزّله من جديد." : L"This file is incomplete or damaged. Download it again.", NAME, MB_OK); return BADFILE; }
  WNDCLASSEXW k = { .cbSize = sizeof k, .style = CS_DBLCLKS, .lpfnWndProc = proc, .hInstance = me, .hIcon = LoadIconW(me, MAKEINTRESOURCEW(1)), .hIconSm = LoadIconW(me, MAKEINTRESOURCEW(1)), .hCursor = LoadCursorW(NULL, (const wchar_t *)IDC_ARROW), .hbrBackground = CreateSolidBrush(RGB(3, 6, 4)), .lpszClassName = L"PokRaxxSetupWindow" }; RegisterClassExW(&k);
  win = CreateWindowExW(WS_EX_APPWINDOW, k.lpszClassName, NAME, WS_POPUP | WS_SYSMENU | WS_MINIMIZEBOX, 0, 0, LW, LH, NULL, NULL, me, NULL); if (!win) return 1; canvas_make(win); MONITORINFO m = { .cbSize = sizeof m }; GetMonitorInfoW(MonitorFromWindow(win, MONITOR_DEFAULTTOPRIMARY), &m); SetWindowPos(win, NULL, (m.rcWork.left + m.rcWork.right - W) / 2, (m.rcWork.top + m.rcWork.bottom - H) / 2, W, H, SWP_NOZORDER | SWP_NOACTIVATE);
  HRESULT(WINAPI * dwm)(HWND, DWORD, LPCVOID, DWORD) = NULL; HRESULT(WINAPI * flush)(void) = NULL; HMODULE dl = LoadLibraryExW(L"dwmapi.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32); if (dl) { dwm = (void *)GetProcAddress(dl, "DwmSetWindowAttribute"); flush = (void *)GetProcAddress(dl, "DwmFlush"); } if (dwm) { int round_ = 2, dark = 1; dwm(win, 33, &round_, 4); dwm(win, 20, &dark, 4); }
  BOOL moves = TRUE; SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &moves, 0); calm = !moves; film.calm = calm; if (SUCCEEDED(CoCreateInstance(&CLSID_TaskbarList, NULL, CLSCTX_INPROC_SERVER, &IID_ITaskbarList3, (void **)&task)) && FAILED(ITaskbarList3_HrInit(task))) { ITaskbarList3_Release(task); task = NULL; } timeBeginPeriod(1);
  InitializeCriticalSection(&film.lock); film_open(); if (out) film_go(WORK, WORK, .9f); else film_go(ENTER, HELLO, 0); turn(out ? ASKOUT : START); pageAt = now() + (out ? .35 : .95); ownAt = pageAt + .5; ShowWindow(win, SW_SHOW); SetForegroundWindow(win);
  double t0 = now(), next = t0; int shot = 0; MSG g; for (int run = 1; run;) { while (PeekMessageW(&g, NULL, 0, 0, PM_REMOVE)) { if (g.message == WM_QUIT) { run = 0; break; } TranslateMessage(&g); DispatchMessageW(&g); } if (!run) break; if (IsIconic(win)) { Sleep(40); continue; }
    double c0 = now(); picture(); show(win); page_cost = page_cost * .95 + (now() - c0) * .05; if (shots[0] && now() - t0 >= shot * .25) save_picture(shots, shot++); if (flush) flush(); next += 1 / 62.0; double w = next - now(); if (w > .001) Sleep((DWORD)(w * 1000)); else if (w < -.1) next = now(); }
  if (shots[0]) { wchar_t p[FAR_], q[100]; join(p, shots, L"speed.txt"); HANDLE f = CreateFileW(p, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL); int l = _snwprintf(q, 100, L"film %d us a picture, %d of them unpacking, page %d us, size %d x %d", (int)(film.cost * 1e6f), (int)(film.dec * 1e6f), (int)(page_cost * 1e6), W, H); char u[100]; WideCharToMultiByte(CP_UTF8, 0, q, l + 1, u, 100, NULL, NULL); DWORD o; WriteFile(f, u, (DWORD)strlen(u), &o, NULL); CloseHandle(f); }
  film_close(); if (job.busy) { job.stop = 1; WaitForSingleObject(job.th, 20000); } return 0;
}
