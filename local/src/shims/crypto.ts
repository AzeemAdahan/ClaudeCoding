// Stand-in for node:crypto, enough for passcodes, session tokens and capture keys.
import { Buffer } from 'buffer';
import { scrypt } from '@noble/hashes/scrypt';
import { sha256 as nobleSha256 } from '@noble/hashes/sha256';

class Bytes extends Buffer {
  toString(enc?: any, s?: number, e?: number): string {
    if (enc === 'base64url') return super.toString('base64', s, e).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return super.toString(enc, s, e);
  }
}
const wrap = (u: Uint8Array) => Object.setPrototypeOf(Buffer.from(u), Bytes.prototype) as Buffer;

export function randomBytes(n: number): Buffer { return wrap(crypto.getRandomValues(new Uint8Array(n))); }

export function createHash(alg: string) {
  if (alg !== 'sha256') throw new Error('Only sha256 is available in the browser build');
  const parts: Uint8Array[] = [];
  const api = {
    update(d: string | Uint8Array) { parts.push(typeof d === 'string' ? new TextEncoder().encode(d) : d); return api; },
    digest(enc?: string) {
      const all = Buffer.concat(parts);
      const out = wrap(nobleSha256(all));
      return enc ? out.toString(enc as any) : out;
    },
  };
  return api;
}

export function scryptSync(pass: string, salt: Uint8Array, len: number): Buffer {
  return wrap(scrypt(pass, salt, { N: 16384, r: 8, p: 1, dkLen: len }));
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

const unavailable = () => { throw new Error('Bank connections (Plaid) are not available in the phone-only version.'); };
export const createCipheriv = unavailable;
export const createDecipheriv = unavailable;
export default { randomBytes, createHash, scryptSync, timingSafeEqual, createCipheriv, createDecipheriv };
