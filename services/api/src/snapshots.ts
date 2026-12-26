import { collection, COLLECTIONS, DOMAINS, type CanonicalWebsiteIR } from "@webos/ir";
import {
  needsReview,
  type Review,
  type SnapshotDetail,
  type SnapshotStats,
} from "@webos/contracts";

export function statsOf(ir: CanonicalWebsiteIR): SnapshotStats {
  const counts: Record<string, number> = {};
  for (const d of DOMAINS)
    for (const c of COLLECTIONS[d]) counts[`${d}.${c}`] = collection(ir, d, c).length;
  counts["presentation.designTokens"] = Object.values(ir.presentation.designTokens).reduce(
    (n, g) => n + Object.keys(g).length,
    0,
  );
  const losses = { low: 0, medium: 0, high: 0 };
  for (const l of ir.provenance.losses) losses[l.impact]++;
  return {
    counts,
    availability: Object.fromEntries(DOMAINS.map((d) => [d, ir[d].availability])),
    losses,
    interpretations: ir.provenance.interpretations.length,
  };
}

/** §21.3: valid JSON is not enough. High-impact losses and doubtful readings each need a person's decision. */
export function blockersOf(
  ir: CanonicalWebsiteIR,
  valid: boolean,
  reviews: Review[],
): SnapshotDetail["blockers"] {
  const settled = new Set(
    reviews.filter((r) => r.decision !== "needs_work").map((r) => r.targetId),
  );
  const sentBack = new Set(
    reviews.filter((r) => r.decision === "needs_work").map((r) => r.targetId),
  );
  return {
    invalid: !valid,
    losses: ir.provenance.losses
      .filter((l) => sentBack.has(l.id) || (l.impact === "high" && !settled.has(l.id)))
      .map((l) => l.id),
    interpretations: ir.provenance.interpretations
      .filter((i) => sentBack.has(i.id) || (needsReview(i) && !settled.has(i.id)))
      .map((i) => i.id),
  };
}
export const isOpen = (b: SnapshotDetail["blockers"]): boolean =>
  b.invalid || b.losses.length > 0 || b.interpretations.length > 0;
