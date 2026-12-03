// CaptionHub — single Durable Object holding live caption state and fanning
// segments out to SSE subscribers. See spec §2.1.
//
// Channels: "openai" and "gemini" are the two engine pipelines. "active" is a
// virtual channel: subscribers to it always receive whatever channel the admin
// switch currently points at, and get a `switch` event when it flips.

import { CORS_HEADERS, json } from "./http.js";
import { cleanGeneral, cleanTeam, cleanId, LIMITS } from "./context.js";
import { buildStageIndex, stageStep, stageTeam } from "./stage.js";

const CHANNELS = ["openai", "gemini"];               // caption-producing engine channels
const SWITCH_TARGETS = ["openai", "gemini"];        // valid POST /api/switch values (Wordly removed Nov 27 2026)
const STREAM_CHANNELS = ["openai", "gemini", "active"];
const MAX_SEGMENTS = 500;       // per-channel in-memory cap (spec §2.1)
const BACKLOG_ON_CONNECT = 30;  // recent segments replayed to a new subscriber
const KV_RECENT = 50;           // segments mirrored to KV for polling fallback
const HEARTBEAT_MS = 20_000;    // keep-alive comment through proxies (spec §2.1)
const KV_FLUSH_MS = 120_000;    // KV mirror cadence — free tier allows only 1,000 writes/day;
                                // DO storage (no such cap) is the real persistence, KV is a mirror

