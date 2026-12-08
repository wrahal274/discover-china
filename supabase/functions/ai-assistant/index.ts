// Discover AI - Supabase Edge Function
// Set OPENAI_API_KEY as a Supabase secret. Never put it in index.html.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const OPENAI_API_URL = "https://api.openai.com/v1/responses";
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

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    return jsonResponse({ error: "Discover AI is not configured yet. Please try again later." }, 503);
  }

  try {
    const body = await req.json();
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 1000) {
      return jsonResponse({ error: "Please send a message between 1 and 1000 characters." }, 400);
    }

    const suppliedHistory = Array.isArray(body?.history) ? body.history : [];
    const history = suppliedHistory.slice(-10).flatMap((item: any) => {
      if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") return [];
      const content = item.content.trim().slice(0, 1000);
      return content ? [{ role: item.role, content }] : [];
    });

    const response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-6.2-sol",
        instructions: "You are Discover AI, a friendly, helpful general-purpose assistant on a public educational website. Answer questions about any appropriate topic clearly and accurately. Be welcoming to visitors of different ages and backgrounds. Keep answers concise but useful. If you are unsure, say so rather than inventing facts. Do not ask users to share passwords, private contact details, precise location, or other sensitive personal information. Do not claim to browse the web or perform actions you have not actually performed. Keep content age-appropriate.",
        input: [
          ...history,
          { role: "user", content: message }
        ],
        max_output_tokens: 500,
        store: false
      })
    });

    const data = await response.json();
    if (!response.ok) {
      console.error("OpenAI Responses API error:", response.status, data?.error?.message || "Unknown error");
      return jsonResponse({ error: "The AI service is busy right now. Please try again in a moment." }, 502);
    }

    const reply = Array.isArray(data.output)
      ? data.output
          .filter((item: any) => item.type === "message")
          .flatMap((item: any) => Array.isArray(item.content) ? item.content : [])
          .filter((item: any) => item.type === "output_text" && typeof item.text === "string")
          .map((item: any) => item.text)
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
