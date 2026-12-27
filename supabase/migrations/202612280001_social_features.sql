-- Discover China community social features
-- Run in Supabase SQL Editor. This creates tables only; writes are handled by Edge Functions.
create extension if not exists pgcrypto;

create table if not exists public.creator_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_token_hash text not null unique,
  handle text not null unique check (char_length(handle) between 3 and 20),
  bio text not null default '' check (char_length(bio) <= 160),
  avatar_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.creator_follows (
  follower_id uuid not null references public.creator_profiles(id) on delete cascade,
  followed_id uuid not null references public.creator_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);

create table if not exists public.creator_posts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creator_profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create table if not exists public.creator_videos (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creator_profiles(id) on delete cascade,
  storage_path text not null unique,
  caption text not null default '' check (char_length(caption) <= 180),
  duration_seconds integer not null check (duration_seconds between 1 and 180),
  mime_type text not null check (mime_type in ('video/mp4','video/webm','video/quicktime')),
  created_at timestamptz not null default now()
);

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_token_hash text,
  target_type text not null check (target_type in ('profile','post','video')),
  target_id uuid not null,
  reason text not null check (reason in ('spam','bullying','privacy','unsafe','other')),
  details text not null default '' check (char_length(details) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists creator_posts_creator_created_idx on public.creator_posts (creator_id, created_at desc);
create index if not exists creator_videos_creator_created_idx on public.creator_videos (creator_id, created_at desc);
create index if not exists creator_follows_followed_idx on public.creator_follows (followed_id);
create index if not exists community_reports_created_idx on public.community_reports (created_at desc);

alter table public.creator_profiles enable row level security;
alter table public.creator_follows enable row level security;
alter table public.creator_posts enable row level security;
alter table public.creator_videos enable row level security;
alter table public.community_reports enable row level security;

-- Public read access; no direct anonymous writes. Edge Functions validate owner tokens.
drop policy if exists "Public can read creator profiles" on public.creator_profiles;
create policy "Public can read creator profiles" on public.creator_profiles for select to anon, authenticated using (true);

drop policy if exists "Public can read creator follows" on public.creator_follows;
create policy "Public can read creator follows" on public.creator_follows for select to anon, authenticated using (true);

drop policy if exists "Public can read creator posts" on public.creator_posts;
create policy "Public can read creator posts" on public.creator_posts for select to anon, authenticated using (true);

drop policy if exists "Public can read creator videos" on public.creator_videos;
create policy "Public can read creator videos" on public.creator_videos for select to anon, authenticated using (true);

revoke insert, update, delete on public.creator_profiles from anon, authenticated;
revoke insert, update, delete on public.creator_follows from anon, authenticated;
revoke insert, update, delete on public.creator_posts from anon, authenticated;
revoke insert, update, delete on public.creator_videos from anon, authenticated;
revoke all on public.community_reports from anon, authenticated;
grant select on public.creator_profiles, public.creator_follows, public.creator_posts, public.creator_videos to anon, authenticated;

-- Create a PRIVATE Storage bucket named creator-videos in Supabase Storage.
-- Keep storage writes private and route uploads/deletes through an Edge Function.
