const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

// Offset-free form values are Asia/Dhaka wall times, never browser-local times.
function instant(value: string): Date {
  if (!value) return new Date(NaN);
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  return new Date(zoned ? value : `${value.length === 10 ? value + "T00:00:00" : value}+06:00`);
}

export function toDhakaInput(value: string): string {
  const date = new Date(instant(value).getTime() + DHAKA_OFFSET_MS);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

export function fromDhakaInput(value: string): string {
  return value ? instant(value).toISOString() : value;
}

export function formatDhakaDate(value: string): string {
  const key = toDhakaInput(value).slice(0, 10);
  return key ? `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}` : "";
}

export function formatDhakaStay(value: string): string {
  const input = toDhakaInput(value);
  if (!input) return "";
  const hour = Number(input.slice(11, 13));
  return `${formatDhakaDate(value)} ${pad(hour % 12 || 12)}:${input.slice(14, 16)} ${hour < 12 ? "AM" : "PM"}`;
}

// A calendar Date is a UI day label, not an instant in the browser's timezone.
export function calendarDate(value: string): Date {
  const input = toDhakaInput(value);
  return input ? new Date(Number(input.slice(0, 4)), Number(input.slice(5, 7)) - 1, Number(input.slice(8, 10))) : new Date(NaN);
}

export function stayDayCount(checkIn: string, checkOut: string): number {
  const start = instant(checkIn);
  const end = instant(checkOut);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) return 0;
  const noon = instant(`${toDhakaInput(checkIn).slice(0, 10)}T12:00:00`);
  return Math.max(1, Math.ceil((end.getTime() - noon.getTime()) / DAY_MS));
}

export function bookedDays(checkIn: string, checkOut: string): Date[] {
  const dayCount = stayDayCount(checkIn, checkOut);
  const start = calendarDate(checkIn);
  return Array.from({ length: dayCount }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
}

export function checkoutForCheckIn(checkIn: string, checkOut: string): string {
  return checkIn > checkOut ? checkIn : checkOut;
}

export function reservationCutoff(now = new Date()): string {
  return fromDhakaInput(`${toDhakaInput(now.toISOString()).slice(0, 10)}T00:00:00`);
}