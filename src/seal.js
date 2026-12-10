// Sealed letters, for online rooms where the relay sends every event to everyone. Each browser
// makes an ECDH key pair (P-256) and publishes the public half in the room; a letter for a power is
// sealed (AES-256-GCM) with the key its writer and its reader share (ECDH, then HKDF), so the
// relay and the other browsers carry it without being able to read it. WebCrypto, in browsers and
// in Node 22 alike; no library.

const subtle = () => globalThis.crypto.subtle;
const b64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A new key pair: { priv (CryptoKey), pub (base64 of the raw public key), jwk (to keep the private half) }. */
export async function makeKeys() {
  const kp = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { priv: kp.privateKey, pub: b64(await subtle().exportKey('raw', kp.publicKey)), jwk: await subtle().exportKey('jwk', kp.privateKey) };
}

/** A key pair back from its kept private half. */
export async function keysFromJwk(jwk) {
  const priv = await subtle().importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pubJwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true };
  const pubKey = await subtle().importKey('jwk', pubJwk, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  return { priv, pub: b64(await subtle().exportKey('raw', pubKey)), jwk };
}

const cache = new WeakMap();
/** The AES key two parties share: from my private key and their public key (base64). */
export async function sharedKey(priv, pub, context = 'opencongress-letter') {
  let m = cache.get(priv);
  if (!m) { m = new Map(); cache.set(priv, m); }
  const k = `${pub}|${context}`;
  if (m.has(k)) return m.get(k);
  const p = (async () => {
    const theirs = await subtle().importKey('raw', unb64(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const bits = await subtle().deriveBits({ name: 'ECDH', public: theirs }, priv, 256);
    const hk = await subtle().importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(context) }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  })();
  m.set(k, p);
  return p;
}

/** Seals a JSON value: { iv, ct } in base64. `aad` (a string) binds it to its envelope. */
export async function seal(key, value, aad = '') {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { iv: b64(iv), ct: b64(ct) };
}

/** Opens a sealed value, or null if it is not for this key (or was tampered with). */
export async function unseal(key, env, aad = '') {
  try {
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(env.iv), additionalData: new TextEncoder().encode(aad) }, key, unb64(env.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch { return null; }
}
