import test from "node:test";
import assert from "node:assert/strict";
import {
  enqueueUnique,
  markConflict,
  markFailed,
  markSending,
  markSynced,
  readyItems,
  recoverQueue,
  resolveConflict,
  retryDelay,
  strategyForEntity,
  summarizeSyncQueue,
} from "../src/index.ts";

test("recover and select due items", () => {
  const item = { id: "sale-1", state: "sending", attempts: 1, nextAttemptAt: 10 };
  const recovered = recoverQueue([item]);
  assert.equal(item.state, "sending");
  assert.equal(recovered[0].state, "pending");
  assert.equal(readyItems(recovered, 9).length, 0);
  assert.equal(readyItems(recovered, 10).length, 1);
  assert.equal(readyItems([{ ...item, state: "failed", attempts: 8 }], 100).length, 0);
  assert.equal(retryDelay(20), 300000);
  assert.ok(retryDelay(2, 0.5) >= retryDelay(2, 0));
  assert.throws(() => retryDelay(1, 1));
});

test("deduplicate by id and idempotencyKey and transition states", () => {
  const base = {
    id: "op-1",
    idempotencyKey: "dev-1:tx-1",
    entityType: "sale",
    state: "pending",
    attempts: 0,
    nextAttemptAt: 0,
  };
  const q1 = enqueueUnique([], base);
  const q2 = enqueueUnique(q1, { ...base, id: "op-2" }); // duplicate idempotencyKey
  const q3 = enqueueUnique(q2, {
    ...base,
    id: "op-3",
    idempotencyKey: "dev-1:tx-2",
  });
  assert.equal(q2.length, 1);
  assert.equal(q3.length, 2);

  const sending = markSending(q3[0], 100);
  assert.equal(sending.state, "sending");
  assert.equal(sending.attempts, 1);

  const failed = markFailed(sending, "Network timeout", 200);
  assert.equal(failed.state, "failed");
  assert.equal(failed.nextAttemptAt, 200 + retryDelay(1));

  const synced = markSynced(sending, 300);
  assert.equal(synced.state, "synced");
  assert.equal(synced.lastError, null);
  assert.throws(() => markSending(synced, 400));

  const conflict = markConflict(q3[1], "Version mismatch", 500);
  assert.equal(conflict.state, "conflict");
});

test("conflict resolution strategies and queue summary", () => {
  assert.equal(strategyForEntity("sale"), "append_only");
  assert.equal(strategyForEntity("inventory_movement"), "delta_merge");
  assert.equal(strategyForEntity("product"), "last_write_wins");
  assert.equal(strategyForEntity("unknown"), "server_wins");

  assert.equal(
    resolveConflict(
      "sale",
      { updatedAt: "2026-12-28T02:00:00Z" },
      { updatedAt: "2026-12-28T01:00:00Z" },
    ),
    "keep_remote",
  );
  assert.equal(
    resolveConflict(
      "inventory_movement",
      { updatedAt: "2026-12-28T02:00:00Z" },
      { updatedAt: "2026-12-28T01:00:00Z" },
    ),
    "manual_review",
  );
  assert.equal(
    resolveConflict(
      "product",
      { updatedAt: "2026-12-28T02:00:00Z", version: 2 },
      { updatedAt: "2026-12-28T01:00:00Z", version: 1 },
    ),
    "keep_local",
  );
  assert.equal(
    resolveConflict(
      "product",
      { updatedAt: "2026-12-28T02:00:00Z", version: 2 },
      { updatedAt: "2026-12-28T02:00:00Z", version: 3 },
    ),
    "keep_remote",
  );

  const summary = summarizeSyncQueue(
    [
      { id: "1", state: "pending", attempts: 0, nextAttemptAt: 0 },
      { id: "2", state: "failed", attempts: 1, nextAttemptAt: 0 },
      { id: "3", state: "synced", attempts: 1, nextAttemptAt: 0 },
    ],
    true,
    999,
  );
  assert.equal(summary.status, "attention");
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.syncedCount, 1);
  assert.equal(summarizeSyncQueue([], false).status, "offline");
});
