// Pure batch-planning helpers for one worker's claimed questions. No I/O, so
// every rule here is unit-testable with node --test.

import { compareSolve, needsHuman, type Flag, type VerifyQuestion } from "./checks.ts";
import type { StepScope } from "./payload.ts";

/** A question is verifiable only when it is a live MCQ. */
export function isVerifiableQuestion(
  q: (VerifyQuestion & { deleted_at?: string | null }) | undefined,
): boolean {
  if (!q) return false;
  if (q.deleted_at) return false;
  return (q.type ?? "mcq") === "mcq";
}

export type BatchPlan = {
  /** Ordered indices that cannot be blind-solved from text and need a human. */
  humans: Set<number>;
  /** Ordered indices that go into the blind solve. */
  solve: number[];
  /** Scope per check-payload ref (q1..qn). */
  scopes: Record<string, StepScope>;
  /** Human-readable reason per question id. */
  humanReasons: Map<string, string>;
};

export function planBatch(
  ordered: VerifyQuestion[],
  strongVerified: boolean[],
): BatchPlan {
  const humans = new Set<number>();
  const humanReasons = new Map<string, string>();
  const solve: number[] = [];
  ordered.forEach((q, i) => {
    const reason = needsHuman(q);
    if (reason) {
      humans.add(i);
      humanReasons.set(q.id, reason);
    } else {
      solve.push(i);
    }
  });
  const scopes: Record<string, StepScope> = {};
  ordered.forEach((_, i) => {
    scopes[`q${i + 1}`] = strongVerified[i] || humans.has(i) ? "typos_translation" : "full";
  });
  return { humans, solve, scopes, humanReasons };
}

/**
 * A blind-solve mismatch becomes a flag only when the stronger model also
 * disagrees with the stored key. A null pick or an agreement with the key
 * keeps the question unflagged.
 */
export function confirmDisagreement(
  q: VerifyQuestion,
  confirmChoice: number | null,
): boolean {
  if (confirmChoice === null) return false;
  return compareSolve(q, confirmChoice) !== null;
}

/** How many confirm failures an item gets before it is flagged unconfirmed. */
export const MAX_CONFIRM_FAILURES = 3;

/**
 * After a failed confirmation: keep the item queued for another try, or stop
 * retrying and record what we have as a low-severity unconfirmed flag.
 */
export function confirmFailureOutcome(previousFailures: number): "defer" | "flag_unconfirmed" {
  return previousFailures + 1 >= MAX_CONFIRM_FAILURES ? "flag_unconfirmed" : "defer";
}

/** Downgrades a mismatch to a low-severity flag that says it is unconfirmed. */
export function unconfirmedFlag(flag: Flag, failures: number, note?: string): Flag {
  const why = note && note.trim()
    ? `unconfirmed (${note.trim()}): ${flag.reason}`
    : `unconfirmed after ${failures} failed confirmations: ${flag.reason}`;
  return { ...flag, severity: "low", reason: why };
}

/**
 * True when every confirmation model is paused past `nowMs` (free-tier daily
 * quota gone until Pacific midnight), so retrying the item is pointless today.
 */
export function allConfirmModelsPaused(
  models: string[],
  pausedUntilMs: Record<string, number>,
  nowMs: number,
): boolean {
  if (models.length === 0) return false;
  return models.every((m) => (pausedUntilMs[m] ?? 0) > nowMs);
}

/** Order of confirmation models tried for one item. */
export function confirmModelOrder(models: string[]): string[] {
  return models.filter((m) => typeof m === "string" && m.length > 0);
}
