import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bookedDays, checkoutForCheckIn, reservationCutoff, stayDayCount, formatDhakaDate, formatDhakaStay, toDhakaInput, fromDhakaInput } from "./booking-dates";
import { syncBookingsToSheet } from "./bookings-sync.server";

const dayKeys = (start: string, end: string) => bookedDays(start, end).map((day) =>
  `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`);

// Exercise the actual server validator without starting its auth/database handler.
const source = readFileSync(new URL("./bookings.functions.ts", import.meta.url), "utf8");
const body = source.match(/status\?: BookingStatus;\s*\}\) => \{([\s\S]*?)\n  \}\)\n  \.handler/)?.[1];
if (!body) throw new Error("Booking validator not found");
const validate = new Function("input", body);
const booking = { guest_name: "Day-use guest", total_guests: 2, check_in: "2026-10-14T09:00:00", check_out: "2026-10-14T21:00:00" };

test("server accepts morning arrival and evening departure on the same date", () => {
  assert.deepEqual(validate(booking), booking);
});

test("server accepts identical check-in and check-out times", () => {
  const sameTime = { ...booking, check_out: booking.check_in };
  assert.deepEqual(validate(sameTime), sameTime);
});

test("server rejects checkout before check-in", () => {
  assert.throws(() => validate({ ...booking, check_out: "2026-10-14T08:59:00" }), { message: "Check-out cannot be before check-in" });
});

test("identical timestamps reserve the check-in date", () => {
  assert.deepEqual(dayKeys("2026-10-14T09:00:00", "2026-10-14T09:00:00"), ["2026-10-14"]);
});

test("morning-to-evening day-use reserves one date", () => {
  assert.deepEqual(dayKeys(booking.check_in, booking.check_out), ["2026-10-14"]);
});

test("overnight checkout after noon blocks an additional date", () => {
  assert.deepEqual(dayKeys("2026-10-14T09:00:00", "2026-10-16T21:00:00"), ["2026-10-14", "2026-10-15", "2026-10-16"]);
});

test("month-boundary overnight bookings leave the next month checkout free", () => {
  assert.deepEqual(dayKeys("2026-10-31T15:00:00", "2026-11-01T11:00:00"), ["2026-10-31"]);
});

test("day-use at midnight on the first of a month is reserved", () => {
  assert.deepEqual(dayKeys("2026-11-01T00:00:00", "2026-11-01T00:00:00"), ["2026-11-01"]);
});

test("moving check-in past checkout sets checkout to check-in", () => {
  assert.equal(checkoutForCheckIn("2026-10-15T09:00", "2026-10-14T21:00"), "2026-10-15T09:00");
});

test("same-day later checkout is preserved when changing check-in", () => {
  assert.equal(checkoutForCheckIn("2026-10-14T09:00", "2026-10-14T21:00"), "2026-10-14T21:00");
});

test("availability cutoff retains today's day-use booking after checkout", () => {
  const cutoff = new Date(reservationCutoff(new Date("2026-10-14T23:00:00+06:00")));
  assert.equal(cutoff.toISOString(), "2026-10-13T18:00:00.000Z");
  assert.ok(new Date("2026-10-14T09:00:00+06:00") >= cutoff);
  assert.ok(new Date("2026-10-13T23:59:00+06:00") < cutoff);
});

const examples: [string, string, number, string[]][] = [
  ["2026-12-21T10:00", "2026-12-21T21:00", 1, ["2026-12-21"]],
  ["2026-12-21T10:00", "2026-12-22T11:00", 1, ["2026-12-21"]],
  ["2026-12-21T10:00", "2026-12-22T14:00", 2, ["2026-12-21", "2026-12-22"]],
  ["2026-12-21T15:00", "2026-12-22T11:00", 1, ["2026-12-21"]],
  ["2026-12-21T15:00", "2026-12-23T11:00", 2, ["2026-12-21", "2026-12-22"]],
  ["2026-12-21T15:00", "2026-12-23T13:00", 3, ["2026-12-21", "2026-12-22", "2026-12-23"]],
];
for (const [checkIn, checkOut, expected, dates] of examples) {
  test(`Dhaka noon-to-noon: ${checkIn} to ${checkOut} = ${expected} day(s)`, () => {
    assert.equal(stayDayCount(checkIn, checkOut), expected);
    assert.deepEqual(dayKeys(checkIn, checkOut), dates);
    assert.equal(stayDayCount(fromDhakaInput(checkIn), fromDhakaInput(checkOut)), expected);
    assert.deepEqual(dayKeys(fromDhakaInput(checkIn), fromDhakaInput(checkOut)), dates);
  });
}

