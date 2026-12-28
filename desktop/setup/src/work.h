// What the setup does on the computer: only for this user, only in one folder called PokRaxx, and every file it writes is on a list, so that taking it away again
// deletes exactly these. No administrator, no service, nothing at start-up.
#include <bcrypt.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <propvarutil.h>
#include <tlhelp32.h>
#include "zstd.h"

#define NAME L"PokRaxx"
#define EXE L"PokRaxx.exe"
#define UNEXE L"Uninstall PokRaxx.exe"
#define KEY L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PokRaxx"
#define FAR_ 1200
typedef struct { char magic[24]; uint64_t assets, assetsLen, payload, payloadLen, raw; uint32_t files, pad; uint8_t sha[32]; char version[24]; } Info;
__attribute__((used)) static volatile Info INFO = { "PokRaxx setup list 0001", 0, 0, 0, 0, 0, 0, 0, {0}, "" };
static Info info;
enum { OK = 0, NOSPACE, NOWRITE, BADFILE, STOPPED, LEFT };
static struct { volatile LONG done, step, result, stop, busy; HANDLE th; int desk, wipe, was, lang; volatile LONG from[4]; } job; // done: 0..10000
static void step(int k) { if (job.step != k || !k) { job.from[k] = job.done; job.step = k; } } // from: how far the work was when the step began, so the words go with the ring
static wchar_t self[FAR_], place[FAR_];

static void join(wchar_t *o, const wchar_t *a, const wchar_t *b) { size_t n = wcslen(a); if (n && (a[n - 1] == L'\\' || a[n - 1] == L'/')) n--; _snwprintf(o, FAR_, L"%.*ls\\%ls", (int)n, a, b); o[FAR_ - 1] = 0; }
static int is_there(const wchar_t *p) { return GetFileAttributesW(p) != INVALID_FILE_ATTRIBUTES; }
static int in_it(const wchar_t *dir, const wchar_t *f) { wchar_t p[FAR_]; join(p, dir, f); return is_there(p); }
static int empty_dir(const wchar_t *d) { wchar_t p[FAR_]; join(p, d, L"*"); WIN32_FIND_DATAW f; HANDLE h = FindFirstFileW(p, &f); if (h == INVALID_HANDLE_VALUE) return 1; int n = 0; do if (wcscmp(f.cFileName, L".") && wcscmp(f.cFileName, L"..")) n++; while (!n && FindNextFileW(h, &f)); FindClose(h); return !n; }
static void folder(int which, wchar_t *o) { o[0] = 0; SHGetFolderPathW(NULL, which, NULL, 0, o); }
static void make_dirs(wchar_t *p) { for (wchar_t *q = p + 3; *q; q++) if (*q == L'\\') { *q = 0; CreateDirectoryW(p, NULL); *q = L'\\'; } }
// a folder this setup has made itself: everything in it goes. Links are taken away, never followed
static int drop_tree(const wchar_t *d) { wchar_t p[FAR_]; join(p, d, L"*"); WIN32_FIND_DATAW f; HANDLE h = FindFirstFileW(p, &f); int good = 1; if (h != INVALID_HANDLE_VALUE) { do { if (!wcscmp(f.cFileName, L".") || !wcscmp(f.cFileName, L"..")) continue; join(p, d, f.cFileName); if (f.dwFileAttributes & FILE_ATTRIBUTE_READONLY) SetFileAttributesW(p, FILE_ATTRIBUTE_NORMAL); if (f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) good &= f.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT ? RemoveDirectoryW(p) : drop_tree(p); else good &= DeleteFileW(p); } while (FindNextFileW(h, &f)); FindClose(h); } return RemoveDirectoryW(d) && good; }

