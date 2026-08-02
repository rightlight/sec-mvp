-- SEC MVP · M7 푸시 구독 테이블 (Supabase SQL Editor에서 1회 실행)
-- 저장 값: 구독 엔드포인트·암호키, 가명 ID, 발송 시각 설정, 시간대.
-- 자유서술·씨앗은 어떤 형태로도 이 테이블·푸시 payload에 들어오지 않는다.

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  auth_uid uuid not null default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  pseudo_id text not null,
  morning_time text not null default '07:30'
    check (morning_time in ('07:00','07:30','08:00')),
  evening_time text not null default '20:00'
    check (evening_time in ('19:00','20:00','21:00')),
  timezone text not null default 'Asia/Seoul',
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

-- 참여자는 자기 구독 행만 만들고/고치고/지울 수 있다. 발송은 service role이 조회.
create policy "sub_insert_own" on public.push_subscriptions
  for insert to authenticated with check (auth.uid() = auth_uid);
create policy "sub_update_own" on public.push_subscriptions
  for update to authenticated using (auth.uid() = auth_uid);
create policy "sub_delete_own" on public.push_subscriptions
  for delete to authenticated using (auth.uid() = auth_uid);
create policy "sub_select_own" on public.push_subscriptions
  for select to authenticated using (auth.uid() = auth_uid);

create index if not exists idx_push_sub_uid on public.push_subscriptions (auth_uid);
