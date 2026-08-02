-- SEC MVP · M5 지표 테이블 (Supabase SQL Editor에 붙여넣어 1회 실행)
-- 자유서술 원문은 이 테이블에 절대 들어오지 않는다 (앱이 구조화 지표만 전송).

create table if not exists public.session_metrics (
  id bigint generated always as identity primary key,
  client_request_id uuid not null unique,          -- 재전송 중복 방지 (멱등)
  auth_uid uuid not null default auth.uid(),       -- 익명 인증 계정
  pseudo_id text not null,                         -- 앱이 동의 시 생성한 가명 ID
  event_type text not null,
  payload jsonb not null,                          -- 구조화 지표 (ResearchSessionMetric)
  created_at timestamptz not null default now()
);

alter table public.session_metrics enable row level security;

-- 참여자(익명 인증)는 자기 행만 넣고/지울 수 있다. 조회는 연구자 대시보드에서.
create policy "insert_own" on public.session_metrics
  for insert to authenticated
  with check (auth.uid() = auth_uid);

create policy "delete_own" on public.session_metrics
  for delete to authenticated
  using (auth.uid() = auth_uid);

create policy "select_own" on public.session_metrics
  for select to authenticated
  using (auth.uid() = auth_uid);

create index if not exists idx_metrics_pseudo on public.session_metrics (pseudo_id);
create index if not exists idx_metrics_created on public.session_metrics (created_at);
