/**
 * Arcade progress (#2371, #2548): typed stores and slices over the keys the
 * games already write, one change event, one rule for damaged values, and
 * the joins that merge two copies of a profile.
 */

export {
  ARCADE_CORRUPT_SUFFIX,
  ARCADE_PROGRESS_CHANGED_EVENT,
  createArcadeStore,
  onArcadeProgressNotice,
} from "./store";
export type {
  ArcadeProgressNotice,
  ArcadeStore,
  ArcadeStoreOptions,
} from "./store";
export { defineSlice, read, subscribe, useProgress, write } from "./slice";
export type {
  ArcadeSlice,
  ArcadeSliceClass,
  ArcadeSliceDefinition,
  ArcadeSliceFormat,
  ArcadeSliceInfo,
  ArcadeSliceSchema,
} from "./slice";
export { ARCADE_PROGRESS_CATALOG, getArcadeCatalogEntry } from "./catalog";
export type { ArcadeCatalogEntry } from "./catalog";
export {
  clinicalChaosEndlessBestSlice,
  forBetterOrBulkBestTimesSlice,
  garminBadgesSlice,
  garminBestSplitsSlice,
  garminRaceBoardsSlice,
  garminTrainingPlanSlice,
  getTrialAndErrorRunSaveSlice,
  laserLoonStarsSlice,
  memeVaultEchoBestSlice,
  memeVaultUnlockedSlice,
  pattyDriveThruWeekBestSlice,
  pattyDriveThruWeekSaveSlice,
  protocolDriftEfficiencyBestsSlice,
  quasiPuzzlerCustomTheoremsSlice,
  quasiPuzzlerSandboxSlice,
  retroLabyrinthProfileSlice,
  retroLabyrinthQuickRunBestSlice,
  retroLabyrinthRunSaveSlice,
  studyDirectorCareerSlice,
  studyDirectorSaveSlice,
  studyDirectorWorldSaveSlice,
  trialAndErrorAct1SaveSlice,
  trialAndErrorAct2SaveSlice,
  trialAndErrorAct3SaveSlice,
  trialAndErrorCampaignSaveSlice,
  trialAndErrorCodexSlice,
  workingWithDuckAccessoriesSlice,
  workingWithDuckBestStarsSlice,
  workingWithDuckEndlessBestSlice,
  workingWithDuckSprintBestsSlice,
  workingWithDuckUnlockedFactsSlice,
} from "./game-slices";
export {
  ARCADE_UNIFIED_PROGRESS_KEY,
  arcadeCoreSlice,
  mergeArcadeProgress,
  parseScoreValue,
} from "./core";
export type { ArcadeProgress } from "./core";
export { arcadeDailySlice, mergeArcadeDailyProgress } from "./daily-slice";
export {
  ARCADE_COACH_MARKS_KEY,
  arcadeCoachMarksSlice,
  hasSeenCoachMarks,
  setCoachMarksSeen,
} from "./coach-marks-slice";
export type { ArcadeCoachMarks } from "./coach-marks-slice";
export {
  ARCADE_TUTORIALS_KEY,
  arcadeTutorialsSlice,
  setTutorialOutcome,
  shouldOfferTutorial,
} from "./tutorials-slice";
export type {
  ArcadeTutorials,
  TutorialOutcome,
  TutorialRecord,
} from "./tutorials-slice";
export {
  ARCADE_DEVICE_SETTINGS_KEY,
  DEFAULT_DEVICE_SETTINGS,
  DEVICE_LAYOUT_MIN_WIDTH,
  arcadeDeviceSettingsSlice,
  effectiveLayout,
  getDeviceSettings,
  layoutFits,
  setDeviceSettings,
  useDeviceSettings,
} from "./device-settings-slice";
export type {
  ArcadeDeviceSettings,
  ArcadeDeviceSettingsPatch,
  DeviceDockSize,
  DeviceHandedness,
  DeviceLayout,
} from "./device-settings-slice";
// Backup, restore, and reset live in `./backup.ts` and are exposed through the
// dedicated `@/lib/arcade/backup` entry point so root-layout consumers of
// `@/lib/arcade` never pull `zod`, `@/lib/garmin`, or `@/lib/protocol-drift`
// into the initial shared client bundle.
