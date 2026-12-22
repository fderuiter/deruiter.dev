/**
 * Arcade backup, merge-safe restore, and confirmed reset entry point (#2549).
 *
 * Exposed as a dedicated root entry point of `@/lib/arcade` (alongside
 * `@/lib/arcade/daily` and `@/lib/arcade/daily-store`) rather than re-exported
 * from `@/lib/arcade/index.ts`, so root-layout clients that read arcade
 * achievements or metadata never pull `zod`, `@/lib/garmin`, or
 * `@/lib/protocol-drift` into the initial shared bundle.
 */

export {
  ARCADE_BACKUP_FORMAT,
  ARCADE_BACKUP_VERSION,
  PROTOCOL_DRIFT_AUTOSAVE_SLOT_ID,
  applyArcadeBackupRestore,
  computeArcadeBackupChecksum,
  exportArcadeBackup,
  parseArcadeBackup,
  previewArcadeBackupRestore,
  resetAllArcadeProgress,
  resetArcadeGameProgress,
  serializeArcadeBackup,
} from "./progress/backup";
export type {
  ApplyArcadeBackupOptions,
  ArcadeBackupFile,
  ArcadeBackupGarminGhost,
  ArcadeBackupPayload,
  ArcadeBackupProfileData,
  ArcadeBackupSavesData,
  ArcadeResetResult,
  ArcadeRestoreDailyGains,
  ArcadeRestoreGarminGhostsSummary,
  ArcadeRestoreNewSave,
  ArcadeRestorePreview,
  ArcadeRestoreProfileSliceChange,
  ArcadeRestoreResult,
  ArcadeRestoreScoreGain,
  ArcadeRestoreTrophyGain,
  ArcadeSaveConflict,
  ExportArcadeBackupOptions,
  ParseArcadeBackupResult,
  ProtocolDriftBackupAdapter,
  ResetArcadeGameOptions,
  SaveConflictResolution,
} from "./progress/backup";
