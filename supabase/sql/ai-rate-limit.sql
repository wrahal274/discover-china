-- Discover AI: database-backed rate limiting
-- Run this in the Supabase SQL Editor before deploying the ai-assistant function.

create table if not exists public.ai_rate_limits (
  ip_hash text primary key,
  window_start timestamptz not null,
  request_count integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.ai_rate_limits enable row level security;

revoke all on table public.ai_rate_limits from anon, authenticated, public;
grant all on table public.ai_rate_limits to service_role;

create or replace function public.consume_ai_rate_limit(
  p_ip_hash text,
  p_limit integer default 10,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  allowed boolean;
begin
  insert into public.ai_rate_limits as limits
    (ip_hash, window_start, request_count, updated_at)
  values
    (p_ip_hash, now(), 1, now())
  on conflict (ip_hash) do update
    set request_count = case
          when limits.window_start <= now() - make_interval(secs => p_window_seconds) then 1
          else limits.request_count + 1
        end,
        window_start = case
          when limits.window_start <= now() - make_interval(secs => p_window_seconds) then now()
          else limits.window_start
        end,
        updated_at = now()
  returning request_count <= p_limit into allowed;

  return allowed;
end;
$$;

revoke all on function public.consume_ai_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_rate_limit(text, integer, integer) to service_role;

-- Optional housekeeping: remove old hashed rate-limit rows occasionally.
delete from public.ai_rate_limits
where updated_at < now() - interval '2 days';
