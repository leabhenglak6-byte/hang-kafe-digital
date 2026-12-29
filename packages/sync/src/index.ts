export type QueueState = "pending" | "sending" | "failed" | "synced" | "conflict";

export interface QueueItem {
  id: string;
  idempotencyKey?: string;
  entityType?: string;
  state: QueueState;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string | null;
  createdAt?: number;
  updatedAt?: number;
}

export const DEFAULT_MAX_RETRY_DELAY_MS = 300_000;
export const DEFAULT_BASE_RETRY_DELAY_MS = 1_000;
export const DEFAULT_MAX_ATTEMPTS = 8;

// Recover interrupted sends after a process restart or unexpected network drop.
export function recoverQueue<T extends QueueItem>(items: readonly T[]): T[] {
  return items.map((item) =>
    item.state === "sending" ? { ...item, state: "pending" } : { ...item },
  );
}

/**
 * Exponential backoff delay capped at 5 minutes.
 * Pass `jitterRatio` in [0, 1) to spread concurrent device retries after an outage.
 */
export function retryDelay(attempts: number, jitterRatio = 0): number {
  if (!Number.isSafeInteger(attempts) || attempts < 0) {
    throw new RangeError("Invalid attempts");
  }
  if (typeof jitterRatio !== "number" || jitterRatio < 0 || jitterRatio >= 1) {
    throw new RangeError("jitterRatio must be in [0, 1)");
  }
  const base = Math.min(
    DEFAULT_MAX_RETRY_DELAY_MS,
    DEFAULT_BASE_RETRY_DELAY_MS * 2 ** Math.min(attempts, 18),
  );
  if (jitterRatio === 0) return base;
  const jitter = Math.round(base * 0.2 * jitterRatio);
  return Math.min(DEFAULT_MAX_RETRY_DELAY_MS, base + jitter);
}

export function readyItems<T extends QueueItem>(
  items: readonly T[],
  now: number,
  maxAttempts: number = DEFAULT_MAX_ATTEMPTS,
): T[] {
  return items.filter(
    (item) =>
      (item.state === "pending" || item.state === "failed") &&
      item.attempts < maxAttempts &&
      item.nextAttemptAt <= now,
  );
}

/**
 * Prevent duplicate queue entries by `id` or `idempotencyKey`.
 */
export function enqueueUnique<T extends QueueItem>(
  items: readonly T[],
  candidate: T,
): T[] {
  const duplicate = items.some(
    (existing) =>
      existing.id === candidate.id ||
      (candidate.idempotencyKey !== undefined &&
        existing.idempotencyKey !== undefined &&
        existing.idempotencyKey === candidate.idempotencyKey),
  );
  if (duplicate) return items.map((item) => ({ ...item }));
  return [...items.map((item) => ({ ...item })), { ...candidate }];
}

export function markSending<T extends QueueItem>(item: T, now: number): T {
  if (item.state === "synced") {
    throw new RangeError("Cannot resend a synced item");
  }
  return {
    ...item,
    state: "sending",
    attempts: item.attempts + 1,
    updatedAt: now,
  };
}

export function markSynced<T extends QueueItem>(item: T, now: number): T {
  return {
    ...item,
    state: "synced",
    lastError: null,
    updatedAt: now,
  };
}

export function markFailed<T extends QueueItem>(
  item: T,
  errorMessage: string,
  now: number,
  jitterRatio = 0,
): T {
  return {
    ...item,
    state: "failed",
    lastError: errorMessage,
    nextAttemptAt: now + retryDelay(item.attempts, jitterRatio),
    updatedAt: now,
  };
}

export function markConflict<T extends QueueItem>(
  item: T,
  reason: string,
  now: number,
): T {
  return {
    ...item,
    state: "conflict",
    lastError: reason,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Conflict Resolution Policies (Deterministic across Web / iOS / Android)
// ---------------------------------------------------------------------------

export type ConflictStrategy = "append_only" | "server_wins" | "last_write_wins" | "delta_merge";

export function strategyForEntity(entityType: string): ConflictStrategy {
  switch (entityType) {
    case "sale":
      return "append_only";
    case "inventory_movement":
      return "delta_merge";
    case "category":
    case "product":
    case "product_variant":
    case "customer":
      return "last_write_wins";
    default:
      return "server_wins";
  }
}

export interface TimestampedVersion {
  updatedAt: string;
  version?: number;
}

export type ResolutionDecision = "keep_local" | "keep_remote" | "manual_review";

/**
 * Resolve concurrent edits between a local record and the server record.
 * Sales are append-only (never overwritten) and inventory uses atomic deltas.
 */
export function resolveConflict(
  entityType: string,
  local: TimestampedVersion,
  remote: TimestampedVersion,
): ResolutionDecision {
  const strategy = strategyForEntity(entityType);
  if (strategy === "append_only") {
    // Sales are idempotent by clientTxId; server copy is authoritative if already recorded.
    return "keep_remote";
  }
  if (strategy === "delta_merge") {
    // Both movements must be preserved via atomic delta apply.
    return "manual_review";
  }
  if (strategy === "server_wins") {
    return "keep_remote";
  }

  // Last-write-wins: prefer higher server version when equal timestamps exist.
  const localMs = Date.parse(local.updatedAt);
  const remoteMs = Date.parse(remote.updatedAt);
  if (Number.isNaN(localMs) || Number.isNaN(remoteMs)) return "manual_review";
  if (remoteMs > localMs) return "keep_remote";
  if (localMs > remoteMs) return "keep_local";

  const localVer = local.version ?? 0;
  const remoteVer = remote.version ?? 0;
  return localVer > remoteVer ? "keep_local" : "keep_remote";
}

// ---------------------------------------------------------------------------
// Sync Status Indicator Summary (shared by Web, Android, iOS)
// ---------------------------------------------------------------------------

export type SyncHealthStatus = "online" | "offline" | "syncing" | "attention" | "conflict";

export interface SyncStatusSummary {
  status: SyncHealthStatus;
  pendingCount: number;
  sendingCount: number;
  failedCount: number;
  conflictCount: number;
  syncedCount: number;
  lastSyncedAt: number | null;
}

export function summarizeSyncQueue(
  items: readonly QueueItem[],
  isOnline: boolean,
  lastSyncedAt: number | null = null,
): SyncStatusSummary {
  let pendingCount = 0;
  let sendingCount = 0;
  let failedCount = 0;
  let conflictCount = 0;
  let syncedCount = 0;

  for (const item of items) {
    if (item.state === "pending") pendingCount += 1;
    else if (item.state === "sending") sendingCount += 1;
    else if (item.state === "failed") failedCount += 1;
    else if (item.state === "conflict") conflictCount += 1;
    else if (item.state === "synced") syncedCount += 1;
  }

  let status: SyncHealthStatus = "online";
  if (!isOnline) status = "offline";
  else if (conflictCount > 0) status = "conflict";
  else if (sendingCount > 0) status = "syncing";
  else if (failedCount > 0) status = "attention";

  return {
    status,
    pendingCount,
    sendingCount,
    failedCount,
    conflictCount,
    syncedCount,
    lastSyncedAt,
  };
}
