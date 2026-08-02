-- SEC MVP · M6b 코치 사용량 테이블 (Supabase SQL Editor에서 1회 실행)
-- 서버 측 상한 강제용. 자유서술은 이 테이블에 절대 들어오지 않는다 (숫자·날짜·종류만).
-- RLS를 켜고 정책을 만들지 않는다 → 클라이언트(anon/authenticated)는 접근 불가,
-- Edge Function의 service role만 읽고 쓴다.

create table if not exists public.coach_usage (
  id bigint generated always as identity primary key,
  auth_uid uuid not null,
  used_on date not null,
  session_kind text not null check (session_kind in ('weekday', 'sawb', 'sunday')),
  response_count integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (auth_uid, used_on, session_kind)
);

alter table public.coach_usage enable row level security;
-- 정책 없음 (의도적) — service role 전용.

create index if not exists idx_coach_usage_uid on public.coach_usage (auth_uid);

-- 철회 시 함께 삭제되도록: 앱의 철회 절차가 session_metrics와 별개로
-- 이 테이블의 내 행도 지울 수 있어야 한다. 클라이언트 직접 삭제는 막혀 있으므로
-- 철회 전용 정책 하나만 허용한다 (자기 행 삭제만).
create policy "withdraw_delete_own" on public.coach_usage
  for delete to authenticated
  using (auth.uid() = auth_uid);
