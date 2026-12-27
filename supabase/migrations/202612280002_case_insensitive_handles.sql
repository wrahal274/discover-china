-- Preserve the creator's chosen capitalization while keeping handles unique regardless of case.
-- Existing handles are already lowercase, so this index should be safe to add.
create unique index if not exists creator_profiles_handle_ci_unique
  on public.creator_profiles (lower(handle));
