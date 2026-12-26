import type {
  CanonicalWebsiteIR,
  Coverage,
  DomainName,
  ExtractionProfile,
  IRValidationResult,
} from "@webos/ir";
import type { Fetcher } from "./net.js";

export interface SourceInput {
  url: string;
  projectId: string;
}
export interface ExtractionOptions {
  fetcher: Fetcher;
  /** Upper bound on pages (crawler) or items per collection (API). What is left over is recorded. */
  maxPages: number;
  now?: () => Date;
  snapshotId?: string;
  signal?: AbortSignal;
  onProgress?: (p: { done: number; queued: number; current: string }) => void;
}
export interface SourceDetectionResult {
  detected: boolean;
  platform: string;
  version: string | null;
  confidence: number;
  reasons: string[];
}
/** What a profile can and cannot discover, declared up front (§19.4). */
export interface ProfileDeclaration {
  profile: ExtractionProfile;
  can: string[];
  cannot: string[];
  coverage: Record<DomainName, Record<string, Coverage>>;
}
export interface SourceInspectionResult {
  input: SourceInput;
  options: ExtractionOptions;
  detection: SourceDetectionResult;
  profile: ProfileDeclaration;
}
/** §19.2. `validate` is the shared validator: an adapter never grades its own work (ADR-005). */
export interface SourceAdapter {
  readonly name: string;
  readonly version: string;
  readonly profiles: ProfileDeclaration[];
  identify(input: SourceInput, options: ExtractionOptions): Promise<SourceDetectionResult>;
  inspect(input: SourceInput, options: ExtractionOptions): Promise<SourceInspectionResult>;
  extract(inspection: SourceInspectionResult): Promise<CanonicalWebsiteIR>;
  validate(ir: CanonicalWebsiteIR): Promise<IRValidationResult>;
}
