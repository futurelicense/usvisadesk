import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for tokens at rest. The key is SOCIAL_TOKEN_KEY: 32 random bytes in base64
 * (make one with `openssl rand -base64 32`). Stored as version byte, IV, tag, ciphertext.
 */

function key(): Buffer | null {
  const raw = process.env.SOCIAL_TOKEN_KEY?.trim();
  if (!raw) return null;
  const k = Buffer.from(raw, "base64");
  return k.length === 32 ? k : null;
}

export const hasSecretKey = () => key() !== null;

export function seal(text: string): Buffer {
  const k = key();
  if (!k) throw new Error("SOCIAL_TOKEN_KEY isn't set.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), body]);
}

export function open(box: Buffer | Uint8Array): string {
  const k = key();
  if (!k) throw new Error("SOCIAL_TOKEN_KEY isn't set.");
  const buf = Buffer.from(box);
  if (buf[0] !== 1 || buf.length < 29) throw new Error("Unreadable token.");
  const decipher = createDecipheriv("aes-256-gcm", k, buf.subarray(1, 13));
  decipher.setAuthTag(buf.subarray(13, 29));
  return Buffer.concat([decipher.update(buf.subarray(29)), decipher.final()]).toString("utf8");
}
