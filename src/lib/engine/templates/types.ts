import type { DecisionImpact } from "@/lib/contracts";

export type ProjectDomain = "website" | "design" | "video" | "general";

export interface DecisionTemplate {
  /** Stable concept key used for idempotent deduplication. */
  key: string;
  title: string;
  question: string;
  impact: DecisionImpact;
  options: ReadonlyArray<{ label: string }>;
  /** Pattern matching existing AI-discovered decisions that already cover this concept. */
  coveredBy: RegExp;
  /** If provided, the template activates only when active project context matches. */
  contextRequired?: RegExp;
  /** If provided, the template is suppressed when project context matches. */
  excludedBy?: RegExp;
}
