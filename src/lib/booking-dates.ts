// Calendar dates use local days; checkout is exclusive except for day-use stays.
export function bookedDays(checkIn: string, checkOut: string): Date[] {
  const start = new Date(checkIn);
  const end = new Date(checkOut);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) return [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const checkoutDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  if (cursor.getTime() === checkoutDay.getTime()) return [cursor];
  const days: Date[] = [];
  for (; cursor < checkoutDay; cursor.setDate(cursor.getDate() + 1)) days.push(new Date(cursor));
  return days;
}

export function checkoutForCheckIn(checkIn: string, checkOut: string): string {
  return checkIn > checkOut ? checkIn : checkOut;
}

export function reservationCutoff(now = new Date()): string {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return today.toISOString();
}