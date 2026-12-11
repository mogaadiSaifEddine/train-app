// Tunis calendar helpers. Africa/Tunis is UTC+1 with no DST, but the zone is still
// read through Intl so the "now" value is right whatever the device clock zone is.

export const TUNIS_TZ = 'Africa/Tunis';

const TUNIS_PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: TUNIS_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Local Tunis date ("YYYY-MM-DD") and time ("HH:MM") for an instant. */
export function tunisDateTime(now: Date): { date: string; time: string } {
  const parts: Record<string, string> = {};
  for (const p of TUNIS_PARTS.formatToParts(now)) parts[p.type] = p.value;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Parses a chosen date and time. Returns the weekday (0 = Sunday) and minutes since midnight. */
export function parseSelection(date: string, time: string): { weekday: number; minuteOfDay: number } | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const y = Number(d[1]);
  const m = Number(d[2]);
  const day = Number(d[3]);
  const hh = Number(t[1]);
  const mm = Number(t[2]);
  if (m < 1 || m > 12 || day < 1 || day > 31 || hh > 23 || mm > 59) return null;
  return {
    weekday: new Date(Date.UTC(y, m - 1, day)).getUTCDay(),
    minuteOfDay: hh * 60 + mm,
  };
}

/** "HH:MM" for an absolute minute count, wrapped to one day. */
export function formatClock(absMinutes: number): string {
  const wrapped = ((absMinutes % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Splits a duration into whole hours and minutes. */
export function splitDuration(minutes: number): { h: number; m: number } {
  return { h: Math.floor(minutes / 60), m: minutes % 60 };
}
