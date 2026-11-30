import crypto from 'node:crypto';
import process from 'node:process';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { maskFonnteToken, validateFonnteTokenInput } from './fonntePacing.ts';
import type { ServerEnvReader } from './fonnteAutoConnect.ts';

export const FONNTE_VAULT_SCHOOL_ID = 'sman1_kabun_shared_workspace';
export const FONNTE_VAULT_DOC_ID = 'fonnte_token';
export const FONNTE_VAULT_TYPE = 'fonnte_primary';
const VAULT_ENVELOPE_PREFIX = 'v1:';
const VAULT_CACHE_TTL_MS = 20_000;
const VAULT_FETCH_TIMEOUT_MS = 6_000;

export type FonnteVaultMode = 'custom_encrypted' | 'env_slot';
export type FonnteVaultSlot = 'primary' | 'backup_2' | 'backup_3' | 'custom';

export interface FonnteVaultState {
  mode: FonnteVaultMode;
  activeSlot: FonnteVaultSlot;
  token: string | null;
  label: string;
  maskedToken: string;
  updatedAt?: string;
  keyMismatch?: boolean;
}

export interface FonnteVaultSaveResult {
  ok: boolean;
  persistedAcrossDevices: boolean;
  error?: string;
}

export interface FonnteVaultKeyInfo {
  key: Buffer;
  persistent: boolean;
  source:
    | 'fonnte_session_secret'
    | 'netlify_site_id'
    | 'netlify_url'
    | 'app_url'
    | 'k_service'
    | 'ephemeral';
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

let cachedVaultState: FonnteVaultState | null = null;
let cachedVaultFetchedAt = 0;
let cachedVaultHasLoaded = false;

function readEnvString(key: string, reader?: ServerEnvReader): string {
  if (reader?.netlifyEnvGet) {
    try {
      const val = (reader.netlifyEnvGet(key) || '').trim();
      if (val) return val;
    } catch {
      // Fall through to process.env
    }
  }
  const envObj = reader?.processEnv ?? process.env;
  return (envObj?.[key] || '').trim();
}

/**
 * Derives a 256-bit AES-GCM key exclusively from server-side runtime environment
 * material (never hardcoded literals and never exposed to browser clients).
 *
 * Priority:
 * 1. FONNTE_SESSION_SECRET (explicit server secret; enables cross-host sync if shared)
 * 2. SITE_ID (automatically injected by Netlify on every function invocation; constant per site)
 * 3. URL (automatically injected by Netlify)
 * 4. APP_URL (automatically injected by Cloud Run / AI Studio)
 * 5. K_SERVICE (Cloud Run service identifier)
 * 6. Ephemeral in-memory randomBytes(32) fallback for isolated local testing
 */
export function deriveFonnteVaultKey(reader?: ServerEnvReader): FonnteVaultKeyInfo {
  const candidates: Array<{
    envKey: string;
    source: FonnteVaultKeyInfo['source'];
  }> = [
    { envKey: 'FONNTE_SESSION_SECRET', source: 'fonnte_session_secret' },
    { envKey: 'SITE_ID', source: 'netlify_site_id' },
    { envKey: 'URL', source: 'netlify_url' },
    { envKey: 'APP_URL', source: 'app_url' },
    { envKey: 'K_SERVICE', source: 'k_service' },
  ];

  for (const candidate of candidates) {
    const seed = readEnvString(candidate.envKey, reader);
    if (seed) {
      const key = crypto
        .createHash('sha256')
        .update(`presensiqr-fonnte-vault-v1:${seed}`)
        .digest();
      return {
        key,
        persistent: true,
        source: candidate.source,
      };
    }
  }

  return {
    key: EPHEMERAL_FALLBACK_KEY,
    persistent: false,
    source: 'ephemeral',
  };
}

/**
 * Encrypts a validated Fonnte token into an authenticated AES-256-GCM envelope
 * (`v1:<iv>.<tag>.<ciphertext>`). Plaintext tokens are never serialized directly.
 */
export function encryptFonnteVaultToken(token: string, key: Buffer): string {
  const validation = validateFonnteTokenInput(token);
  if (!validation.valid) {
    throw new Error(validation.error || 'Format Token Fonnte tidak valid.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const payload = Buffer.from(JSON.stringify({ t: validation.sanitized }), 'utf8');
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VAULT_ENVELOPE_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

/**
 * Decrypts and validates a `v1:` AES-256-GCM envelope. Returns null cleanly on
 * tampered payloads, invalid formats, or key mismatch without throwing.
 */
export function decryptFonnteVaultToken(envelope: string, key: Buffer): string | null {
  try {
    if (typeof envelope !== 'string' || !envelope.startsWith(VAULT_ENVELOPE_PREFIX)) {
      return null;
    }
    const body = envelope.slice(VAULT_ENVELOPE_PREFIX.length);
    const parts = body.split('.');
    if (parts.length !== 3 || parts.some((p) => !p)) return null;

    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length < 2) {
      return null;
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext) as { t?: unknown };
    const validation = validateFonnteTokenInput(parsed.t);
    return validation.valid ? validation.sanitized : null;
  } catch {
    return null;
  }
}

function getFirestoreVaultPaths(): {
  docName: string;
  docUrl: string;
  commitUrl: string;
} {
  const projectId = String(firebaseConfig.projectId || '').trim();
  const databaseId = String(firebaseConfig.firestoreDatabaseId || '(default)').trim();
  const basePath = `projects/${projectId}/databases/${databaseId}/documents`;
  const docName = `${basePath}/schools/${FONNTE_VAULT_SCHOOL_ID}/serverVault/${FONNTE_VAULT_DOC_ID}`;
  const apiBase = `https://firestore.googleapis.com/v1/${basePath}`;
  return {
    docName,
    docUrl: `${apiBase}/schools/${FONNTE_VAULT_SCHOOL_ID}/serverVault/${FONNTE_VAULT_DOC_ID}`,
    commitUrl: `${apiBase}:commit`,
  };
}

interface FirestoreRestDoc {
  fields?: Record<
    string,
    {
      stringValue?: string;
      timestampValue?: string;
    }
  >;
}

function readRestString(doc: FirestoreRestDoc, field: string): string {
  return typeof doc.fields?.[field]?.stringValue === 'string'
    ? doc.fields[field].stringValue!
    : '';
}

export function resetFonnteVaultCache(): void {
  cachedVaultState = null;
  cachedVaultFetchedAt = 0;
  cachedVaultHasLoaded = false;
}

/**
 * Loads the server-side encrypted Fonnte vault state from Firestore REST API
 * and decrypts custom tokens strictly in server memory.
 */
export async function loadFonnteVaultState(options?: {
  force?: boolean;
  reader?: ServerEnvReader;
  fetchImpl?: typeof fetch;
}): Promise<FonnteVaultState | null> {
  const now = Date.now();
  if (
    !options?.force &&
    cachedVaultHasLoaded &&
    now - cachedVaultFetchedAt < VAULT_CACHE_TTL_MS
  ) {
    return cachedVaultState;
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const { docUrl } = getFirestoreVaultPaths();

  try {
    const res = await fetchFn(docUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(VAULT_FETCH_TIMEOUT_MS),
    });

    if (res.status === 404) {
      cachedVaultState = null;
      cachedVaultFetchedAt = now;
      cachedVaultHasLoaded = true;
      return null;
    }

    if (!res.ok) {
      return cachedVaultHasLoaded ? cachedVaultState : null;
    }

    const doc = (await res.json()) as FirestoreRestDoc;
    const modeRaw = readRestString(doc, 'mode');
    const slotRaw = readRestString(doc, 'activeSlot');
    const label = readRestString(doc, 'label').slice(0, 80);
    const maskedToken = readRestString(doc, 'maskedToken').slice(0, 64);
    const ciphertext = readRestString(doc, 'ciphertext');
    const updatedAt = doc.fields?.updatedAt?.timestampValue;

    if (modeRaw !== 'custom_encrypted' && modeRaw !== 'env_slot') {
      cachedVaultState = null;
      cachedVaultFetchedAt = now;
      cachedVaultHasLoaded = true;
      return null;
    }

    const activeSlot: FonnteVaultSlot =
      slotRaw === 'primary' ||
      slotRaw === 'backup_2' ||
      slotRaw === 'backup_3' ||
      slotRaw === 'custom'
        ? slotRaw
        : modeRaw === 'custom_encrypted'
          ? 'custom'
          : 'primary';

    if (modeRaw === 'custom_encrypted') {
      const keyInfo = deriveFonnteVaultKey(options?.reader);
      const decrypted = decryptFonnteVaultToken(ciphertext, keyInfo.key);
      const state: FonnteVaultState = {
        mode: 'custom_encrypted',
        activeSlot: 'custom',
        token: decrypted,
        label: label || 'Nomor WA Kustom (Aktif)',
        maskedToken: decrypted ? maskFonnteToken(decrypted) : maskedToken,
        updatedAt,
        keyMismatch: !decrypted,
      };
      cachedVaultState = state;
      cachedVaultFetchedAt = now;
      cachedVaultHasLoaded = true;
      return state;
    }

    const state: FonnteVaultState = {
      mode: 'env_slot',
      activeSlot,
      token: null,
      label: label || 'Token Utama Server',
      maskedToken,
      updatedAt,
    };
    cachedVaultState = state;
    cachedVaultFetchedAt = now;
    cachedVaultHasLoaded = true;
    return state;
  } catch {
    return cachedVaultHasLoaded ? cachedVaultState : null;
  }
}

async function commitVaultDocument(params: {
  mode: FonnteVaultMode;
  ciphertext: string;
  maskedToken: string;
  label: string;
  activeSlot: FonnteVaultSlot;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const { docName, commitUrl } = getFirestoreVaultPaths();

  const body = {
    writes: [
      {
        update: {
          name: docName,
          fields: {
            ownerId: { stringValue: FONNTE_VAULT_SCHOOL_ID },
            vaultType: { stringValue: FONNTE_VAULT_TYPE },
            mode: { stringValue: params.mode },
            ciphertext: { stringValue: params.ciphertext },
            maskedToken: { stringValue: params.maskedToken.slice(0, 64) },
            label: { stringValue: params.label.slice(0, 80) },
            activeSlot: { stringValue: params.activeSlot },
          },
        },
        updateTransforms: [
          {
            fieldPath: 'updatedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ],
  };

  try {
    const res = await fetchFn(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(VAULT_FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Cloud vault HTTP ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`,
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menyimpan vault terenkripsi.',
    };
  }
}

/**
 * Encrypts a custom Fonnte token on the server and saves ONLY the AES-256-GCM
 * ciphertext + masked metadata to the shared school cloud vault so every other
 * device connects automatically without manual re-entry.
 */
export async function saveFonnteVaultCustomToken(params: {
  token: string;
  label?: string;
  reader?: ServerEnvReader;
  fetchImpl?: typeof fetch;
}): Promise<FonnteVaultSaveResult> {
  const validation = validateFonnteTokenInput(params.token);
  if (!validation.valid) {
    return {
      ok: false,
      persistedAcrossDevices: false,
      error: validation.error || 'Format Token Fonnte tidak valid.',
    };
  }

  const keyInfo = deriveFonnteVaultKey(params.reader);
  const cleanLabel = (params.label || '').trim().slice(0, 60) || 'Nomor WA Kustom (Aktif)';
  const maskedToken = maskFonnteToken(validation.sanitized);

  if (!keyInfo.persistent) {
    return {
      ok: false,
      persistedAcrossDevices: false,
      error: 'Lingkungan server lokal tidak memiliki seed enkripsi persisten.',
    };
  }

  const ciphertext = encryptFonnteVaultToken(validation.sanitized, keyInfo.key);
  const committed = await commitVaultDocument({
    mode: 'custom_encrypted',
    ciphertext,
    maskedToken,
    label: cleanLabel,
    activeSlot: 'custom',
    fetchImpl: params.fetchImpl,
  });

  if (committed.ok) {
    cachedVaultState = {
      mode: 'custom_encrypted',
      activeSlot: 'custom',
      token: validation.sanitized,
      label: cleanLabel,
      maskedToken,
      updatedAt: new Date().toISOString(),
    };
    cachedVaultFetchedAt = Date.now();
    cachedVaultHasLoaded = true;
    return { ok: true, persistedAcrossDevices: true };
  }

  return {
    ok: false,
    persistedAcrossDevices: false,
    error: committed.error,
  };
}

/**
 * Persists an environment slot selection (`primary`, `backup_2`, `backup_3`)
 * so every device uses the same server secret slot automatically.
 */
export async function saveFonnteVaultEnvSlot(params: {
  slot: 'primary' | 'backup_2' | 'backup_3';
  maskedToken: string;
  label: string;
  fetchImpl?: typeof fetch;
}): Promise<FonnteVaultSaveResult> {
  const committed = await commitVaultDocument({
    mode: 'env_slot',
    ciphertext: '',
    maskedToken: params.maskedToken,
    label: params.label,
    activeSlot: params.slot,
    fetchImpl: params.fetchImpl,
  });

  if (committed.ok) {
    cachedVaultState = {
      mode: 'env_slot',
      activeSlot: params.slot,
      token: null,
      label: params.label,
      maskedToken: params.maskedToken,
      updatedAt: new Date().toISOString(),
    };
    cachedVaultFetchedAt = Date.now();
    cachedVaultHasLoaded = true;
    return { ok: true, persistedAcrossDevices: true };
  }

  return {
    ok: false,
    persistedAcrossDevices: false,
    error: committed.error,
  };
}

/**
 * Clears the persisted vault document so all devices fall back to the server's
 * primary `FONNTE_TOKEN` environment variable.
 */
export async function clearFonnteVault(options?: {
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const { docUrl } = getFirestoreVaultPaths();

  try {
    const res = await fetchFn(docUrl, {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(VAULT_FETCH_TIMEOUT_MS),
    });

    if (res.ok || res.status === 404) {
      cachedVaultState = null;
      cachedVaultFetchedAt = Date.now();
      cachedVaultHasLoaded = true;
      return { ok: true };
    }

    return { ok: false, error: `Cloud vault delete HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghapus vault Fonnte.',
    };
  }
}
