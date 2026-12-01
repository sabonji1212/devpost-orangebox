import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { AppCheck, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { Auth, getAuth, signInAnonymously, User } from 'firebase/auth';
import {
  doc,
  Firestore,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  setDoc,
} from 'firebase/firestore';
import {
  fetchAndActivate,
  getRemoteConfig,
  getValue,
  RemoteConfig,
} from 'firebase/remote-config';
import { FirebaseStorage, getStorage } from 'firebase/storage';
import { FlightMeta, OrangeboxRecord, RemoteConfigValues, SimulatedPhone } from '../types/orangebox';

export const DEFAULT_REMOTE_CONFIG: RemoteConfigValues = {
  impact_peak_g: 4.0,
  freefall_ms: 300,
  window_ms: 1000,
  replication_fanout: 8,
  enable_voice: false,
  rules_version: '1',
  cloud_model: import.meta.env.VITE_CLOUD_MODEL || 'gemini-3.8-flash',
};

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim() ?? '';
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? '';

export const isFirebaseConfigured = Boolean(
  apiKey && projectId && !apiKey.includes('DemoProjectKey')
);

const firebaseConfig = {
  apiKey: apiKey || 'demo-unconfigured-api-key',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'orangebox-sim.firebaseapp.com',
  projectId: projectId || 'orangebox-sim',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'orangebox-sim.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '000000000000',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:000000000000:web:000000000000',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || undefined,
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedRemoteConfig: RemoteConfig | null = null;
let cachedStorage: FirebaseStorage | null = null;
let cachedAppCheck: AppCheck | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) {
    return null;
  }
  if (!cachedApp) {
    cachedApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedAuth) {
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedDb) {
    if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
      try {
        cachedDb = initializeFirestore(app, {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        });
      } catch {
        cachedDb = getFirestore(app);
      }
    } else {
      cachedDb = getFirestore(app);
    }
  }
  return cachedDb;
}

export function getFirebaseStorage(): FirebaseStorage | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!cachedStorage) {
    cachedStorage = getStorage(app);
  }
  return cachedStorage;
}

export function initFirebaseAppCheck(): AppCheck | null {
  const app = getFirebaseApp();
  if (!app || typeof window === 'undefined') return null;
  if (cachedAppCheck) return cachedAppCheck;

  try {
    const isDev =
      import.meta.env.DEV ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (isDev) {
      // Load dynamically from gitignored env var or auto-generate in console
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN =
        import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
    }

    const recaptchaKey = import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY?.trim();
    if (recaptchaKey) {
      cachedAppCheck = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(recaptchaKey),
        isTokenAutoRefreshEnabled: true,
      });
    }
  } catch (err) {
    console.warn('[Orangebox AppCheck] Deferred initialization:', err);
  }

  return cachedAppCheck;
}

export function getFirebaseRemoteConfig(): RemoteConfig | null {
  const app = getFirebaseApp();
  if (!app || typeof window === 'undefined') return null;
  if (!cachedRemoteConfig) {
    cachedRemoteConfig = getRemoteConfig(app);
    cachedRemoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
    cachedRemoteConfig.defaultConfig = {
      impact_peak_g: DEFAULT_REMOTE_CONFIG.impact_peak_g,
      freefall_ms: DEFAULT_REMOTE_CONFIG.freefall_ms,
      window_ms: DEFAULT_REMOTE_CONFIG.window_ms,
      replication_fanout: DEFAULT_REMOTE_CONFIG.replication_fanout,
      enable_voice: DEFAULT_REMOTE_CONFIG.enable_voice,
      rules_version: DEFAULT_REMOTE_CONFIG.rules_version,
      cloud_model: DEFAULT_REMOTE_CONFIG.cloud_model,
    };
  }
  return cachedRemoteConfig;
}

