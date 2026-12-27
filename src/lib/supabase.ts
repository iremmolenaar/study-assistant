import { createClient } from "@supabase/supabase-js";
import "server-only";

/** Supabase secret key yalnızca sunucu tarafındaki işlemlerde kullanılır. */
export function createSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!url || !secretKey) {
    throw new Error("Supabase ortam değişkenleri ayarlanmamış.");
  }

  return createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
