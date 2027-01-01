/**
 * Prints a new VAPID key pair for push reminders. Put them in .env.local and the host's
 * settings as VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY. Changing them later signs every
 * device out of reminders, so generate them once.
 * Usage: npm run vapid:keys
 */
import { generateKeyPairSync } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = publicKey.export({ format: "jwk" });
const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]);
console.log(`VAPID_PUBLIC_KEY=${point.toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey.export({ format: "jwk" }).d}`);
