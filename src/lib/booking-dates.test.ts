import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bookedDays, checkoutForCheckIn, reservationCutoff } from "./booking-dates";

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

test("overnight bookings leave checkout day free even with a later checkout time", () => {
  assert.deepEqual(dayKeys("2026-10-14T09:00:00", "2026-10-16T21:00:00"), ["2026-10-14", "2026-10-15"]);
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
  const cutoff = new Date(reservationCutoff(new Date("2026-10-14T23:00:00")));
  assert.equal(cutoff.getHours(), 0);
  assert.equal(cutoff.getDate(), 14);
  assert.ok(new Date("2026-10-14T09:00:00") >= cutoff);
  assert.ok(new Date("2026-10-13T23:59:00") < cutoff);
});