// @group EnvFile : KEY=value files, read and written the way programs read them (dotenv, Node's own --env-file, python-dotenv).
// A password like  ab#12  written without quotes would reach the program as  ab : from the # on it is a comment. So a value gets
// quotes when it needs them, and a key that runs over several lines (a certificate) stays one value.
export interface EnvLine { raw: string; key?: string; value?: string }

const START = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;
export function readEnv(text: string): EnvLine[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/), out: EnvLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = START.exec(lines[i]); if (!m || /^\s*#/.test(lines[i])) { out.push({ raw: lines[i] }); continue; }
    const key = m[1], q = m[2][0];
    if (q === '"' || q === "'" || q === '`') { // it ends at the next such quote, also some lines further down, if nothing but a comment follows there
      const rest = [m[2], ...lines.slice(i + 1, i + 200)].join('\n'); let k = 1; while (k < rest.length && rest[k] !== q) k += rest[k] === '\\' && rest[k + 1] === q ? 2 : 1;
      if (k < rest.length && /^\s*(#.*)?$/.test(rest.slice(k + 1).split('\n')[0])) {
        const v = rest.slice(1, k), n = v.split('\n').length; out.push({ raw: lines.slice(i, i + n).join('\n'), key, value: q === '"' ? v.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\"/g, '"') : v.replace(new RegExp(`\\\\${q}`, 'g'), q) }); i += n - 1; continue;
      }
    }
    out.push({ raw: lines[i], key, value: m[2].replace(/\s+#.*$/, '').trim() });
  }
  return out;
}
// the text after the "=": as it was typed when that is safe, otherwise in quotes. null = no kind of quotes fits
export function envValue(v: string): string | null {
  if (/^(['"`])[^\n]*\1$/.test(v) && v.length > 1) return v; // typed with its quotes
  if (!/[#\n\r]|^\s|\s$|^['"`]/.test(v)) return v;
  const s = v.replace(/\r\n?/g, '\n'); return !s.includes("'") ? `'${s}'` : !/["\\]/.test(s) ? `"${s}"` : !s.includes('`') ? `\`${s}\`` : null;
}
