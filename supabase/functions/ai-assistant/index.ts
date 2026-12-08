// Discover AI - Supabase Edge Function
// Set GEMINI_API_KEY as a Supabase secret. Never put it in index.html.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent";
const ALLOWED_ORIGIN = "https://wrahal274.github.io";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (origin && origin !== ALLOWED_ORIGIN) {
    return jsonResponse({ error: "This website is not allowed to use Discover AI." }, 403);
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Use POST for chat messages." }, 405);
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!apiKey || !supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Discover AI is not configured yet. Please try again later." }, 503);
  }

  try {
    const body = await req.json();
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 1000) {
      return jsonResponse({ error: "Please send a message between 1 and 1000 characters." }, 400);
    }

    // Apply a database-backed per-IP limit before spending API tokens.
    const forwardedFor = req.headers.get("x-forwarded-for") || "";
    const clientIp = forwardedFor.split(",")[0].trim() || "unknown";
    const ipDigest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(clientIp + ":" + apiKey.slice(-12))
    );
    const ipHash = Array.from(new Uint8Array(ipDigest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: allowed, error: limitError } = await supabase.rpc("consume_ai_rate_limit", {
      p_ip_hash: ipHash,
      p_limit: 10,
      p_window_seconds: 60
    });
    if (limitError) {
      console.error("Discover AI rate-limit check failed:", limitError.message);
      return jsonResponse({ error: "Discover AI is temporarily unavailable. Please try again later." }, 503);
    }
    if (allowed !== true) {
      return jsonResponse({ error: "Too many messages too quickly. Please wait a minute and try again." }, 429);
    }

    const suppliedHistory = Array.isArray(body?.history) ? body.history : [];
    const history = suppliedHistory.slice(-10).flatMap((item: any) => {
      if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") return [];
      const content = item.content.trim().slice(0, 1000);
      return content ? [{ role: item.role, content }] : [];
    });

    const response = await fetch(GEMINI_API_URL, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: "You are Discover AI, a friendly, helpful general-purpose assistant on a public educational website. Answer appropriate questions clearly and accurately. Be welcoming to visitors of different ages and backgrounds. Keep answers concise but useful. If you are unsure, say so rather than inventing facts. Do not ask users to share passwords, private contact details, precise location, or other sensitive personal information. Do not claim to browse the web or perform actions you have not actually performed. Keep content age-appropriate."
          }]
        },
        contents: [
          ...history.map((item: any) => ({
            role: item.role === "assistant" ? "model" : "user",
            parts: [{ text: item.content }]
          })),
          { role: "user", parts: [{ text: message }] }
        ],
        generationConfig: { maxOutputTokens: 500 }
      })
    });

    const data = await response.json();
    if (!response.ok) {
      console.error("Gemini API error:", response.status, data?.error?.message || "Unknown error");
      return jsonResponse({ error: "The AI service is busy right now. Please try again in a moment." }, 502);
    }

    const reply = Array.isArray(data.candidates?.[0]?.content?.parts)
      ? data.candidates[0].content.parts
          .filter((part: any) => typeof part.text === "string")
          .map((part: any) => part.text)
          .join("\n")
          .trim()
      : "";

    if (!reply) {
      return jsonResponse({ error: "The AI did not return a text answer. Please try again." }, 502);
    }

    return jsonResponse({ reply });
  } catch (error) {
    console.error("Discover AI function error:", error);
    return jsonResponse({ error: "Something went wrong. Please try again." }, 500);
  }
});
