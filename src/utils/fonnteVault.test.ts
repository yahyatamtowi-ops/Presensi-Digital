import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearFonnteVault,
  decryptFonnteVaultToken,
  deriveFonnteVaultKey,
  encryptFonnteVaultToken,
  loadFonnteVaultState,
  resetFonnteVaultCache,
  saveFonnteVaultCustomToken,
  saveFonnteVaultEnvSlot,
} from './fonnteVault.ts';
import { computeFonnteConnectionSummary } from './fonnteAutoConnect.ts';

describe('fonnteVault server-side encrypted cross-device persistence', () => {
  beforeEach(() => {
    resetFonnteVaultCache();
  });

  it('derives persistent 256-bit keys in strict server-env priority order without hardcoded secrets', () => {
    const fromSecret = deriveFonnteVaultKey({
      processEnv: {
        FONNTE_SESSION_SECRET: 'custom-secret-abc',
        SITE_ID: 'site-111',
        APP_URL: 'https://example.app',
      },
    });
    assert.equal(fromSecret.persistent, true);
    assert.equal(fromSecret.source, 'fonnte_session_secret');
    assert.equal(fromSecret.key.length, 32);

    const fromNetlifySite = deriveFonnteVaultKey({
      processEnv: { SITE_ID: 'netlify-site-xyz' },
    });
    assert.equal(fromNetlifySite.persistent, true);
    assert.equal(fromNetlifySite.source, 'netlify_site_id');

    const fromAppUrl = deriveFonnteVaultKey({
      processEnv: { APP_URL: 'https://presensi.run.app' },
    });
    assert.equal(fromAppUrl.persistent, true);
    assert.equal(fromAppUrl.source, 'app_url');

    const ephemeral = deriveFonnteVaultKey({ processEnv: {} });
    assert.equal(ephemeral.persistent, false);
    assert.equal(ephemeral.source, 'ephemeral');
    assert.equal(ephemeral.key.length, 32);
  });

  it('encrypts with AES-256-GCM (v1 envelope) and never exposes plaintext token inside ciphertext', () => {
    const rawToken = 'FnTk9876543210XyZwVu';
    const keyInfo = deriveFonnteVaultKey({ processEnv: { SITE_ID: 'sman1-kabun-netlify' } });

    const ct1 = encryptFonnteVaultToken(rawToken, keyInfo.key);
    const ct2 = encryptFonnteVaultToken(rawToken, keyInfo.key);

    assert.match(ct1, /^v1:[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    assert.notEqual(ct1, ct2, 'Fresh random IV must produce distinct ciphertexts');
    assert.equal(ct1.includes(rawToken), false, 'Plaintext token must never appear in ciphertext');

    assert.equal(decryptFonnteVaultToken(ct1, keyInfo.key), rawToken);
    assert.equal(decryptFonnteVaultToken(ct2, keyInfo.key), rawToken);
  });

  it('rejects tampered envelopes or mismatched keys safely without throwing', () => {
    const rawToken = 'FnTk_Secret_12345678';
    const keyA = deriveFonnteVaultKey({ processEnv: { SITE_ID: 'site-A' } }).key;
    const keyB = deriveFonnteVaultKey({ processEnv: { SITE_ID: 'site-B' } }).key;

    const ct = encryptFonnteVaultToken(rawToken, keyA);
    assert.equal(decryptFonnteVaultToken(ct, keyB), null);
    assert.equal(decryptFonnteVaultToken(`${ct}tampered`, keyA), null);
    assert.equal(decryptFonnteVaultToken('plaintext-token-without-v1', keyA), null);
  });

  it('persists encrypted custom token from Device A and automatically restores it on Device B after cold start', async () => {
    const rawToken = 'DeviceAToken_2026_ValidKey';
    const envReader = { processEnv: { SITE_ID: 'netlify-shared-site-01' } };

    let storedCommitBody = '';
    const vaultStore: {
      fields: Record<string, { stringValue?: string; timestampValue?: string }> | null;
    } = { fields: null };

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();

      if (method === 'POST' && url.endsWith(':commit')) {
        storedCommitBody = String(init?.body || '');
        const parsed = JSON.parse(storedCommitBody) as {
          writes: Array<{
            update: { fields: Record<string, { stringValue?: string }> };
          }>;
        };
        vaultStore.fields = {
          ...parsed.writes[0].update.fields,
          updatedAt: { timestampValue: new Date().toISOString() },
        };
        return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
      }

      if (method === 'GET' && url.endsWith('/serverVault/fonnte_token')) {
        if (!vaultStore.fields) {
          return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
        }
        return new Response(JSON.stringify({ fields: vaultStore.fields }), { status: 200 });
      }

      if (method === 'DELETE' && url.endsWith('/serverVault/fonnte_token')) {
        vaultStore.fields = null;
        return new Response('{}', { status: 200 });
      }

      return new Response('not found', { status: 404 });
    };

    // Device A saves token once
    const saved = await saveFonnteVaultCustomToken({
      token: rawToken,
      label: 'WA TU SMAN 1 Kabun',
      reader: envReader,
      fetchImpl: fakeFetch,
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.persistedAcrossDevices, true);

    // Verify raw plaintext token NEVER appears in the Firestore commit payload
    assert.equal(
      storedCommitBody.includes(rawToken),
      false,
      'Plaintext token must never be transmitted to Firestore'
    );
    assert.ok(vaultStore.fields?.ciphertext?.stringValue?.startsWith('v1:'));

    // Simulate Device B / fresh serverless cold start (empty in-memory cache, zero cookies)
    resetFonnteVaultCache();
    const restoredOnDeviceB = await loadFonnteVaultState({
      force: true,
      reader: envReader,
      fetchImpl: fakeFetch,
    });

    assert.ok(restoredOnDeviceB);
    assert.equal(restoredOnDeviceB.mode, 'custom_encrypted');
    assert.equal(restoredOnDeviceB.token, rawToken);
    assert.equal(restoredOnDeviceB.label, 'WA TU SMAN 1 Kabun');
    assert.equal(restoredOnDeviceB.keyMismatch, false);

    // Verify clearFonnteVault removes stored token across all devices
    const cleared = await clearFonnteVault({ fetchImpl: fakeFetch });
    assert.equal(cleared.ok, true);

    resetFonnteVaultCache();
    const afterClear = await loadFonnteVaultState({
      force: true,
      reader: envReader,
      fetchImpl: fakeFetch,
    });
    assert.equal(afterClear, null);
  });

  it('persists env_slot selection and marks cloud-persisted custom tokens as Terhubung Otomatis', async () => {
    const slotStore: { fields: Record<string, { stringValue?: string }> | null } = {
      fields: null,
    };
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith(':commit')) {
        const parsed = JSON.parse(String(init?.body || '')) as {
          writes: Array<{ update: { fields: Record<string, { stringValue?: string }> } }>;
        };
        slotStore.fields = parsed.writes[0].update.fields;
        return new Response('{}', { status: 200 });
      }
      if (method === 'GET' && slotStore.fields) {
        return new Response(JSON.stringify({ fields: slotStore.fields }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const res = await saveFonnteVaultEnvSlot({
      slot: 'backup_2',
      maskedToken: 'ab12***yz99',
      label: 'Nomor Cadangan 2',
      fetchImpl: fakeFetch,
    });
    assert.equal(res.ok, true);
    assert.equal(slotStore.fields?.ciphertext?.stringValue, '');

    resetFonnteVaultCache();
    const loaded = await loadFonnteVaultState({ force: true, fetchImpl: fakeFetch });
    assert.equal(loaded?.mode, 'env_slot');
    assert.equal(loaded?.activeSlot, 'backup_2');

    const summary = computeFonnteConnectionSummary({
      configured: true,
      tokenMeta: {
        configured: true,
        activeSlot: 'custom',
        activeLabel: 'WA TU',
        maskedToken: 'FnTk***yKey',
        hasRuntimeOverride: true,
        persistedAcrossDevices: true,
        storageSource: 'cloud_vault',
        availableEnvSlots: [],
      },
      deviceStatus: { checked: true, connected: true, device: '08123456789' },
      queue: {
        running: false,
        paused: false,
        tokenConfigured: true,
        nextSendAt: null,
        sentInCurrentBatch: 0,
        counts: { pending: 0, sending: 0, sent: 0, failed: 0, total: 0 },
        pacing: { minDelaySec: 20, maxDelaySec: 45, batchSize: 10, batchPauseSec: 180 },
        estimatedRemainingSec: 0,
        jobs: [],
      },
    });
    assert.equal(summary.badgeText, 'Terhubung Otomatis');
    assert.equal(summary.tone, 'emerald');
  });
});
