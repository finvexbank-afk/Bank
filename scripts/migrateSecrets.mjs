// One-off migration: move the clear-text PIN and per-client confirmation codes
// from `users/{uid}` into the server-owned `userSecrets/{uid}` collection.
//
//   node scripts/migrateSecrets.mjs
//
// Idempotent: safe to run again, it only touches fields that still exist.
import { readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { hashPin, isPinFormat, makePinSalt } from '../netlify/functions/secrets.mjs';

const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_FILE
    || new URL('../finvexbank-c86bb-firebase-adminsdk-fbsvc-44c34e4c1b.json', import.meta.url);
const raw = process.env.FIREBASE_SERVICE_ACCOUNT || readFileSync(serviceAccountPath, 'utf8');
const app = initializeApp({ credential: cert(JSON.parse(raw)) });
const db = getFirestore(app);

const users = await db.collection('users').get();
let migrated = 0;

for (const doc of users.docs) {
    const profile = doc.data();
    const hasLegacyPin = typeof profile.pin === 'string' && profile.pin.trim() !== '';
    const hasLegacyCodes = Array.isArray(profile.transferCodes) && profile.transferCodes.length > 0;
    if (!hasLegacyPin && !hasLegacyCodes && profile.hasPin !== undefined) continue;

    const secretRef = db.collection('userSecrets').doc(doc.id);
    const secretSnap = await secretRef.get();
    const secret = secretSnap.exists ? secretSnap.data() : {};
    const patch = {};

    if (hasLegacyPin && !secret.pinHash) {
        if (isPinFormat(profile.pin)) {
            const pinSalt = makePinSalt();
            patch.pinSalt = pinSalt;
            patch.pinHash = hashPin(profile.pin, pinSalt);
        } else {
            console.warn(`[skip PIN] ${doc.id}: PIN non numérique (${JSON.stringify(profile.pin)})`);
        }
    }
    if (hasLegacyCodes && !Array.isArray(secret.transferCodes)) {
        patch.transferCodes = profile.transferCodes;
    }
    if (Object.keys(patch).length) {
        await secretRef.set(patch, { merge: true });
    }

    const userPatch = {};
    if ('pin' in profile) userPatch.pin = FieldValue.delete();
    if ('transferCodes' in profile) userPatch.transferCodes = FieldValue.delete();
    const hasPin = Boolean(patch.pinHash || secret.pinHash || (hasLegacyPin && isPinFormat(profile.pin)));
    if (hasPin) userPatch.hasPin = true;
    if (Object.keys(userPatch).length) {
        await doc.ref.update(userPatch);
    }
    migrated += 1;
    console.log(`[migré] ${doc.id} ${profile.email || ''} pin=${hasPin ? 'oui' : 'non'} codes=${(patch.transferCodes || secret.transferCodes || []).length}`);
}

console.log(`Terminé : ${migrated} profil(s) migré(s) sur ${users.size}.`);