// ---- what of ours is open ----
static int each_open(const wchar_t *dir, int (*f)(DWORD pid, const wchar_t *exe, void *x), void *x) {
  int n = 0; size_t l = wcslen(dir); HANDLE s = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0); PROCESSENTRY32W e = { .dwSize = sizeof e }; if (s == INVALID_HANDLE_VALUE) return 0; if (Process32FirstW(s, &e)) do { if (e.th32ProcessID == GetCurrentProcessId()) continue; HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, e.th32ProcessID); if (!h) continue; wchar_t p[FAR_]; DWORD c = FAR_; if (QueryFullProcessImageNameW(h, 0, p, &c) && !_wcsnicmp(p, dir, l) && p[l] == L'\\') n += f(e.th32ProcessID, p + l + 1, x); CloseHandle(h); } while (Process32NextW(s, &e)); CloseHandle(s); return n;
}
static int is_app(DWORD pid, const wchar_t *exe, void *x) { (void)pid; (void)x; return !_wcsicmp(exe, EXE); }
static BOOL CALLBACK shut_window(HWND w, LPARAM pid) { DWORD p = 0; GetWindowThreadProcessId(w, &p); if (p == (DWORD)pid && IsWindowVisible(w)) PostMessageW(w, WM_CLOSE, 0, 0); return TRUE; }
static int ask_shut(DWORD pid, const wchar_t *exe, void *x) { (void)x; if (!_wcsicmp(exe, EXE)) EnumWindows(shut_window, (LPARAM)pid); return 1; }
static int do_shut(DWORD pid, const wchar_t *exe, void *x) { (void)exe; (void)x; HANDLE h = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, FALSE, pid); if (h) { TerminateProcess(h, 0); WaitForSingleObject(h, 3000); CloseHandle(h); } return 1; }
static int one(DWORD pid, const wchar_t *exe, void *x) { (void)pid; (void)exe; (void)x; return 1; }
static int app_open(void) { return each_open(place, is_app, NULL) > 0; }
static void shut_all(void) { each_open(place, ask_shut, NULL); for (int i = 0; i < 50 && app_open(); i++) Sleep(100); if (each_open(place, one, NULL)) { each_open(place, do_shut, NULL); Sleep(200); } }

