// Shown at the bottom of /more. Keep in step with package.json "version".
export const APP_VERSION = '0.1.0';

export const SECRET_TAP_COUNT = 5;
export const SECRET_TAP_WINDOW_MS = 3000;

/**
 * Records a tap on the version label and reports whether the debug menu should open.
 * Opens when the last five taps (this one included) all fall within 3 seconds.
 */
export function registerSecretTap(taps: number[], at: number): { taps: number[]; open: boolean } {
  const recent = [...taps.filter((t) => t <= at && at - t <= SECRET_TAP_WINDOW_MS), at];
  if (recent.length >= SECRET_TAP_COUNT) return { taps: [], open: true };
  return { taps: recent, open: false };
}
