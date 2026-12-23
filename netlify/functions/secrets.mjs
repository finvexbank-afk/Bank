// Shared helpers for the server-owned user secrets (PIN hash + confirmation codes).
// Secrets live in `userSecrets/{uid}`, a collection the client can never read or
// write (see firestore.rules). Only the serverless functions and admins touch it.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const isPinFormat = (pin) => /^\d{4}$/.test(String(pin ?? '').trim());

export const makePinSalt = () => randomBytes(16).toString('hex');

// PIN is only 4 digits: a fast hash would be brute-forceable if the hash ever
// leaked, so we use a slow memory-hard KDF (scrypt) with a per-user salt.
export const hashPin = (pin, salt) => scryptSync(String(pin).trim(), String(salt), 32).toString('hex');

export const verifyPinHash = (pin, salt, hash) => {
    if (!salt || !hash) return false;
    const expected = Buffer.from(String(hash), 'hex');
    const actual = Buffer.from(hashPin(pin, salt), 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
};
