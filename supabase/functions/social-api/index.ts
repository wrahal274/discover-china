import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const sha256 = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

const validToken = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

const validHandle = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_]{3,20}$/.test(value);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server is not configured." }, 500);

  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await req.json();
    const action = body?.action;
    const token = body?.ownerToken;
    if (!validToken(token)) return json({ error: "Invalid browser profile token." }, 400);
    const ownerHash = await sha256(token);

    const { data: owner, error: ownerError } = await db
      .from("creator_profiles")
      .select("id,handle,bio,avatar_url,created_at")
      .eq("owner_token_hash", ownerHash)
      .maybeSingle();
    if (ownerError) throw ownerError;

    if (action === "create-profile") {
      if (owner) return json({ profile: owner });
      if (!validHandle(body.handle)) return json({ error: "Handle must be 3–20 letters, numbers, or underscores." }, 400);
      const { data, error } = await db.from("creator_profiles")
        .insert({ owner_token_hash: ownerHash, handle: body.handle, bio: String(body.bio ?? "").slice(0, 160), avatar_url: typeof body.avatarUrl === "string" ? body.avatarUrl.slice(0, 1000) : null })
        .select("id,handle,bio,avatar_url,created_at").single();
      if (error) return json({ error: error.code === "23505" ? "That handle is already taken." : error.message }, 400);
      return json({ profile: data });
    }

    if (action === "get-my-profile") {
      if (!owner) return json({ profile: null });
      const [{ count: followers }, { count: following }] = await Promise.all([
        db.from("creator_follows").select("*", { count: "exact", head: true }).eq("followed_id", owner.id),
        db.from("creator_follows").select("*", { count: "exact", head: true }).eq("follower_id", owner.id),
      ]);
      return json({ profile: owner, followers: followers ?? 0, following: following ?? 0, isOwner: true });
    }

    if (action === "get-profile") {
      if (!validHandle(body.handle)) return json({ error: "Enter a valid handle." }, 400);
      const { data, error } = await db.from("creator_profiles")
        .select("id,handle,bio,avatar_url,created_at")
        .ilike("handle", body.handle).maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Profile not found." }, 404);
      const [{ count: followers }, { count: following }] = await Promise.all([
        db.from("creator_follows").select("*", { count: "exact", head: true }).eq("followed_id", data.id),
        db.from("creator_follows").select("*", { count: "exact", head: true }).eq("follower_id", data.id),
      ]);
      return json({ profile: data, followers: followers ?? 0, following: following ?? 0, isOwner: owner?.id === data.id });
    }

    if (!owner) return json({ error: "Create your profile first on this device." }, 404);

    if (action === "update-profile") {
      const updates: Record<string, string> = {};
      if (body.bio !== undefined) updates.bio = String(body.bio).slice(0, 160);
      if (body.avatarUrl !== undefined) updates.avatar_url = typeof body.avatarUrl === "string" ? body.avatarUrl.slice(0, 1000) : null;
      if (body.handle !== undefined) {
        if (!validHandle(body.handle)) return json({ error: "Handle must be 3–20 letters, numbers, or underscores." }, 400);
        updates.handle = body.handle;
      }
      const { data, error } = await db.from("creator_profiles").update(updates).eq("id", owner.id)
        .select("id,handle,bio,avatar_url,created_at").single();
      if (error) return json({ error: error.code === "23505" ? "That handle is already taken." : error.message }, 400);
      return json({ profile: data });
    }

    if (action === "follow" || action === "unfollow") {
      if (!validHandle(body.handle)) return json({ error: "Enter a valid handle." }, 400);
      const { data: target, error: targetError } = await db.from("creator_profiles").select("id")
        .ilike("handle", body.handle).maybeSingle();
      if (targetError) throw targetError;
      if (!target) return json({ error: "Profile not found." }, 404);
      if (target.id === owner.id) return json({ error: "You cannot follow your own profile." }, 400);
      const query = db.from("creator_follows");
      const result = action === "follow"
        ? await query.upsert({ follower_id: owner.id, followed_id: target.id }, { onConflict: "follower_id,followed_id" })
        : await query.delete().eq("follower_id", owner.id).eq("followed_id", target.id);
      if (result.error) throw result.error;
      return json({ success: true, following: action === "follow" });
    }

    if (action === "create-post") {
      const post = typeof body.text === "string" ? body.text.trim() : "";
      if (!post || post.length > 500) return json({ error: "Post must be 1–500 characters." }, 400);
      const { data, error } = await db.from("creator_posts")
        .insert({ creator_id: owner.id, body: post }).select("id,creator_id,body,created_at").single();
      if (error) throw error;
      return json({ post: data });
    }

    if (action === "feed") {
      const { data, error } = await db.from("creator_posts")
        .select("id,creator_id,body,created_at,creator_profiles(handle)")
        .order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return json({ posts: data ?? [] });
    }

    if (action === "following-feed") {
      const { data: follows, error: followError } = await db.from("creator_follows")
        .select("followed_id").eq("follower_id", owner.id);
      if (followError) throw followError;
      const ids = (follows ?? []).map((x) => x.followed_id);
      if (!ids.length) return json({ posts: [] });
      const { data, error } = await db.from("creator_posts")
        .select("id,creator_id,body,created_at,creator_profiles(handle)")
        .in("creator_id", ids).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return json({ posts: data ?? [] });
    }

    if (action === "video-upload-url") {
      const mime = body.mimeType;
      const size = Number(body.size);
      const duration = Number(body.durationSeconds);
      if (!["video/mp4", "video/webm", "video/quicktime"].includes(mime)) return json({ error: "Use MP4, WebM, or MOV video." }, 400);
      if (!Number.isFinite(size) || size < 1 || size > 50 * 1024 * 1024) return json({ error: "Video must be smaller than 50 MB." }, 400);
      if (!Number.isFinite(duration) || duration < 1 || duration > 180) return json({ error: "Videos must be 3 minutes or shorter." }, 400);
      const videoId = crypto.randomUUID();
      const path = `${owner.id}/${videoId}`;
      const { data, error } = await db.storage.from("creator-videos").createSignedUploadUrl(path);
      if (error) throw error;
      return json({ videoId, path, signedUrl: data.signedUrl, token: data.token, durationSeconds: Math.ceil(duration), mimeType: mime });
    }

    if (action === "finish-video-upload") {
      const path = body.path;
      const duration = Number(body.durationSeconds);
      const caption = typeof body.caption === "string" ? body.caption.slice(0, 180) : "";
      if (typeof path !== "string" || !path.startsWith(owner.id + "/") || path.includes("..")) return json({ error: "Invalid upload path." }, 400);
      if (!Number.isFinite(duration) || duration < 1 || duration > 180) return json({ error: "Videos must be 3 minutes or shorter." }, 400);
      const fileName = path.split("/").pop()!;
      const { data: files, error: listError } = await db.storage.from("creator-videos").list(owner.id, { search: fileName, limit: 10 });
      if (listError) throw listError;
      if (!(files ?? []).some((f) => f.name === fileName)) return json({ error: "Uploaded video was not found." }, 404);
      const mime = body.mimeType;
      if (!["video/mp4", "video/webm", "video/quicktime"].includes(mime)) return json({ error: "Unsupported video type." }, 400);
      const { data, error } = await db.from("creator_videos").insert({
        creator_id: owner.id, storage_path: path, caption, duration_seconds: Math.ceil(duration), mime_type: mime,
      }).select("id,creator_id,storage_path,caption,duration_seconds,mime_type,created_at").single();
      if (error) throw error;
      return json({ video: data });
    }

    if (action === "video-feed") {
      const { data, error } = await db.from("creator_videos")
        .select("id,creator_id,storage_path,caption,duration_seconds,mime_type,created_at,creator_profiles(handle)")
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      const videos = await Promise.all((data ?? []).map(async (v) => {
        const { data: signed } = await db.storage.from("creator-videos").createSignedUrl(v.storage_path, 60 * 60);
        return { ...v, playbackUrl: signed?.signedUrl ?? null };
      }));
      return json({ videos });
    }

    if (action === "report") {
      const type = body.targetType;
      const reason = body.reason;
      if (!["profile", "post", "video"].includes(type) || !["spam", "bullying", "privacy", "unsafe", "other"].includes(reason)) {
        return json({ error: "Choose a valid report type and reason." }, 400);
      }
      const { error } = await db.from("community_reports").insert({
        reporter_token_hash: ownerHash, target_type: type, target_id: body.targetId, reason,
        details: typeof body.details === "string" ? body.details.slice(0, 300) : "",
      });
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "delete-video") {
      const videoId = body.videoId;
      const { data: video, error: readError } = await db.from("creator_videos")
        .select("id,storage_path").eq("id", videoId).eq("creator_id", owner.id).maybeSingle();
      if (readError) throw readError;
      if (!video) return json({ error: "Video not found." }, 404);
      const { error: storageError } = await db.storage.from("creator-videos").remove([video.storage_path]);
      if (storageError) throw storageError;
      const { error } = await db.from("creator_videos").delete().eq("id", video.id).eq("creator_id", owner.id);
      if (error) throw error;
      return json({ success: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("social-api error:", error);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
