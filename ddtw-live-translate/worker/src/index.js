// ddtw-captions — Worker entry / router.
//
// Step 1 scope (build-order §4.1): segment ingest, SSE fan-out, polling
// fallback, channel switch. All stateful routes forward to the single
// CaptionHub Durable Object instance ("event").
//
// Later steps add: POST /api/translate, POST /api/ephemeral/openai,
// POST /api/ephemeral/gemini (return 501 for now so the contract is visible).

import { CaptionHub } from "./caption-hub.js";
import { StatsHub } from "./stats-hub.js";
import { CORS_HEADERS, json } from "./http.js";
import { captionChunk, translateText } from "./ai.js";
import { fixHeard } from "./stage.js";

export { CaptionHub, StatsHub };

// Routes the broadcaster posts to — require the admin bearer token.
const ADMIN_ROUTES = new Set([
  "/api/segment",
  "/api/switch",
  "/api/reset",
  "/api/translate",
  "/api/caption",
  "/api/ephemeral/openai",
  "/api/ephemeral/gemini",
  "/api/stats",
  "/api/stats/reset",
  "/api/context",
  "/api/context/prompt",
  "/api/context/follow",
]);

// Stateful routes handled by the Durable Object.
const DO_ROUTES = new Set([
  "/api/segment",
  "/api/stream",
  "/api/latest",
  "/api/switch",
  "/api/reset",
  "/api/context",
  "/api/context/prompt",
  "/api/context/follow",
]);

// Direct browser→provider streaming (not needed by the chunked /api/caption path).
const NOT_YET = new Set([
  "/api/ephemeral/openai",
  "/api/ephemeral/gemini",
]);

const ENGINES = new Set(["openai", "gemini"]);

