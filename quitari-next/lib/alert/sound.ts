// Timing constants for the crossing tone. The tone is started only from a user tap.

/** Tone frequency in Hz. */
export const TONE_HZ = 880;
/** Length of one beep and the silent gap after it, in seconds. */
export const BEEP_ON_S = 0.35;
export const BEEP_GAP_S = 0.25;
/** Number of beeps per alert. */
export const BEEP_COUNT = 3;
/** The tone stops by itself after this many milliseconds, even if the user does nothing. */
export const TONE_MAX_MS = 10_000;
/** Vibration pattern in ms, used only when navigator.vibrate exists. */
export const VIBRATE_PATTERN = [300, 150, 300, 150, 300];