test("checkout exactly at noon does not add a day", () => {
  assert.equal(stayDayCount("2026-12-21T10:00", "2026-12-22T12:00"), 1);
  assert.equal(stayDayCount("2026-12-21T15:00", "2026-12-23T12:00"), 2);
  assert.equal(stayDayCount("2026-12-21T10:00", "2026-12-22T12:00:01"), 2);
});

test("same-day before noon and equal times have a one-day minimum", () => {
  assert.equal(stayDayCount("2026-12-21T09:00", "2026-12-21T10:00"), 1);
  assert.equal(stayDayCount("2026-12-21T10:00", "2026-12-21T10:00"), 1);
});

test("invalid or reversed dates do not produce calendar days", () => {
  assert.equal(stayDayCount("", ""), 0);
  assert.deepEqual(bookedDays("2026-12-22T10:00", "2026-12-21T10:00"), []);
});

test("Dhaka date and time formats are independent of browser timezone", () => {
  assert.equal(formatDhakaStay("2026-12-21T04:00:00Z"), "21/12/2026 10:00 AM");
  assert.equal(formatDhakaStay("2026-12-21T15:00:00Z"), "21/12/2026 09:00 PM");
  assert.equal(formatDhakaStay("2026-12-21T18:00:00Z"), "22/12/2026 12:00 AM");
  assert.equal(formatDhakaStay("2026-12-21T06:00:00Z"), "21/12/2026 12:00 PM");
  assert.equal(formatDhakaDate("2026-12-21T18:00:00Z"), "22/12/2026");
  assert.equal(toDhakaInput("2026-12-21T18:00:00Z"), "2026-12-22T00:00");
  assert.equal(fromDhakaInput("2026-12-21T10:00"), "2026-12-21T04:00:00.000Z");
});

test("Sheets writes Dhaka dates and inserts Days immediately after Check-out", async (context) => {
  const names = ["GOOGLE_SHEETS_SPREADSHEET_ID", "GOOGLE_SHEETS_API_KEY", "LOVABLE_API_KEY"];
  const previous = names.map((name) => process.env[name]);
  names.forEach((name) => { process.env[name] = "test-only"; });
  let sent: { values: string[][] } | undefined;
  context.mock.method(globalThis, "fetch", async (_url: unknown, options?: RequestInit) => {
    if (options?.method === "PUT") sent = JSON.parse(String(options.body));
    return new Response("{}", { status: 200 });
  });
  try {
    const row = { id: "test", guest_name: "Day-use guest", total_guests: 2, check_in: "2026-12-21T04:00:00Z", check_out: "2026-12-22T08:00:00Z", status: "confirmed", created_at: "2026-12-20T18:00:00Z", updated_at: "2026-12-21T15:00:00Z" };
    const sb = { from: () => ({ select: () => ({ order: async () => ({ data: [row], error: null }) }) }) };
    await syncBookingsToSheet(sb);
    assert.ok(sent);
    assert.deepEqual(sent.values[0], ["ID", "Guest", "Guests", "Check-in", "Check-out", "Days", "Phone", "Notes", "Cost", "Status", "Created", "Updated"]);
    assert.deepEqual(sent.values[1], ["test", "Day-use guest", "2", "21/12/2026 10:00 AM", "22/12/2026 02:00 PM", "2", "", "", "", "confirmed", "21/12/2026 12:00 AM", "21/12/2026 09:00 PM"]);
  } finally {
    names.forEach((name, index) => { const value = previous[index]; if (value === undefined) delete process.env[name]; else process.env[name] = value; });
    context.mock.restoreAll();
  }
});