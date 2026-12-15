import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { syncBookingsToSheet } from "./bookings-sync.server";
import { reservationCutoff } from "./booking-dates";

export type ReservedRange = { check_in: string; check_out: string };

// Public availability for the booking calendar. Runs server-side and returns
// ONLY the booked date ranges — never guest names, phones, notes or costs.
export const listReservedRanges = createServerFn({ method: "GET" }).handler(async (): Promise<ReservedRange[]> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("bookings")
      .select("check_in,check_out")
      .in("status", ["new", "contacted", "confirmed"])
      .gte("check_out", reservationCutoff());
    if (error) {
      console.error("[listReservedRanges] query failed:", error.message);
      return [];
    }
    return (data ?? []).map((r) => ({ check_in: r.check_in, check_out: r.check_out }));
  } catch (e) {
    console.error("[listReservedRanges] unexpected failure:", e);
    return [];
  }
});


export type BookingStatus = "new" | "contacted" | "confirmed" | "declined" | "cancelled";

export type Booking = {
  id: string;
  guest_name: string;
  total_guests: number;
  check_in: string;
  check_out: string;
  phone: string | null;
  notes: string | null;
  cost: number | null;
  status: BookingStatus;
  created_at: string;
  updated_at: string;
};

export const listBookings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Booking[]> => {
    const { supabase } = context;
    const { data, error } = await supabase
      .from("bookings")
      .select("*")
      .order("check_in", { ascending: true });
    if (error) throw error;
    return (data ?? []) as Booking[];
  });

export const upsertBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: {
    id?: string;
    guest_name: string;
    total_guests: number;
    check_in: string;
    check_out: string;
    phone?: string;
    notes?: string;
    cost?: number | null;
    status?: BookingStatus;
  }) => {
    if (!input.guest_name?.trim()) throw new Error("Guest name required");
    if (input.guest_name.length > 200) throw new Error("Guest name too long");
    if (!input.check_in || !input.check_out) throw new Error("Dates required");
    if (new Date(input.check_out) < new Date(input.check_in)) throw new Error("Check-out cannot be before check-in");
    if (!Number.isFinite(input.total_guests) || input.total_guests < 1) throw new Error("Guests must be at least 1");
    if (input.cost != null && (!Number.isFinite(input.cost) || input.cost < 0)) throw new Error("Cost must be a positive number");
    return input;
  })
  .handler(async ({ data, context }): Promise<Booking> => {
    const { supabase, userId } = context;
    const payload = {
      guest_name: data.guest_name.trim(),
      total_guests: data.total_guests,
      check_in: data.check_in,
      check_out: data.check_out,
      phone: data.phone?.trim() || null,
      notes: data.notes?.trim() || null,
      cost: data.cost ?? null,
      status: data.status ?? "confirmed",
      created_by: userId,
    };

    const result = data.id
      ? await supabase.from("bookings").update(payload).eq("id", data.id).select().single()
      : await supabase.from("bookings").insert(payload).select().single();
    if (result.error) throw result.error;
    await syncBookingsToSheet(supabase).catch((e) => console.error("[sheets sync]", e));
    return result.data as Booking;
  });

export const deleteBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => {
    if (!input.id) throw new Error("Missing id");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await supabase.from("bookings").delete().eq("id", data.id);
    if (error) throw error;
    await syncBookingsToSheet(supabase).catch((e) => console.error("[sheets sync]", e));
    return { ok: true };
  });


