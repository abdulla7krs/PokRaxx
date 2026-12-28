// @group Seal : a password or key is closed up in the page, for the server's own key only, before it is sent
export interface Sealed { encryptedKey: string; iv: string; data: string }
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
export async function sealer(): Promise<(text: string) => Promise<Sealed>> {
  const r = await fetch('/api/remote/public-key'); if (!r.ok) throw new Error('ما قدرت أوصل للسيرفر');
  const pem = String((await r.json()).publicKey).replace(/-----[A-Z ]+-----|\s/g, ''), der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const theirs = await crypto.subtle.importKey('spki', der.buffer, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  return async text => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
    return { encryptedKey: b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, theirs, await crypto.subtle.exportKey('raw', key))), iv: b64(iv), data: b64(data) };
  };
}