export async function fetchRemoteConfigValues(): Promise<{
  values: RemoteConfigValues;
  source: 'remote_config' | 'defaults';
}> {
  const rc = getFirebaseRemoteConfig();
  if (!rc) {
    return { values: { ...DEFAULT_REMOTE_CONFIG }, source: 'defaults' };
  }

  try {
    await fetchAndActivate(rc);
    return {
      source: 'remote_config',
      values: {
        impact_peak_g:
          getValue(rc, 'impact_peak_g').asNumber() || DEFAULT_REMOTE_CONFIG.impact_peak_g,
        freefall_ms:
          getValue(rc, 'freefall_ms').asNumber() || DEFAULT_REMOTE_CONFIG.freefall_ms,
        window_ms:
          getValue(rc, 'window_ms').asNumber() || DEFAULT_REMOTE_CONFIG.window_ms,
        replication_fanout:
          getValue(rc, 'replication_fanout').asNumber() || DEFAULT_REMOTE_CONFIG.replication_fanout,
        enable_voice:
          getValue(rc, 'enable_voice').asBoolean() ?? DEFAULT_REMOTE_CONFIG.enable_voice,
        rules_version:
          getValue(rc, 'rules_version').asString() || DEFAULT_REMOTE_CONFIG.rules_version,
        cloud_model:
          getValue(rc, 'cloud_model').asString() || DEFAULT_REMOTE_CONFIG.cloud_model,
      },
    };
  } catch {
    return { values: { ...DEFAULT_REMOTE_CONFIG }, source: 'defaults' };
  }
}

export async function ensureSignedInPassenger(): Promise<User | null> {
  const auth = getFirebaseAuth();
  if (!auth) return null;
  if (auth.currentUser) return auth.currentUser;
  try {
    const cred = await signInAnonymously(auth);
    return cred.user;
  } catch (err) {
    console.warn('[Orangebox Auth] Anonymous sign-in unavailable:', err);
    return null;
  }
}

/**
 * Syncs a surviving phone's device metadata, identity, and unsynced append-only records
 * to Firestore (honoring firestore.rules: create-only records, seq == lastSeq + 1).
 */
export async function syncPhoneToFirestore(
  flightMeta: FlightMeta,
  phone: SimulatedPhone,
  ownerUid: string
): Promise<{ syncedCount: number; error?: string }> {
  const db = getFirebaseDb();
  if (!db) {
    return { syncedCount: 0 };
  }
  if (phone.destroyed || !phone.optedIn) {
    return { syncedCount: 0 };
  }

  const unsynced = phone.ownChain
    .filter((r) => r.seq > phone.syncedSeq)
    .sort((a, b) => a.seq - b.seq);

  try {
    const deviceRef = doc(db, 'flights', flightMeta.flightId, 'devices', phone.deviceId);
    const prevLastSeq = phone.syncedSeq;
    const prevLastHash =
      prevLastSeq === 0
        ? 'GENESIS'
        : phone.ownChain.find((r) => r.seq === prevLastSeq)?.hash ?? 'GENESIS';

    await setDoc(
      deviceRef,
      {
        ownerUid,
        seat: phone.seat,
        publicKey: phone.publicKey,
        lastSeq: prevLastSeq,
        lastHash: prevLastHash,
        lastSeenTs: new Date().toISOString(),
      },
      { merge: true }
    );

    const identityRef = doc(db, 'flights', flightMeta.flightId, 'identities', phone.deviceId);
    await setDoc(identityRef, phone.identity);

    let syncedCount = 0;
    for (const rec of unsynced) {
      const recRef = doc(db, 'flights', flightMeta.flightId, 'records', rec.recordId);
      await setDoc(recRef, rec);
      await setDoc(
        deviceRef,
        {
          lastSeq: rec.seq,
          lastHash: rec.hash,
          lastSeenTs: rec.ts,
        },
        { merge: true }
      );
      syncedCount += 1;
    }

    return { syncedCount };
  } catch (err) {
    return {
      syncedCount: 0,
      error: err instanceof Error ? err.message : 'Firestore sync error',
    };
  }
}

export function formatRecordPreview(record: OrangeboxRecord): string {
  return `${record.recordId} (${record.type} #${record.seq})`;
}