// ---- unpacking: a tar inside zstd, at the end of this very file ----
typedef struct { const wchar_t *dir; HANDLE f; uint64_t left; int pad; uint8_t head[512]; int have, end, bad; uint64_t done; uint32_t files; } Tar;
static int safe_name(const char *s) { if (!*s || *s == '/' || *s == '\\' || strchr(s, ':')) return 0; for (const char *p = s; p; p = strchr(p, '/'), p = p ? p + 1 : NULL) if (p[0] == '.' && p[1] == '.' && (p[2] == '/' || !p[2])) return 0; return 1; }
static void tar_feed(Tar *t, const uint8_t *b, size_t n) {
  while (n && !t->bad) {
    if (t->left) { DWORD w = (DWORD)(t->left < n ? t->left : n), o = 0; if (!WriteFile(t->f, b, w, &o, NULL) || o != w) { t->bad = GetLastError() == ERROR_DISK_FULL ? NOSPACE : NOWRITE; return; } b += w; n -= w; t->left -= w; t->done += w; if (!t->left) { CloseHandle(t->f); t->f = NULL; t->files++; } continue; }
    if (t->pad) { int k = (int)((size_t)t->pad < n ? (size_t)t->pad : n); t->pad -= k; b += k; n -= k; continue; }
    int k = (int)((size_t)(512 - t->have) < n ? (size_t)(512 - t->have) : n); memcpy(t->head + t->have, b, k); t->have += k; b += k; n -= k; if (t->have < 512) continue; t->have = 0; if (!t->head[0]) { t->end = 1; continue; }
    char name[260]; if (t->head[345]) snprintf(name, sizeof name, "%.155s/%.100s", (char *)t->head + 345, (char *)t->head); else snprintf(name, sizeof name, "%.100s", (char *)t->head);
    uint64_t size = strtoull((char *)t->head + 124, NULL, 8); char type = (char)t->head[156]; if (!safe_name(name) || (type != '0' && type != 0 && type != '5')) { t->bad = BADFILE; return; } if (!strncmp(name, "resources/payload/", 18)) step(2);
    wchar_t rel[300], p[FAR_]; MultiByteToWideChar(CP_UTF8, 0, name, -1, rel, 300); for (wchar_t *q = rel; *q; q++) if (*q == L'/') *q = L'\\'; join(p, t->dir, rel); make_dirs(p); if (type == '5') { CreateDirectoryW(p, NULL); continue; }
    t->f = CreateFileW(p, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL | FILE_FLAG_SEQUENTIAL_SCAN, NULL); if (t->f == INVALID_HANDLE_VALUE) { t->f = NULL; t->bad = NOWRITE; return; } t->left = size; t->pad = (int)((512 - size % 512) % 512); if (!size) { CloseHandle(t->f); t->f = NULL; t->files++; }
  }
}
static int unpack(const wchar_t *dir) {
  HANDLE f = CreateFileW(self, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, NULL); if (f == INVALID_HANDLE_VALUE) return BADFILE; LARGE_INTEGER at; at.QuadPart = (LONGLONG)info.payload; SetFilePointerEx(f, at, NULL, FILE_BEGIN);
  enum { CHUNK = 1 << 20 }; uint8_t *in = malloc(CHUNK), *out = malloc(CHUNK * 2); ZSTD_DCtx *z = ZSTD_createDCtx(); ZSTD_DCtx_setParameter(z, ZSTD_d_windowLogMax, 28); BCRYPT_ALG_HANDLE alg = NULL; BCRYPT_HASH_HANDLE hash = NULL; BCryptOpenAlgorithmProvider(&alg, BCRYPT_SHA256_ALGORITHM, NULL, 0); BCryptCreateHash(alg, &hash, NULL, 0, NULL, 0, 0);
  Tar t = { .dir = dir }; uint64_t left = info.payloadLen; int r = OK;
  while (left && !r) { DWORD n = 0; if (!ReadFile(f, in, (DWORD)(left < CHUNK ? left : CHUNK), &n, NULL) || !n) { r = BADFILE; break; } left -= n; if (hash) BCryptHashData(hash, in, n, 0); ZSTD_inBuffer ib = { in, n, 0 }; while (ib.pos < ib.size && !r) { ZSTD_outBuffer ob = { out, CHUNK * 2, 0 }; size_t e = ZSTD_decompressStream(z, &ob, &ib); if (ZSTD_isError(e)) { r = BADFILE; break; } tar_feed(&t, out, ob.pos); if (t.bad) r = t.bad; if (job.stop) r = STOPPED; LONG d = (LONG)(t.done * 9300 / (info.raw ? info.raw : 1)); if (d > job.done) job.done = d; } }
  if (t.f) { CloseHandle(t.f); if (!r) r = BADFILE; } uint8_t sum[32]; if (!r && hash && (BCryptFinishHash(hash, sum, 32, 0) || memcmp(sum, info.sha, 32))) r = BADFILE; if (!r && t.files != info.files) r = BADFILE; if (hash) BCryptDestroyHash(hash); if (alg) BCryptCloseAlgorithmProvider(alg, 0); ZSTD_freeDCtx(z); free(in); free(out); CloseHandle(f); return r;
}

