/**
 * Web Crypto helpers for Cloudflare Workers (zero Node.js dependency)
 * - PBKDF2-SHA256 password hashing
 * - HMAC-SHA256 session JWT & webhook verification
 * - Base64url encoding/decoding
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str) {
  const padded = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeJsonBase64Url(obj) {
  return toBase64Url(enc.encode(JSON.stringify(obj)));
}

export function decodeJsonBase64Url(str) {
  return JSON.parse(dec.decode(fromBase64Url(str)));
}

export function randomToken(prefix = 'ds_', byteLength = 24) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return prefix + toBase64Url(bytes);
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(text)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export async function sha256Base64(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(text)));
  return toBase64(new Uint8Array(digest));
}

export async function hmacSha256Base64(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(message)));
  return toBase64(new Uint8Array(sig));
}

export function timingSafeEqualStr(a, b) {
  const ba = enc.encode(String(a || ''));
  const bb = enc.encode(String(b || ''));
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('pbkdf2$')) return false;
  const [, saltB64, hashB64] = stored.split('$');
  if (!saltB64 || !hashB64) return false;
  const salt = fromBase64Url(saltB64);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return timingSafeEqualStr(toBase64Url(new Uint8Array(bits)), hashB64);
}

export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(message)));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signJwt(payload, secret, ttlSec = 60 * 60 * 24 * 30) {
  const now = Math.floor(Date.now() / 1000);
  const headerB64 = encodeJsonBase64Url({ alg: 'HS256', typ: 'JWT' });
  const bodyB64 = encodeJsonBase64Url({ ...payload, iat: now, exp: now + ttlSec });
  const sigHex = await hmacSha256Hex(secret, `${headerB64}.${bodyB64}`);
  return `${headerB64}.${bodyB64}.${sigHex}`;
}

export async function verifyJwt(token, secret) {
  if (!token || !secret) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sigHex] = parts;
  const expected = await hmacSha256Hex(secret, `${headerB64}.${bodyB64}`);
  if (!timingSafeEqualStr(sigHex, expected)) return null;
  try {
    const payload = decodeJsonBase64Url(bodyB64);
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
