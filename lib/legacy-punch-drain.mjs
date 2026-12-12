// Legacy punch drain — deliver-on-upgrade for the removed offline
// outbox (owner decision, 2026-12-11: restore pre-offline timekeeping).
//
// Punches queued by the old app live ONLY on employee phones, in the
// IndexedDB database `workteams-punch-outbox` (stores `punches` +
// `receipts`) or its localStorage fallback `workteams-punch-outbox-v1`.
// The restored app NEVER enqueues new punches and NEVER deletes those
// stores. When the restored app loads, this module reads whatever the
// old app left behind and delivers it through the existing API routes
// — with each punch's original punchId and tappedAt, so the server
// records the original device time exactly as the outbox would have —
// and a record is removed from the store ONLY after read-back
// confirmation, using the outbox engine's own delivery discipline
// (lib/punch-outbox.mjs, retained for this drain alone).
//
// Records the server permanently refuses stay in the store, visible in
// the pending list, for manager reconciliation through the audited
// correction paths. Records belonging to another member on a shared
// phone are never delivered under the wrong session and never removed.
//
// Fleet-level zero-pending verification cannot be done from code: a
// phone that never opens the restored app keeps its queue untouched
// (by design — nothing here deletes it), so zero-pending across the
// fleet remains an operational pre-release gate.

import {
  createPunchOutbox,
  createIndexedDbStorage,
  createLocalStorageAdapter,
  PUNCH_OUTBOX_DB_NAME,
} from "./punch-outbox.mjs";

export const LEGACY_PUNCH_DB_NAME = PUNCH_OUTBOX_DB_NAME;
export const LEGACY_PUNCH_LOCALSTORAGE_KEY = "workteams-punch-outbox-v1";
export const LEGACY_OFFLINE_CONTEXT_KEY_PREFIX = "workteams-offline-context-v1";

function legacyStorages() {
  const storages = [];
  if (typeof indexedDB !== "undefined") {
    storages.push({ kind: "indexeddb", storage: createIndexedDbStorage() });
  }
  if (typeof localStorage !== "undefined") {
    storages.push({ kind: "localstorage", storage: createLocalStorageAdapter(localStorage) });
  }
  return storages;
}

// Read every still-pending legacy punch on this device without sending
// anything. Returns [] when no legacy store exists.
export async function inspectLegacyPunches() {
  const pending = [];
  for (const { storage } of legacyStorages()) {
    const box = createPunchOutbox({
      storage,
      send: async () => { throw new Error("inspect-only"); },
      canSend: () => false,
      drainIntervalMs: 0,
    });
    try {
      const snap = await box.load();
      pending.push(...snap.records);
    } catch {
      /* a store that cannot be read is left exactly as found */
    } finally {
      box.stop();
    }
  }
  return pending;
}

// Deliver pending legacy punches for the signed-in member/company, in
// tap order, removing each record only after read-back confirmation.
// send/confirm are the page's existing route/read-back functions (the
// same ones the outbox used). Returns { delivered, pending } where
// pending is every record still in the stores afterwards — including
// other members' records and server-refused (blocked) ones.
export async function drainLegacyPunches({ send, confirm, canDeliver, onDelivered }) {
  let delivered = 0;
  const pending = [];
  for (const { storage } of legacyStorages()) {
    const box = createPunchOutbox({
      storage,
      send,
      confirm,
      canSend: canDeliver,
      onDelivered: (punch, entry) => {
        delivered += 1;
        if (onDelivered) onDelivered(punch, entry);
      },
      drainIntervalMs: 0,
      backoffMs: [0],
    });
    try {
      await box.load();
      await box.drainOnce();
      pending.push(...box.snapshot().records);
    } catch {
      /* delivery failures leave the records in place for the next load */
      try { pending.push(...box.snapshot().records); } catch { /* store unreadable */ }
    } finally {
      box.stop();
    }
  }
  return { delivered, pending };
}
