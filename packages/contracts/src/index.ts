/* Typed API contracts, shared by services/api and apps/web. */
import type {
  Availability,
  ComparisonResult,
  IRValidationResult,
  Interpretation,
  Loss,
  Manifest,
  Site,
} from "@webos/ir";
import { z } from "zod";

export const ROLES = ["admin", "operator", "reviewer", "viewer"] as const;
export type Role = (typeof ROLES)[number];
export type Permission =
  | "project:write"
  | "run:start"
  | "review:write"
  | "snapshot:accept"
  | "audit:read"
  | "member:write";
export const PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: [
    "project:write",
    "run:start",
    "review:write",
    "snapshot:accept",
    "audit:read",
    "member:write",
  ],
  operator: ["project:write", "run:start"],
  reviewer: ["review:write", "snapshot:accept", "audit:read"],
  viewer: [],
};

export const ProjectInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    sourceUrl: z.string().trim().max(500).url(),
    /** Why we may inventory this website (§22.5). Kept with the project and audited. */
    authorizationBasis: z.enum(["owner", "written_consent", "contract"]),
    authorizationNote: z.string().trim().min(5).max(500),
  })
  .strict();
export type ProjectInput = z.infer<typeof ProjectInput>;
export const RunInput = z
  .object({
    adapter: z.enum(["generic-crawler", "wordpress"]),
    maxPages: z.number().int().min(1).max(500).default(100),
  })
  .strict();
export type RunInput = z.input<typeof RunInput>;
export const ReviewInput = z
  .object({
    targetIds: z.array(z.string().max(200)).min(1).max(500),
    decision: z.enum(["approved", "rejected", "corrected", "accepted_loss", "needs_work"]),
    correction: z.string().trim().min(1).max(500).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((r) => r.decision !== "corrected" || !!r.correction, {
    message: "correction is required",
    path: ["correction"],
  })
  .refine((r) => !["accepted_loss", "rejected", "needs_work"].includes(r.decision) || !!r.note, {
    message: "note is required",
    path: ["note"],
  });
export type ReviewInput = z.infer<typeof ReviewInput>;
export type Decision = ReviewInput["decision"];
export const AcceptInput = z.object({ note: z.string().trim().min(5).max(1000) }).strict();

export interface Me {
  principalId: string;
  displayName: string;
  /** null: signed in, but nobody has given this person a role yet. */
  role: Role | null;
  orgId: string;
  orgName: string;
  permissions: readonly Permission[];
}
/** How people sign in here. `development` is refused in production (ADR-010). */
export type SignInOptions =
  | { mode: "development" }
  | { mode: "iios"; googleClientId: string | null; emailCode: boolean };
export type SignInResult =
  | { token: string; orgId: string; expiresAt: string }
  | { choose: { orgId: string; orgName: string }[]; ticket?: string };
export interface MemberRow {
  principalId: string;
  displayName: string;
  role: Role | null;
  roleSetBy: string | null;
  lastSignIn: string | null;
}
export const RoleInput = z.object({ role: z.enum(ROLES).nullable() }).strict();
export interface Persona {
  orgId: string;
  orgName: string;
  principalId: string;
  displayName: string;
  role: Role;
}
export type RunStatus = "running" | "succeeded" | "failed" | "cancelled";
export interface Run {
  id: string;
  projectId: string;
  adapter: string;
  maxPages: number;
  status: RunStatus;
  progress: { done: number; queued: number; current: string } | null;
  error: string | null;
  snapshotId: string | null;
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
}
export interface SnapshotStats {
  counts: Record<string, number>;
  availability: Record<string, Availability>;
  losses: Record<Loss["impact"], number>;
  interpretations: number;
}
export interface SnapshotHead {
  id: string;
  projectId: string;
  adapter: string;
  profile: string;
  contentHash: string;
  valid: boolean;
  stats: SnapshotStats;
  createdAt: string;
  accepted: boolean;
}
export interface ProjectHead {
  id: string;
  name: string;
  sourceUrl: string;
  authorizationBasis: ProjectInput["authorizationBasis"];
  authorizationNote: string;
  createdAt: string;
  latest: SnapshotHead | null;
  running: boolean;
}
export interface ProjectDetail extends ProjectHead {
  runs: Run[];
  snapshots: SnapshotHead[];
}
export interface Review {
  targetId: string;
  decision: Decision;
  correction: string | null;
  note: string | null;
  by: string;
  at: string;
}
export interface SnapshotDetail extends SnapshotHead {
  projectName: string;
  documentHash: string;
  manifest: Manifest;
  site: Site;
  validation: IRValidationResult;
  /** The decision in force for each interpretation or loss: the latest one. */
  reviews: Review[];
  acceptance: { by: string; at: string; note: string } | null;
  /** What still stands between this snapshot and acceptance (§21.3). */
  blockers: { invalid: boolean; losses: string[]; interpretations: string[] };
}
export interface SnapshotComparison extends ComparisonResult {
  left: Pick<SnapshotHead, "id" | "adapter" | "createdAt">;
  right: Pick<SnapshotHead, "id" | "adapter" | "createdAt">;
}
export interface AuditEvent {
  id: string;
  at: string;
  by: string;
  action: string;
  resource: Record<string, unknown>;
  outcome: "allowed" | "denied";
}
export interface ApiError {
  error: string;
  message: string;
}

/** Readings below this confidence need a person before a snapshot can be accepted. */
export const REVIEW_BELOW = 0.7;
export const needsReview = (i: Pick<Interpretation, "confidence">): boolean =>
  i.confidence < REVIEW_BELOW;
