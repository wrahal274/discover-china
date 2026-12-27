# Deploy the Discover China social API

The SQL migration and private `creator-videos` bucket must exist before deploying this function.

## Deploy

From the repository root, with the Supabase CLI linked to project `chtouabaohaubuazvzed`, run:

```sh
supabase functions deploy social-api --no-verify-jwt
```

Supabase Edge Functions provide `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as server-side environment variables. Do not put the service-role key in `index.html`, GitHub Pages, or any browser code.

The function intentionally disables platform JWT verification because the current no-sign-in design uses a random browser token instead. The function hashes that token before storing or looking up profile ownership. This is pseudonymous, not account authentication: clearing browser storage can permanently lose access to that profile.

## Supported actions

Send JSON POST requests to `https://chtouabaohaubuazvzed.supabase.co/functions/v1/social-api` with the public Supabase publishable key in the `apikey` header and an `ownerToken` field in the JSON body.

Actions: `create-profile`, `get-profile`, `update-profile`, `follow`, `unfollow`, `create-post`, `feed`, `following-feed`, `video-upload-url`, `finish-video-upload`, `video-feed`, `delete-video`, and `report`.

Video constraints: MP4, WebM, or MOV; maximum 50 MB; requested duration must be 1–180 seconds. The browser must inspect the selected media's duration before upload. **Important:** the current Edge Function checks the duration value supplied by the browser; it does not independently decode the video to prove its duration. Do not describe this as tamper-proof enforcement. A production launch should add server-side media inspection and rate limiting.

## Before making the social features public

- Keep the `creator-videos` bucket private.
- Never expose the service-role key.
- Test profile creation, follow/unfollow, posts, upload, playback, delete, and reporting with a separate test profile.
- Add human moderation and rate limits before promoting the public feed.
- Ask users to use handles, not real names, and not to post faces, school names, addresses, phone numbers, live locations, or other identifying details.