export class CaptionHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.enc = new TextEncoder();

    // Live state (in-memory, rebuilt from storage on cold start).
    this.segments = { openai: [], gemini: [] }; // each sorted ascending by seq
    this.active = "gemini"; // default engine (GCP Gemini)
    this.subs = { openai: new Set(), gemini: new Set(), active: new Set() };
    // Caption session id: changes on every reset. Viewers that missed the live
    // "clear" (locked phone, background tab, polling fallback) see a new epoch on
    // reconnect / next poll and wipe their feed then.
    this.epoch = 0;

    this.heartbeat = null;
    this.lastFlush = 0;
    this.dirty = { openai: false, gemini: false };

    // Operator-managed caption context (see context.js): general notes +
    // glossary, per-team scripts, and who is on stage. Kept in memory, persisted
    // under ctx:* keys.
    this.ctx = { general: { instructions: "", glossary: "", updatedAt: 0 }, teams: {}, onStage: "", onStageLabel: "" };
    // Stage follower (stage.js): moves onStage by itself from what is being said.
    // follow=false turns it off (POST /api/context {follow:false}); a Backstage
    // pick still works either way and the follower carries on from it.
    this.follow = true;
    this.stageIx = null;                       // rebuilt after any script change
    this.stagePend = { pending: "", pendingN: 0 };

    this.state.blockConcurrencyWhile(async () => {
      const storedActive = await this.state.storage.get("active");
      const storedEpoch = await this.state.storage.get("epoch");
      if (Number.isFinite(storedEpoch)) this.epoch = storedEpoch;
      if (SWITCH_TARGETS.includes(storedActive)) this.active = storedActive; // a stored "wordly" falls back to gemini
      for (const ch of CHANNELS) {
        const arr = await this.state.storage.get(`segments:${ch}`);
        if (Array.isArray(arr)) this.segments[ch] = arr;
      }
      const saved = await this.state.storage.list({ prefix: "ctx:" });
      for (const [k, v] of saved) {
        if (k === "ctx:general" && v) this.ctx.general = v;
        else if (k === "ctx:onstage") this.ctx.onStage = v || "";
        else if (k === "ctx:onstagelabel") this.ctx.onStageLabel = v || "";
        else if (k === "ctx:follow") this.follow = v !== false;
        else if (k.startsWith("ctx:team:") && v) this.ctx.teams[k.slice(9)] = v;
      }
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    try {
      switch (url.pathname) {
        case "/api/segment": return await this.handleSegment(request);
        case "/api/switch":  return await this.handleSwitch(request);
        case "/api/reset":   return await this.handleReset();
        case "/api/latest":  return this.handleLatest(url);
        case "/api/stream":  return this.handleStream(url);
        case "/api/context": return request.method === "POST" ? await this.handleContextSave(request) : this.handleContextGet();
        case "/api/context/prompt": return this.handleContextPrompt(url);
        case "/api/context/follow": return await this.handleFollow(request);
        default:             return json({ error: "not_found" }, { status: 404 });
      }
    } catch (err) {
      return json({ error: "internal", message: String((err && err.message) || err) }, { status: 500 });
    }
  }

  // -- POST /api/reset ------------------------------------------------------
  // Wipe stored caption history (memory + DO storage + KV) and tell any open
  // viewers to clear their feed live. Leaves the active-channel switch as-is.
  async handleReset() {
    for (const ch of CHANNELS) this.segments[ch] = [];
    await this.state.storage.delete(["segments:openai", "segments:gemini"]);
    try {
      await this.env.CAPTIONS_KV.delete("segments:openai");
      await this.env.CAPTIONS_KV.delete("segments:gemini");
    } catch { /* KV best-effort */ }
    this.epoch = Date.now();
    await this.state.storage.put("epoch", this.epoch);
    const frame = this.frame("clear", { ts: Date.now(), epoch: this.epoch });
    for (const ch of STREAM_CHANNELS) this.sendRaw(ch, frame);
    return json({ ok: true, cleared: true, epoch: this.epoch });
  }

  // -- POST /api/segment ----------------------------------------------------
  // Body: { channel, seq, en, zh, ts?, final? }. Interim segments (final:false)
  // are later replaced in place by the final segment with the same seq.
  async handleSegment(request) {
    let body;
    try { body = await request.json(); } catch { return json({ error: "bad_json" }, { status: 400 }); }

    const { channel, seq, en = "", zh = "", ts, final = true } = body || {};
    if (!CHANNELS.includes(channel)) return json({ error: "bad_channel" }, { status: 400 });
    if (!Number.isFinite(seq))       return json({ error: "bad_seq" }, { status: 400 });

    const seg = { channel, seq, en: String(en), zh: String(zh), ts: Number.isFinite(ts) ? ts : Date.now(), final: !!final };
    this.upsert(channel, seg);
    this.broadcast(seg);
    this.scheduleFlush(channel);
    return json({ ok: true, seq });
  }

  upsert(channel, seg) {
    const arr = this.segments[channel];
    const i = arr.findIndex((s) => s.seq === seg.seq);
    if (i >= 0) {
      arr[i] = seg; // replace interim with final (or correct a resend); order unchanged
      return;
    }
    arr.push(seg);
    // Cheap path: usually monotonic, so only sort if the new seq landed out of order.
    if (arr.length > 1 && seg.seq < arr[arr.length - 2].seq) arr.sort((a, b) => a.seq - b.seq);
    if (arr.length > MAX_SEGMENTS) arr.splice(0, arr.length - MAX_SEGMENTS);
  }

  // -- POST /api/switch -----------------------------------------------------
  async handleSwitch(request) {
    let body;
    try { body = await request.json(); } catch { return json({ error: "bad_json" }, { status: 400 }); }

    const active = body && body.active;
    if (!SWITCH_TARGETS.includes(active)) return json({ error: "bad_target" }, { status: 400 });

    this.active = active;
    await this.state.storage.put("active", active);
    try { await this.env.CAPTIONS_KV.put("active", active); } catch { /* KV is best-effort */ }

    // Tell "active" subscribers to reset, then replay the new source's backlog.
    this.sendRaw("active", this.frame("switch", { active, ts: Date.now() }));
    const segs = this.segments[active].slice(-BACKLOG_ON_CONNECT);
    this.sendRaw("active", this.frame("backlog", { channel: active, epoch: this.epoch, segments: segs }));

    return json({ ok: true, active });
  }

  // -- GET /api/latest?channel=&since= (polling fallback) -------------------
  handleLatest(url) {
    const requested = url.searchParams.get("channel") || "active";
    const resolved = requested === "active" ? this.active : requested;
    if (!CHANNELS.includes(resolved)) return json({ error: "bad_channel" }, { status: 400 });

    const sinceRaw = url.searchParams.get("since");
    const since = sinceRaw === null ? null : Number(sinceRaw);
    let segs = this.segments[resolved];
    if (Number.isFinite(since)) segs = segs.filter((s) => s.seq > since);

    return json({ channel: resolved, active: this.active, epoch: this.epoch, segments: segs });
  }

  // -- caption context (admin; gated in index.js) ---------------------------
  // GET /api/context → everything, for the Backstage editor.
  handleContextGet() {
    return json({ ok: true, general: this.ctx.general, teams: this.ctx.teams, onStage: this.ctx.onStage, follow: this.follow });
  }

  // POST /api/context  { general?: {instructions, glossary}, team?: {id, label, script}, onStage?: id|"" }
  // Partial update; an empty script deletes that team's entry.
  async handleContextSave(request) {
    let b;
    try { b = await request.json(); } catch { return json({ error: "bad_json" }, { status: 400 }); }
    const now = Date.now();
    if (b && b.general) {
      this.ctx.general = { ...cleanGeneral(b.general), updatedAt: now };
      await this.state.storage.put("ctx:general", this.ctx.general);
    }
    if (b && b.team) {
      this.stageIx = null;
      const id = cleanId(b.team.id);
      if (!id) return json({ error: "bad_team" }, { status: 400 });
      const t = cleanTeam(b.team);
      if (t.script) {
        this.ctx.teams[id] = { ...t, updatedAt: now };
        await this.state.storage.put(`ctx:team:${id}`, this.ctx.teams[id]);
      } else {
        delete this.ctx.teams[id];
        await this.state.storage.delete(`ctx:team:${id}`);
      }
    }
    if (b && typeof b.follow === "boolean") {
      this.follow = b.follow;
      await this.state.storage.put("ctx:follow", this.follow);
    }
    if (b && "onStage" in b) {
      this.stagePend = { pending: "", pendingN: 0 };
      this.ctx.onStage = cleanId(b.onStage);
      this.ctx.onStageLabel = this.ctx.onStage ? String(b.onStageLabel || "").slice(0, LIMITS.label).trim() : "";
      await this.state.storage.put("ctx:onstage", this.ctx.onStage);
      await this.state.storage.put("ctx:onstagelabel", this.ctx.onStageLabel);
    }
    return this.handleContextGet();
  }

  // GET /api/context/prompt[?team=id] → what one caption call needs: the general
  // notes + glossary and the on-stage (or requested) team's script.
  handleContextPrompt(url) {
    return json(this.promptFor(cleanId(url.searchParams.get("team")) || this.ctx.onStage));
  }

  promptFor(id) {
    const t = id ? this.ctx.teams[id] : null;
    const st = stageTeam(id);
    return {
      instructions: this.ctx.general.instructions || "",
      glossary: this.ctx.general.glossary || "",
      team: id ? { id, label: (t && t.label) || (id === this.ctx.onStage && this.ctx.onStageLabel) || (st && st.label) || id, script: (t && t.script) || "" } : null,
    };
  }

  // POST /api/context/follow  { transcript, dry? }  → { prompt, stage }
  // One caption line: maybe move onStage (not when dry), then hand back the
  // prompt context for whoever is on stage now. Test form, never saved:
  // { lines: [...], from?: id } → how the follower would move through them.
  async handleFollow(request) {
    let b;
    try { b = await request.json(); } catch { return json({ error: "bad_json" }, { status: 400 }); }
    if (!this.stageIx) this.stageIx = buildStageIndex(this.ctx.teams);
    if (b && Array.isArray(b.lines)) {
      let st = { team: "from" in b ? cleanId(b.from) : this.ctx.onStage, pending: "", pendingN: 0 };
      const steps = b.lines.slice(0, 400).map((line) => {
        const o = stageStep(this.stageIx, st, String(line || ""));
        st = o;
        return { line: String(line || "").slice(0, 50), team: o.team, switched: o.switched, why: o.why || "", best: o.best, sBest: o.sBest, sCur: o.sCur };
      });
      return json({ ok: true, steps });
    }
    const line = String((b && b.transcript) || "");
    if (!this.follow || !line) return json({ prompt: this.promptFor(this.ctx.onStage), stage: { team: this.ctx.onStage, follow: this.follow } });
    const o = stageStep(this.stageIx, { team: this.ctx.onStage, ...this.stagePend }, line);
    const stage = { team: o.team, switched: o.switched, from: o.from, why: o.why || "", best: o.best, sBest: o.sBest, sCur: o.sCur };
    if (b.dry) return json({ prompt: this.promptFor(o.team), stage: { ...stage, dry: true } });
    this.stagePend = { pending: o.pending, pendingN: o.pendingN };
    if (o.switched) {
      const t = this.ctx.teams[o.team], s = stageTeam(o.team);
      this.ctx.onStage = o.team;
      this.ctx.onStageLabel = ((t && t.label) || (s && s.label) || "").slice(0, LIMITS.label);
      await this.state.storage.put("ctx:onstage", this.ctx.onStage);
      await this.state.storage.put("ctx:onstagelabel", this.ctx.onStageLabel);
    }
    return json({ prompt: this.promptFor(this.ctx.onStage), stage });
  }

  // -- GET /api/stream?channel=openai|gemini|active (SSE) -------------------
  handleStream(url) {
    const channel = url.searchParams.get("channel") || "active";
    if (!STREAM_CHANNELS.includes(channel)) return json({ error: "bad_channel" }, { status: 400 });

    const hub = this;
    let ctrl;
    const stream = new ReadableStream({
      start(controller) {
        ctrl = controller;
        hub.subs[channel].add(controller);
        const resolved = channel === "active" ? hub.active : channel;
        controller.enqueue(hub.frame("hello", { channel, active: hub.active, epoch: hub.epoch, ts: Date.now() }));
        const segs = CHANNELS.includes(resolved) ? hub.segments[resolved].slice(-BACKLOG_ON_CONNECT) : [];
        controller.enqueue(hub.frame("backlog", { channel: resolved, epoch: hub.epoch, segments: segs }));
        hub.ensureHeartbeat();
      },
      cancel() {
        hub.subs[channel].delete(ctrl);
        hub.maybeStopHeartbeat();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
        ...CORS_HEADERS,
      },
    });
  }

  // -- fan-out helpers ------------------------------------------------------
  broadcast(seg) {
    const frame = this.frame("segment", seg);
    this.sendRaw(seg.channel, frame);
    if (seg.channel === this.active) this.sendRaw("active", frame);
  }

  frame(event, data) {
    return this.enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  sendRaw(channel, bytes) {
    for (const c of this.subs[channel]) {
      try { c.enqueue(bytes); }
      catch { this.subs[channel].delete(c); } // controller closed; drop it
    }
  }

  ensureHeartbeat() {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      const ping = this.enc.encode(`: ping ${Date.now()}\n\n`);
      for (const ch of STREAM_CHANNELS) this.sendRaw(ch, ping);
    }, HEARTBEAT_MS);
  }

  maybeStopHeartbeat() {
    const open = this.subs.openai.size + this.subs.gemini.size + this.subs.active.size;
    if (open === 0 && this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  // -- persistence (debounced) ----------------------------------------------
  scheduleFlush(channel) {
    this.dirty[channel] = true;
    const now = Date.now();
    if (now - this.lastFlush < KV_FLUSH_MS) return;
    this.lastFlush = now;
    this.flush();
  }

  flush() {
    for (const ch of CHANNELS) {
      if (!this.dirty[ch]) continue;
      this.dirty[ch] = false;
      const recent = this.segments[ch].slice(-MAX_SEGMENTS);
      // DO storage = durable across restarts; KV = cross-instance polling fallback.
      this.state.storage.put(`segments:${ch}`, recent);
      // KV mirror is best-effort; swallow failures (it's only the polling fallback).
      try {
        this.env.CAPTIONS_KV.put(`segments:${ch}`, JSON.stringify(recent.slice(-KV_RECENT))).catch(() => {});
      } catch { /* binding missing in some local setups */ }
    }
  }
}
