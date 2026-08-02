import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase 클라이언트 (M5).
 * .env에 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY가 없으면 null을 반환하고,
 * 앱은 지금까지와 완전히 동일한 로컬 전용 모드로 동작한다.
 * anon key는 비밀이 아니라 "프로젝트 주소"이며, 실제 보안은 RLS(migration.sql)가 담당한다.
 */

let cached: SupabaseClient | null | undefined;

export function getSupabase(): SupabaseClient | null {
  if (cached !== undefined) return cached;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  cached = url && key ? createClient(url, key) : null;
  return cached;
}