// ---- Windows' own list of programs, and the ways to open it ----
static void put(HKEY k, const wchar_t *n, const wchar_t *v) { RegSetValueExW(k, n, 0, REG_SZ, (const BYTE *)v, (DWORD)((wcslen(v) + 1) * 2)); }
static void put_n(HKEY k, const wchar_t *n, DWORD v) { RegSetValueExW(k, n, 0, REG_DWORD, (const BYTE *)&v, 4); }
static int get(HKEY k, const wchar_t *n, wchar_t *o) { DWORD c = (FAR_ - 1) * 2, t = 0; o[0] = 0; if (RegQueryValueExW(k, n, NULL, &t, (BYTE *)o, &c) || (t != REG_SZ && t != REG_EXPAND_SZ)) return 0; o[c / 2 < FAR_ ? c / 2 : FAR_ - 1] = 0; return o[0] != 0; }
// the entry of an earlier version, also of the setup PokRaxx had before this one. drop: take away every entry but our own that belongs to this folder
static int entries(wchar_t *dir, int drop) {
  const wchar_t *all = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall"; HKEY k; if (RegOpenKeyExW(HKEY_CURRENT_USER, all, 0, KEY_READ | (drop ? KEY_WRITE : 0), &k)) return 0; int found = 0; wchar_t n[256], v[FAR_], old[8][256]; int m = 0; DWORD c = 256;
  for (DWORD i = 0; !RegEnumKeyExW(k, i, n, &c, NULL, NULL, NULL, NULL); i++, c = 256) { HKEY e; if (RegOpenKeyExW(k, n, 0, KEY_READ, &e)) continue; if (get(e, L"DisplayName", v) && !_wcsnicmp(v, NAME, 7) && (!v[7] || v[7] == L' ')) { wchar_t d[FAR_] = L""; if (!get(e, L"InstallLocation", d) && get(e, L"UninstallString", v)) { wchar_t *a = v[0] == L'"' ? v + 1 : v, *b = wcsstr(a, L"\\" UNEXE); if (b) { *b = 0; wcscpy(d, a); } } if (d[0]) { size_t l = wcslen(d); if (d[l - 1] == L'\\') d[l - 1] = 0; if (!drop && in_it(d, EXE)) { wcscpy(dir, d); found = 1; } if (drop && !_wcsicmp(d, dir) && _wcsicmp(n, NAME) && m < 8) wcscpy(old[m++], n); } } RegCloseKey(e); }
  while (m--) { RegDeleteTreeW(k, old[m]); RegDeleteKeyW(k, old[m]); wchar_t s[300]; _snwprintf(s, 300, L"Software\\%ls", old[m]); RegDeleteTreeW(HKEY_CURRENT_USER, s); RegDeleteKeyW(HKEY_CURRENT_USER, s); } RegCloseKey(k); return found;
}
static const PROPERTYKEY APPID = { { 0x9F4C2855, 0x9F79, 0x4B39, { 0xA8, 0xD0, 0xE1, 0xD4, 0x2D, 0xE1, 0xD5, 0xF3 } }, 5 };
static void way(const wchar_t *lnk) { IShellLinkW *s; if (FAILED(CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&s))) return; wchar_t p[FAR_]; join(p, place, EXE); IShellLinkW_SetPath(s, p); IShellLinkW_SetWorkingDirectory(s, place); IShellLinkW_SetIconLocation(s, p, 0); IShellLinkW_SetDescription(s, L"PokRaxx"); IPropertyStore *q; if (SUCCEEDED(IShellLinkW_QueryInterface(s, &IID_IPropertyStore, (void **)&q))) { PROPVARIANT v; PropVariantInit(&v); v.vt = VT_LPWSTR; v.pwszVal = L"om.pokraxx.setup"; IPropertyStore_SetValue(q, &APPID, &v); IPropertyStore_Commit(q); IPropertyStore_Release(q); } IPersistFile *f; if (SUCCEEDED(IShellLinkW_QueryInterface(s, &IID_IPersistFile, (void **)&f))) { IPersistFile_Save(f, lnk, TRUE); IPersistFile_Release(f); } IShellLinkW_Release(s); }
static int leads_here(const wchar_t *lnk) { IShellLinkW *s; int r = 0; if (FAILED(CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&s))) return 0; IPersistFile *f; if (SUCCEEDED(IShellLinkW_QueryInterface(s, &IID_IPersistFile, (void **)&f))) { wchar_t p[MAX_PATH] = L""; if (SUCCEEDED(IPersistFile_Load(f, lnk, STGM_READ)) && SUCCEEDED(IShellLinkW_GetPath(s, p, MAX_PATH, NULL, SLGP_RAWPATH))) { size_t l = wcslen(place); r = !_wcsnicmp(p, place, l) && p[l] == L'\\'; } IPersistFile_Release(f); } IShellLinkW_Release(s); return r; }
static void ways(int desk, int menu, int only_ours) { wchar_t d[FAR_], p[FAR_]; int to[2] = { CSIDL_DESKTOPDIRECTORY, CSIDL_PROGRAMS }, on[2] = { desk, menu }; for (int i = 0; i < 2; i++) { folder(to[i], d); if (!d[0]) continue; join(p, d, NAME L".lnk"); if (on[i]) { way(p); SHChangeNotify(SHCNE_CREATE, SHCNF_PATHW, p, NULL); } else if (is_there(p) && (!only_ours || leads_here(p)) && DeleteFileW(p)) SHChangeNotify(SHCNE_DELETE, SHCNF_PATHW, p, NULL); } }
static void enrol(void) { HKEY k; if (RegCreateKeyExW(HKEY_CURRENT_USER, KEY, 0, NULL, 0, KEY_WRITE, NULL, &k, NULL)) return; wchar_t p[FAR_], q[FAR_]; put(k, L"DisplayName", NAME); MultiByteToWideChar(CP_UTF8, 0, info.version, -1, p, FAR_); put(k, L"DisplayVersion", p); put(k, L"Publisher", L"Abdullah Al-Kharusi"); put(k, L"URLInfoAbout", L"https://abdullahkrs.com"); put(k, L"InstallLocation", place); join(p, place, EXE); put(k, L"DisplayIcon", p); join(p, place, UNEXE); _snwprintf(q, FAR_, L"\"%ls\"", p); put(k, L"UninstallString", q); _snwprintf(q, FAR_, L"\"%ls\" /S", p); put(k, L"QuietUninstallString", q); put_n(k, L"NoModify", 1); put_n(k, L"NoRepair", 1); put_n(k, L"EstimatedSize", (DWORD)(info.raw >> 10)); SYSTEMTIME t; GetLocalTime(&t); _snwprintf(q, FAR_, L"%04d%02d%02d", t.wYear, t.wMonth, t.wDay); put(k, L"InstallDate", q); RegCloseKey(k); }

