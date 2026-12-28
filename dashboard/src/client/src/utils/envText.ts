// @group EnvText : a .env or .txt file, read in the browser: KEY=value, KEY: value, export KEY=value, quotes, comments, and values that
// run over several lines in quotes (a certificate). The same rules as on the server (utils/envFile.ts).
export interface EnvVar { key: string; value: string }
const START = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*[=:]\s*(.*)$/;
export function parseEnvText(text: string): { vars: EnvVar[]; bad: string[] } {
  const vars: EnvVar[] = [], bad: string[] = [], lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim(); if (!l || l.startsWith('#') || l.startsWith('//')) continue;
    const m = START.exec(l); if (!m) { bad.push(l.slice(0, 40)); continue; }
    let v = m[2].trim().replace(/\s+#.*$/, ''); const q = m[2][0];
    if (q === '"' || q === "'" || q === '`') { // it ends at the next such quote, also some lines further down, if nothing but a comment follows there
      const rest = [m[2], ...lines.slice(i + 1, i + 200)].join('\n'); let k = 1; while (k < rest.length && rest[k] !== q) k += rest[k] === '\\' && rest[k + 1] === q ? 2 : 1;
      if (k < rest.length && /^\s*(#.*)?$/.test(rest.slice(k + 1).split('\n')[0])) { v = rest.slice(1, k); i += v.split('\n').length - 1; if (q === '"') v = v.replace(/\\n/g, '\n').replace(/\\"/g, '"'); }
    }
    const key = m[1].replace(/[.-]/g, '_').toUpperCase(), before = vars.findIndex(x => x.key === key); if (before >= 0) vars.splice(before, 1); vars.push({ key, value: v });
  }
  return { vars, bad };
}
