// @group UploadZip : send a project to the server. Cloudflare lets no more than 100 MB through in one go, so a bigger file goes in pieces, one after the
// other; a piece that got lost on the way is sent again, and the rest does not have to start over.
import axios from 'axios';

const WHOLE = 60 * 1048576, TRIES = 4;
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
export async function uploadZip(name: string, file: File, onPct: (pct: number) => void, waitMs = 2000, signal?: AbortSignal): Promise<string> {
  const to = `/api/project-upload?name=${encodeURIComponent(name)}`, type = { headers: { 'Content-Type': 'application/zip' }, signal }, show = (sent: number) => onPct(Math.min(100, Math.round(100 * sent / file.size)));
  if (file.size <= WHOLE) return (await axios.post(to, file, { ...type, onUploadProgress: e => show(e.loaded) })).data.id;
  const { id, piece } = (await axios.post(`/api/project-upload/parts?size=${file.size}`)).data;
  try {
    for (let at = 0, tries = 0; at < file.size;) {
      try {
        const from = at, r = await axios.post(`/api/project-upload/parts/${id}?at=${at}`, file.slice(at, at + piece), { ...type, onUploadProgress: e => show(from + e.loaded) });
        at = r.data.got; tries = 0; show(at);
      } catch (e: any) {
        const s = e?.response?.status; if (s === 409 && Number.isInteger(e.response.data?.got) && e.response.data.got !== at) { at = e.response.data.got; continue; } // it did arrive, only the answer got lost
        if (signal?.aborted || (s && s < 500 && s !== 408 && s !== 429) || ++tries >= TRIES) throw e; await pause(waitMs * tries);
      }
    }
    return (await axios.post(`${to}&parts=${id}`, undefined, { signal })).data.id;
  } catch (e) { axios.delete(`/api/project-upload/parts/${id}`).catch(() => { /* it is cleaned up by itself */ }); throw e; }
}
