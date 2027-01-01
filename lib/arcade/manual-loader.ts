/**
 * Lightweight Field Manual Loader & Title Registry
 *
 * Depth-2 entry point for UI triggers that need manual existence checks and
 * accessible titles without eagerly bundling all 16 field manual bodies.
 */

import type { FieldManualData } from "./manuals/types";

export type { FieldManualData } from "./manuals/types";

export const MANUAL_TITLES = {
  proof: "Logical Proof Canvas",
  patrol: "Patrol Shift",
  "working-with-duck": "Working With Duck",
  "laser-loon": "Laser Loon: Quest for the State Flag",
  "quasi-puzzler": "Quasi-Perfect Puzzler",
  "garmin-watch": "Monkey C Mayhem",
  "clinical-chaos": "Clinical Trial Chaos: CDISC Compliance",
  "study-director": "Study Director: Everything Is Fine",
  "patty-drive-thru": "Patty's Drive-Thru",
  "for-better-or-bulk": "For Better or Bulk",
  "protocol-drift": "Trial Data Pipeline Simulator",
  "trial-and-error": "Trial & Error: Biostat Ops",
  "retro-labyrinth": "Retro Labyrinth: Graveyard Roguelike",
  "meme-vault": "Meme Vault",
  crf: "CRF Studio",
  simulator: "Architectural Archetype Simulator",
} as const;

export type ManualId = keyof typeof MANUAL_TITLES;

const MANUAL_LOADERS: Record<ManualId, () => Promise<FieldManualData>> = {
  proof: () => import("./manuals/proof").then((m) => m.PROOF_MANUAL),
  patrol: () => import("./manuals/patrol").then((m) => m.PATROL_MANUAL),
  "working-with-duck": () =>
    import("./manuals/working-with-duck").then(
      (m) => m.WORKING_WITH_DUCK_MANUAL
    ),
  "laser-loon": () =>
    import("./manuals/laser-loon").then((m) => m.LASER_LOON_MANUAL),
  "quasi-puzzler": () =>
    import("./manuals/quasi-puzzler").then((m) => m.QUASI_PUZZLER_MANUAL),
  "garmin-watch": () =>
    import("./manuals/garmin-watch").then((m) => m.GARMIN_WATCH_MANUAL),
  "clinical-chaos": () =>
    import("./manuals/clinical-chaos").then((m) => m.CLINICAL_CHAOS_MANUAL),
  "study-director": () =>
    import("./manuals/study-director").then((m) => m.STUDY_DIRECTOR_MANUAL),
  "patty-drive-thru": () =>
    import("./manuals/patty-drive-thru").then((m) => m.PATTY_DRIVE_THRU_MANUAL),
  "for-better-or-bulk": () =>
    import("./manuals/for-better-or-bulk").then(
      (m) => m.FOR_BETTER_OR_BULK_MANUAL
    ),
  "protocol-drift": () =>
    import("./manuals/protocol-drift").then((m) => m.PROTOCOL_DRIFT_MANUAL),
  "trial-and-error": () =>
    import("./manuals/trial-and-error").then((m) => m.TRIAL_AND_ERROR_MANUAL),
  "retro-labyrinth": () =>
    import("./manuals/retro-labyrinth").then((m) => m.RETRO_LABYRINTH_MANUAL),
  "meme-vault": () =>
    import("./manuals/meme-vault").then((m) => m.MEME_VAULT_MANUAL),
  crf: () => import("./manuals/crf").then((m) => m.CRF_MANUAL),
  simulator: () =>
    import("./manuals/simulator").then((m) => m.SIMULATOR_MANUAL),
};

const manualCache = new Map<ManualId, FieldManualData>();
const inflightManualLoads = new Map<ManualId, Promise<FieldManualData>>();

export function isManualId(id: string): id is ManualId {
  return Object.prototype.hasOwnProperty.call(MANUAL_TITLES, id);
}

export function getCachedGameManual(
  manualId: string
): FieldManualData | undefined {
  if (!isManualId(manualId)) {
    return undefined;
  }
  return manualCache.get(manualId);
}

export function loadGameManual(
  manualId: string
): Promise<FieldManualData | undefined> {
  if (!isManualId(manualId)) {
    return Promise.resolve(undefined);
  }

  const cached = manualCache.get(manualId);
  if (cached) {
    return Promise.resolve(cached);
  }

  const inflight = inflightManualLoads.get(manualId);
  if (inflight) {
    return inflight;
  }

  const request = MANUAL_LOADERS[manualId]()
    .then((manual) => {
      manualCache.set(manualId, manual);
      inflightManualLoads.delete(manualId);
      return manual;
    })
    .catch((err) => {
      inflightManualLoads.delete(manualId);
      throw err;
    });

  inflightManualLoads.set(manualId, request);
  return request;
}
