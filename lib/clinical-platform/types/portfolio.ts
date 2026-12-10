/**
 * Clinical Data Platform: seeded synthetic portfolio types.
 */
import type { StudyDefinition } from "@/lib/study-data";

/** Options for generating a portfolio. */
export interface PortfolioOptions {
  /** Seed: an integer from 0 to 4294967295. The same seed gives the same portfolio. */
  readonly seed: number;
  /**
   * Optional Study Data Pipeline study definition that replaces the default
   * DEMO-301 pipeline-backed slot in the synthetic portfolio.
   */
  readonly studyDefinition?: StudyDefinition;
}
