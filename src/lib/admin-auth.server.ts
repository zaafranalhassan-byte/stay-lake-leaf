export async function requireAdmin(context: { supabase: any; userId: string }) {
  // Reads the caller's own role row (allowed by the self-read policy) instead of
  // calling a SECURITY DEFINER helper, which is no longer executable by users.
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) throw new Error("Forbidden");
}