// Landing-page analytics (StatsHub). Beacons come from the Demo Day pages only;
// the Origin check is a soft filter against stray traffic, not a security gate.
const STATS_ROUTES = new Set(["/api/track", "/api/stats", "/api/stats/reset"]);
const TRACK_ORIGINS = /^(https:\/\/(ddtw|ddsg)\.appworks\.tw|https:\/\/cg-appworks\.github\.io|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
const clean = (s, max) => String(s || "").toLowerCase().replace(/[^a-z0-9._:-]+/g, "-").slice(0, max);

// Validate a beacon body ({ed, e, t, x, v, src}) into a row, or null to drop it.
function trackRow(body, request) {
  let b;
  try { b = JSON.parse(body); } catch { return null; }
  if (!b || (b.ed !== "TW" && b.ed !== "SG")) return null;
  if (!/^[a-z_]{2,32}$/.test(b.e || "")) return null;
  if (!/^[a-z0-9]{8,40}$/.test(b.v || "")) return null;
  return {
    ed: b.ed, e: b.e, v: b.v,
    t: /^[a-z0-9-]{1,32}$/.test(b.t || "") ? b.t : "",
    x: clean(b.x, 40),
    src: clean(b.src, 60) || "direct",
    cc: String((request.cf && request.cf.country) || "").slice(0, 2),
  };
}

// Operator-managed caption context (Backstage) for one caption call: general
// notes + glossary and the on-stage team's script (or `team` when given).
// Never blocks captioning: on any failure, caption without it.
async function promptContext(env, team) {
  try {
    const stub = env.CAPTION_HUB.get(env.CAPTION_HUB.idFromName("event"));
    const q = team ? "?team=" + encodeURIComponent(team) : "";
    const r = await stub.fetch(new Request("https://do/api/context/prompt" + q));
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// One heard line → the stage follower in the DO (stage.js), which may move who is
// on stage and returns the prompt context for whoever is on stage now.
async function followStage(env, transcript, dry) {
  try {
    const stub = env.CAPTION_HUB.get(env.CAPTION_HUB.idFromName("event"));
    const r = await stub.fetch(new Request("https://do/api/context/follow", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript, dry }),
    }));
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// Post a finished segment to the single DO instance (store + SSE fan-out).
function postSegment(env, seg) {
  const stub = env.CAPTION_HUB.get(env.CAPTION_HUB.idFromName("event"));
  return stub.fetch(new Request("https://do/api/segment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(seg),
  }));
}

function isAdmin(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  // Constant-ish comparison; tokens are short and this isn't a timing-critical surface.
  return Boolean(env.ADMIN_TOKEN) && token === env.ADMIN_TOKEN;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (pathname === "/" || pathname === "/health") {
      return json({
        ok: true,
        service: "ddtw-captions",
        step: 1,
        channels: ["openai", "gemini"],
        routes: ["/api/segment", "/api/stream", "/api/latest", "/api/switch"],
      });
    }

    if (ADMIN_ROUTES.has(pathname) && !isAdmin(request, env)) {
      return json({ error: "unauthorized" }, { status: 401 });
    }

    if (NOT_YET.has(pathname)) {
      return json({ error: "not_implemented", note: "use the chunked /api/caption path" }, { status: 501 });
    }

    // Live caption: one audio chunk -> STT -> bilingual glossary translation ->
    // store + fan out. Multipart: audio (wav blob), engine, seq, context?, terms?
    if (pathname === "/api/caption") {
      try {
        const form = await request.formData();
        const file = form.get("audio");
        const engine = String(form.get("engine") || "gemini");
        const seq = Number(form.get("seq"));
        const ctx = String(form.get("context") || "");
        const terms = String(form.get("terms") || "");
        const lang = String(form.get("lang") || "zh-TW"); // secondary caption language ('zh-TW' default, 'ja' for Tokyo)
        if (!file || typeof file === "string") return json({ error: "no_audio" }, { status: 400 });
        if (!ENGINES.has(engine)) return json({ error: "bad_engine" }, { status: 400 });
        if (!Number.isFinite(seq)) return json({ error: "bad_seq" }, { status: 400 });

        const bytes = new Uint8Array(await file.arrayBuffer());
        const pctx = await promptContext(env, "");
        // Operator tests (dry=1) may name a translation model: mt=gemini:<model> | openai:<model>.
        const mt = form.get("dry") === "1" && /^(gemini|openai):[a-z0-9.\-]+$/.test(String(form.get("mt") || "")) ? String(form.get("mt")) : "";
        // Stage follower: each heard line may move who is on stage (never on dry tests).
        const follow = (transcript) => followStage(env, transcript, form.get("dry") === "1");
        const res = await captionChunk(env, engine, file, bytes, file.type || "audio/wav", ctx, terms, lang, pctx, { mt, follow });
        // dry=1: return the caption without publishing it to guests (operator tests).
        if (res.transcript && form.get("dry") !== "1") {
          await postSegment(env, { channel: engine, seq, en: res.en, zh: res.zh, final: true });
        }
        return json({ ok: true, seq, ...res });
      } catch (e) {
        return json({ error: "caption_failed", message: String(e.message || e).slice(0, 300) }, { status: 502 });
      }
    }

    // Text-only bilingual translate (testing / reuse).
    if (pathname === "/api/translate") {
      try {
        const b = await request.json();
        if (!b || !b.text) return json({ error: "no_text" }, { status: 400 });
        const engine = ENGINES.has(b.engine) ? b.engine : "gemini";
        // Backstage's "Try a line" passes team to test that team's script before it is on stage.
        const pctx = b.useContext === false ? null : await promptContext(env, String(b.team || ""));
        const text = fixHeard(String(b.text), pctx && pctx.team && pctx.team.id);
        const pair = await translateText(env, engine, text, String(b.context || ""), String(b.terms || ""), String(b.lang || "zh-TW"), pctx);
        return json({ ok: true, ...pair, team: pctx && pctx.team ? pctx.team.id : "" });
      } catch (e) {
        return json({ error: "translate_failed", message: String(e.message || e).slice(0, 300) }, { status: 502 });
      }
    }

    // Show/hide the whole live-translation UI on the site, for ALL guests.
    // GET is public (the page polls it); POST sets it (backstage passphrase or admin token).
    if (pathname === "/api/visibility") {
      if (request.method === "POST") {
        const auth = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/, "");
        if (auth !== "ilovetaiwan" && !isAdmin(request, env)) {
          return json({ error: "unauthorized" }, { status: 401 });
        }
        let b = {}; try { b = await request.json(); } catch (e) {}
        const enabled = b.enabled !== false;
        await env.CAPTIONS_KV.put("captionsEnabled", enabled ? "1" : "0");
        return json({ ok: true, enabled });
      }
      const v = await env.CAPTIONS_KV.get("captionsEnabled");
      return json({ enabled: v !== "0" }); // default: shown
    }

    if (STATS_ROUTES.has(pathname)) {
      const stub = env.STATS_HUB.get(env.STATS_HUB.idFromName("stats"));
      if (pathname !== "/api/track") return stub.fetch(request); // admin-gated above
      if (request.method !== "POST") return json({ error: "method" }, { status: 405 });
      if (!TRACK_ORIGINS.test(request.headers.get("Origin") || "")) {
        return new Response(null, { status: 204, headers: CORS_HEADERS }); // drop silently
      }
      // Beacons are text/plain (no CORS preflight); cap the size before parsing.
      const row = trackRow((await request.text()).slice(0, 2000), request);
      if (row) {
        await stub.fetch(new Request("https://do/api/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(row),
        }));
      }
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (DO_ROUTES.has(pathname)) {
      const id = env.CAPTION_HUB.idFromName("event");
      const stub = env.CAPTION_HUB.get(id);
      return stub.fetch(request);
    }

    return json({ error: "not_found" }, { status: 404 });
  },
};