// the language: what was chosen in the program before; and what is chosen here is what the program opens with the first time
static int said_lang(void) { wchar_t d[FAR_], p[FAR_]; folder(CSIDL_APPDATA, d); if (!d[0]) return -1; join(p, d, NAME L"\\settings.json"); HANDLE f = CreateFileW(p, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL); if (f == INVALID_HANDLE_VALUE) return -1; char b[4096]; DWORD n = 0; ReadFile(f, b, sizeof b - 1, &n, NULL); b[n] = 0; CloseHandle(f); return strstr(b, "\"lang\":\"ar\"") ? 1 : strstr(b, "\"lang\":\"en\"") ? 0 : -1; }
static void say_lang(int ar) { wchar_t d[FAR_], p[FAR_]; folder(CSIDL_APPDATA, d); if (!d[0]) return; join(p, d, NAME); CreateDirectoryW(p, NULL); join(p, d, NAME L"\\settings.json"); HANDLE f = CreateFileW(p, GENERIC_WRITE, 0, NULL, CREATE_NEW, 0, NULL); if (f == INVALID_HANDLE_VALUE) return; DWORD n; WriteFile(f, ar ? "{\"lang\":\"ar\"}" : "{\"lang\":\"en\"}", 13, &n, NULL); CloseHandle(f); }

