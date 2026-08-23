import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmin } from "./admin-auth.server";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon"];
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

export type UploadMediaInput = {
  prefix: string;
  contentType: string;
  /** base64-encoded file bytes (no data: prefix) */
  base64: string;
};

/**
 * Uploads an image to the private "site-media" bucket using privileged
 * credentials, after verifying the caller is an authenticated admin.
 * Returns the app-relative URL served by /api/public/media/*.
 */
export const uploadMediaFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: UploadMediaInput) => {
    if (!input?.base64) throw new Error("No file data received");
    if (!ALLOWED_TYPES.includes(input.contentType)) {
      throw new Error("Unsupported file type. Use JPG, PNG, WEBP, GIF, AVIF or SVG.");
    }
    const approxBytes = Math.floor((input.base64.length * 3) / 4);
    if (approxBytes > MAX_BYTES) throw new Error("File is too large (max 10 MB).");
    const prefix = String(input.prefix || "misc").replace(/[^a-z0-9_-]/gi, "").slice(0, 40) || "misc";
    return { ...input, prefix };
  })
  .handler(async ({ data, context }): Promise<{ url: string }> => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const binary = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    const ext = EXT_BY_TYPE[data.contentType] ?? "jpg";
    const path = `${data.prefix}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const { error } = await supabaseAdmin.storage.from("site-media").upload(path, binary, {
      contentType: data.contentType,
      cacheControl: "3600",
      upsert: false,
    });
    if (error) throw new Error(`Upload failed: ${error.message}`);

    return { url: `/api/public/media/${path}` };
  });
