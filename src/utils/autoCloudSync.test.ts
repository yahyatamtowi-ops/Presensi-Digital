import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_SCHOOL_WORKSPACE_ID,
  resolveActiveCloudWorkspaceId,
  resolveEffectiveGasScriptUrl,
  shouldApplyCloudCollectionSnapshot,
  shouldApplyGasCollectionUpdate,
  shouldBridgeGasDataToFirestore,
} from './autoCloudSync';
import { DEFAULT_GAS_WEBAPP_URL } from './startupSyncPrompt';

describe('autoCloudSync coordinator', () => {
  it('always resolves to the canonical shared school workspace ID regardless of Google Auth state', () => {
    assert.equal(resolveActiveCloudWorkspaceId(null), AUTO_SCHOOL_WORKSPACE_ID);
    assert.equal(resolveActiveCloudWorkspaceId(undefined), AUTO_SCHOOL_WORKSPACE_ID);
    assert.equal(resolveActiveCloudWorkspaceId('some_google_uid_123'), AUTO_SCHOOL_WORKSPACE_ID);
    assert.match(AUTO_SCHOOL_WORKSPACE_ID, /^[a-zA-Z0-9_-]{1,128}$/);
  });

  it('auto-populates DEFAULT_GAS_WEBAPP_URL when saved URL is empty and preserves custom URLs', () => {
    assert.equal(resolveEffectiveGasScriptUrl(''), DEFAULT_GAS_WEBAPP_URL);
    assert.equal(resolveEffectiveGasScriptUrl('   '), DEFAULT_GAS_WEBAPP_URL);
    assert.equal(resolveEffectiveGasScriptUrl(undefined), DEFAULT_GAS_WEBAPP_URL);
    assert.equal(
      resolveEffectiveGasScriptUrl('  https://script.google.com/macros/s/custom/exec  '),
      'https://script.google.com/macros/s/custom/exec'
    );
  });

  it('bridges Google Sheets data to Firestore once when Firestore is server-hydrated and empty, and prevents fresh-device write races', () => {
    const gasResult = {
      ok: true,
      hasRemoteData: true,
      studentsCount: 42,
      recordsCount: 15,
      accountsCount: 5,
      schedulesCount: 8,
      subjectRecordsCount: 0,
    };

    // CRITICAL: Must NOT bridge before Firestore finishes initial server hydration on a fresh Netlify device
    assert.equal(
      shouldBridgeGasDataToFirestore({
        cloudConnected: true,
        cloudServerHydrated: false,
        alreadyBridged: false,
        forcePullRemote: false,
        gasResult,
        cloudCountsBeforeGas: { students: 0, records: 0, schedules: 0, accounts: 0 },
      }),
      false
    );

    // Initial bridge when Firestore server confirms 0 students
    assert.equal(
      shouldBridgeGasDataToFirestore({
        cloudConnected: true,
        cloudServerHydrated: true,
        alreadyBridged: false,
        forcePullRemote: false,
        gasResult,
        cloudCountsBeforeGas: { students: 0, records: 0, schedules: 0, accounts: 0 },
      }),
      true
    );

    // Do NOT loop on subsequent 10-second background polls after already bridged
    assert.equal(
      shouldBridgeGasDataToFirestore({
        cloudConnected: true,
        cloudServerHydrated: true,
        alreadyBridged: true,
        forcePullRemote: false,
        gasResult,
        cloudCountsBeforeGas: { students: 0, records: 0, schedules: 0, accounts: 0 },
      }),
      false
    );

    // Do NOT waste writes when Firestore already has populated collections
    assert.equal(
      shouldBridgeGasDataToFirestore({
        cloudConnected: true,
        cloudServerHydrated: true,
        alreadyBridged: false,
        forcePullRemote: false,
        gasResult,
        cloudCountsBeforeGas: { students: 42, records: 15, schedules: 8, accounts: 5 },
      }),
      false
    );

    // Always allow explicit forcePullRemote mirror when cloud is connected
    assert.equal(
      shouldBridgeGasDataToFirestore({
        cloudConnected: true,
        cloudServerHydrated: false,
        alreadyBridged: true,
        forcePullRemote: true,
        gasResult,
        cloudCountsBeforeGas: { students: 42, records: 15, schedules: 8, accounts: 5 },
      }),
      true
    );

    // Never bridge when offline / cloud disconnected or GAS failed
    assert.equal(
      shouldBridgeGasDataToFirestore({
        cloudConnected: false,
        cloudServerHydrated: true,
        alreadyBridged: false,
        forcePullRemote: true,
        gasResult,
        cloudCountsBeforeGas: { students: 0, records: 0, schedules: 0, accounts: 0 },
      }),
      false
    );
  });

  it('prevents background 10s Google Sheets polls from overwriting live cross-device Firestore data', () => {
    // Firestore has live server data -> ignore background GAS poll so Device A's latest updates stay intact
    assert.equal(
      shouldApplyGasCollectionUpdate({
        forcePullRemote: false,
        cloudServerHydrated: true,
        cloudItemCount: 498,
        gasItemCount: 490,
      }),
      false
    );

    // Explicit manual forcePullRemote -> allow GAS update
    assert.equal(
      shouldApplyGasCollectionUpdate({
        forcePullRemote: true,
        cloudServerHydrated: true,
        cloudItemCount: 498,
        gasItemCount: 490,
      }),
      true
    );

    // Firestore not hydrated yet -> allow GAS fallback
    assert.equal(
      shouldApplyGasCollectionUpdate({
        forcePullRemote: false,
        cloudServerHydrated: false,
        cloudItemCount: 0,
        gasItemCount: 490,
      }),
      true
    );

    // Firestore hydrated but genuinely empty -> allow GAS fallback
    assert.equal(
      shouldApplyGasCollectionUpdate({
        forcePullRemote: false,
        cloudServerHydrated: true,
        cloudItemCount: 0,
        gasItemCount: 12,
      }),
      true
    );

    // Empty GAS payload never overwrites anything
    assert.equal(
      shouldApplyGasCollectionUpdate({
        forcePullRemote: true,
        cloudServerHydrated: false,
        cloudItemCount: 0,
        gasItemCount: 0,
      }),
      false
    );
  });

  it('protects local/GAS data from an initially empty Firestore snapshot while allowing real deletions later', () => {
    // Initially empty Firestore must NOT wipe 30 students loaded from Sheets/cache
    assert.equal(
      shouldApplyCloudCollectionSnapshot({
        incomingCount: 0,
        localCount: 30,
        hasReceivedNonEmptyCloud: false,
        gasAutoSyncConfigured: true,
      }),
      false
    );

    // Non-empty Firestore snapshot always applies
    assert.equal(
      shouldApplyCloudCollectionSnapshot({
        incomingCount: 12,
        localCount: 30,
        hasReceivedNonEmptyCloud: false,
        gasAutoSyncConfigured: true,
      }),
      true
    );

    // Once Firestore has delivered non-empty data, intentional clearing/deletion applies
    assert.equal(
      shouldApplyCloudCollectionSnapshot({
        incomingCount: 0,
        localCount: 30,
        hasReceivedNonEmptyCloud: true,
        gasAutoSyncConfigured: true,
      }),
      true
    );
  });
});
