/**
 * Public root entry point for arcade device settings (`@/lib/arcade/device-settings`).
 *
 * Kept separate from `@/lib/arcade` so `@/lib/audio` can subscribe to device
 * volume buses without forming a circular dependency when `@/lib/arcade`
 * exports procedural audio helpers (`foley.ts`) that call `@/lib/audio`.
 */
export {
  arcadeDeviceSettingsSlice,
  getDeviceSettings,
  subscribe,
} from "./progress";
