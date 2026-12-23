import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { hashPin, isPinFormat, makePinSalt } from './secrets.mjs';

const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json'
};

let app = null;
const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (raw) {
    try {
        app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(JSON.parse(raw)) });
    } catch (error) {
        console.error('Invalid FIREBASE_SERVICE_ACCOUNT:', error.message);
    }
} else {
    console.error('FIREBASE_SERVICE_ACCOUNT is not configured');
}

const respond = (statusCode, body) => ({
    statusCode,
    headers,
    body: JSON.stringify(body)
});

export const handler = async (event) => {
    if (event.httpMethod === 'OPTIONS') return respond(204, {});
    if (event.httpMethod !== 'POST') return respond(405, { error: 'Method not allowed' });

    try {
        if (!app) {
            return respond(500, { error: 'Firebase Admin is not configured on the server.' });
        }
        const auth = getAuth(app);
        const firestore = getFirestore(app);

        const payload = JSON.parse(event.body || '{}');
        const { action, uid, email, idToken } = payload;
        if (!idToken) return respond(401, { error: 'Missing authentication token.' });

        const decoded = await auth.verifyIdToken(idToken);
        const caller = await firestore.doc(`users/${decoded.uid}`).get();
        if (!caller.exists || caller.data().role !== 'admin') {
            return respond(403, { error: 'Administrator privileges required.' });
        }

        if (action === 'createUser') {
            const profile = payload.profile || {};
            const userEmail = String(profile.email || '').trim();
            const password = String(profile.password || '');
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) {
                return respond(400, { error: 'A valid email is required.' });
            }
            if (password.length < 6) {
                return respond(400, { error: 'Le mot de passe doit contenir au moins 6 caractères.' });
            }
            let created;
            try {
                created = await auth.createUser({ email: userEmail, password, emailVerified: false });
            } catch (error) {
                if (error.code === 'auth/email-already-exists') {
                    return respond(409, { error: 'Cet email est déjà enregistré.' });
                }
                throw error;
            }
            const {
                password: _ignored,
                pin: rawPin,
                transferCodes: rawCodes,
                ...safeProfile
            } = profile;
            const pin = String(rawPin ?? '').trim();
            const hasPin = isPinFormat(pin);
            await firestore.doc(`users/${created.uid}`).set({
                ...safeProfile,
                uid: created.uid,
                email: userEmail,
                role: 'client',
                balance: Number(profile.balance) || 0,
                hasPin,
                createdAt: new Date().toISOString()
            });

            const secret = {};
            if (hasPin) {
                const pinSalt = makePinSalt();
                secret.pinSalt = pinSalt;
                secret.pinHash = hashPin(pin, pinSalt);
            }
            if (Array.isArray(rawCodes) && rawCodes.length) {
                secret.transferCodes = rawCodes;
            }
            if (Object.keys(secret).length) {
                await firestore.doc(`userSecrets/${created.uid}`).set(secret);
            }
            return respond(200, { success: true, uid: created.uid });
        }

        if (!uid || typeof uid !== 'string') {
            return respond(400, { error: 'A valid uid is required.' });
        }

        if (action === 'deleteUser') {
            try {
                await auth.deleteUser(uid);
            } catch (error) {
                if (error.code !== 'auth/user-not-found') throw error;
            }
            await firestore.doc(`users/${uid}`).delete();
            await firestore.doc(`userSecrets/${uid}`).delete();
            return respond(200, { success: true });
        }

        if (action === 'setPin') {
            const pin = String(payload.pin ?? '').trim();
            if (!isPinFormat(pin)) {
                return respond(400, { error: 'Le code PIN doit contenir 4 chiffres.' });
            }
            const target = await firestore.doc(`users/${uid}`).get();
            if (!target.exists) return respond(404, { error: 'Client introuvable.' });
            const pinSalt = makePinSalt();
            await firestore.doc(`userSecrets/${uid}`).set({
                pinSalt,
                pinHash: hashPin(pin, pinSalt),
                updatedAt: new Date().toISOString()
            }, { merge: true });
            await firestore.doc(`users/${uid}`).update({ hasPin: true });
            return respond(200, { success: true });
        }

        if (action === 'updateEmail') {
            if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return respond(400, { error: 'A valid email is required.' });
            }
            await auth.updateUser(uid, { email, emailVerified: false });
            await firestore.doc(`users/${uid}`).update({ email });
            return respond(200, { success: true });
        }

        return respond(400, { error: 'Unknown action.' });
    } catch (error) {
        console.error('Admin function error:', error);
        return respond(500, { error: error.message || 'Internal server error' });
    }
};