// ---- the two jobs ----
// what is on the folder's own list, then the folders that are empty after that. The number of files that did not go, or -1 without a list
static int drop_listed(const wchar_t *dir, int show) {
  wchar_t p[FAR_]; join(p, dir, L"files.lst"); HANDLE f = CreateFileW(p, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL); int left = 0; if (f == INVALID_HANDLE_VALUE) return -1; DWORD size = GetFileSize(f, NULL), got = 0; char *b = calloc(1, size + 1); if (!ReadFile(f, b, size, &got, NULL)) got = 0; CloseHandle(f);
  char **row = calloc(got / 2 + 4, sizeof *row); int n = 0; for (char *q = strtok(b, "\r\n"); q; q = strtok(NULL, "\r\n")) if (safe_name(q) && strlen(q) < 260) row[n++] = q;
  for (int i = 0; i < n; i++) { wchar_t rel[300]; MultiByteToWideChar(CP_UTF8, 0, row[i], -1, rel, 300); for (wchar_t *q = rel; *q; q++) if (*q == L'/') *q = L'\\'; join(p, dir, rel); if (is_there(p)) { SetFileAttributesW(p, FILE_ATTRIBUTE_NORMAL); int ok = 0; for (int k = 0; k < 15 && !(ok = DeleteFileW(p)); k++) Sleep(120); left += !ok; } if (show) { job.done = 100 + (LONG)(8400LL * (i + 1) / n); Sleep(4); } }
  for (int i = n - 1; i >= 0; i--) { wchar_t rel[300]; MultiByteToWideChar(CP_UTF8, 0, row[i], -1, rel, 300); for (wchar_t *q = rel; *q; q++) if (*q == L'/') *q = L'\\'; for (wchar_t *q; (q = wcsrchr(rel, L'\\')); ) { *q = 0; join(p, dir, rel); RemoveDirectoryW(p); } } join(p, dir, L"files.lst"); DeleteFileW(p); free(row); free(b); return left;
}
static void carry(const wchar_t *from, const wchar_t *to) { // files somebody has put there himself come along, and never replace one of ours
  wchar_t p[FAR_], q[FAR_]; join(p, from, L"*"); WIN32_FIND_DATAW f; HANDLE h = FindFirstFileW(p, &f); if (h == INVALID_HANDLE_VALUE) return; do { if (!wcscmp(f.cFileName, L".") || !wcscmp(f.cFileName, L"..")) continue; join(p, from, f.cFileName); join(q, to, f.cFileName); if (!is_there(q)) MoveFileExW(p, q, 0); else if (f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY && !(f.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) carry(p, q); } while (FindNextFileW(h, &f)); FindClose(h);
}
static int put_in(void) { // beside the old one first; it takes its place only when it is whole
  wchar_t fresh[FAR_], old[FAR_], up[FAR_]; _snwprintf(fresh, FAR_, L"%ls.setup-new", place); _snwprintf(old, FAR_, L"%ls.setup-old", place); wcscpy(up, place); wchar_t *s = wcsrchr(up, L'\\'); if (!s) return NOWRITE; *s = 0; step(0); job.done = 30; wcscpy(s, L"\\x"); make_dirs(up); *s = 0; if (!is_there(up)) return NOWRITE;
  if (is_there(place) && !in_it(place, EXE) && !empty_dir(place)) return NOWRITE; if (is_there(fresh)) drop_tree(fresh); if (is_there(old)) drop_tree(old);
  ULARGE_INTEGER room; if (GetDiskFreeSpaceExW(up, &room, NULL, NULL) && room.QuadPart < info.raw + (300u << 20)) return NOSPACE; if (!CreateDirectoryW(fresh, NULL)) return NOWRITE; step(1); int r = unpack(fresh); if (r) { drop_tree(fresh); return r; }
  step(3); job.done = 9400; if (is_there(place)) { shut_all(); int moved = 0; for (int i = 0; i < 50 && !(moved = empty_dir(place) ? RemoveDirectoryW(place) : MoveFileExW(place, old, 0)); i++) { if (i == 8) shut_all(); Sleep(200); } if (!moved) { drop_tree(fresh); return NOWRITE; } }
  int in = 0; for (int i = 0; i < 150 && !(in = MoveFileExW(fresh, place, 0)); i++) Sleep(200); // a virus scanner may still be reading it
  if (!in) { if (is_there(old)) MoveFileExW(old, place, 0); drop_tree(fresh); return NOWRITE; } job.done = 9650; entries(place, 1); enrol(); ways(job.desk, 1, 1); if (job.lang) say_lang(job.lang == 1); job.done = 9850; if (is_there(old)) { if (drop_listed(old, 0) == 0) carry(old, place); drop_tree(old); } job.done = 10000; return OK;
}
static int take_out(void) {
  wchar_t p[FAR_]; step(0); job.done = 100; shut_all(); int left = drop_listed(place, 1); if (left < 0) return LEFT;
  step(1); job.done = 8800; ways(0, 0, 1); RegDeleteTreeW(HKEY_CURRENT_USER, KEY); RegDeleteKeyW(HKEY_CURRENT_USER, KEY); if (job.wipe) { wchar_t d[FAR_]; folder(CSIDL_APPDATA, d); if (d[0]) { join(p, d, NAME); if (is_there(p)) left += !drop_tree(p); } } job.done = 9500; for (int i = 0; i < 10 && is_there(place) && !RemoveDirectoryW(place); i++) Sleep(150); job.done = 10000; return left ? LEFT : OK;
}
static DWORD WINAPI job_run(void *x) { CoInitializeEx(NULL, COINIT_APARTMENTTHREADED); int r = x ? take_out() : put_in(); CoUninitialize(); job.result = r; job.busy = 0; return 0; }
static void job_go(int out) { job.done = 0; step(0); job.stop = 0; job.result = 0; job.busy = 1; if (job.th) CloseHandle(job.th); job.th = CreateThread(NULL, 0, job_run, out ? (void *)1 : NULL, 0, NULL); }
