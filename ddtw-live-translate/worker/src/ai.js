// ai.js — server-side STT + glossary-aware bilingual translation.
// Keys live in env (Worker secrets); the browser never sees them.

import { glossaryForPrompt } from "./glossary.js";
import { fixHeard, stageTeam } from "./stage.js";

// Dedicated transcription model (Dec 2 2026): ~1s per chunk and takes a vocabulary
// list — but the captions key is Tier 1, where it is capped at 100 requests/DAY
// (an event needs ~2,000). Off until the key's tier allows it; the general flash
// model does Gemini STT meanwhile.
const GEMINI_TRANSCRIBE_ON = false;
// "Gemini" engine hears with OpenAI gpt-transcribe (faster, ~1s) and translates with
// Gemini (best at fixing names from the glossary). Any OpenAI error -> Gemini hearing.
const GEMINI_HEAR_WITH_OPENAI = true;
const GEMINI_STT_MODEL = "gemini-3.5-transcribe";
const GEMINI_STT_FALLBACK = "gemini-3.5-flash";
const GEMINI_MT_MODEL = "gemini-3.5-flash"; // 3.5 gives the better glossary recovery (matches the compare run)
const OPENAI_STT_MODEL = "gpt-transcribe"; // Jul 2026, replaces gpt-4o-transcribe; takes keywords + languages
const OPENAI_STT_FALLBACK = "gpt-4o-transcribe"; // deprecated, works until Feb 26 2027
const OPENAI_MT_MODEL = "gpt-4.1"; // Dec 2 compare: ~1s, recovers names from the glossary (4o-mini missed Ailytics/Accton/Wiwynn)

// pctx = operator-managed context from Backstage ({instructions, glossary, team:{label, script}}),
// or null. Only the core static glossary (org names + zh-TW terms) is ever sent: the
// past events' lineups made Gemini map "a lyrics" to "Rosary Labs" (Nov 29 test).
function bilingualSystemPrompt(extraTerms, lang, pctx) {
  const ja = lang === "ja"; // secondary language: Japanese (Tokyo) vs the default zh-TW
  const eventGlossary = pctx && pctx.glossary ? pctx.glossary : "";
  const team = pctx && pctx.team && pctx.team.script ? pctx.team : null;
  return [
    `You caption a bilingual startup pitch event for a MIXED audience (${ja ? "Japanese + English" : "Mandarin + English"}).`,
    "For the given caption line, output BOTH:",
    '  - "en": a natural, concise English caption.',
    ja
      ? '  - "zh": a natural Japanese (日本語) caption — this field carries the Japanese translation.'
      : '  - "zh": Traditional Chinese as used in Taiwan (繁體中文，台灣慣用語).',
    "If the line is already in one language, keep that side faithful and translate the other.",
    ja
      ? "Use natural spoken Japanese (敬体/丁寧). Keep brand/product names and acronyms in their original form."
      : "Taiwan vocabulary ONLY in zh: 軟體 not 软件, 網路 not 网络, 影片 not 视频, 新創 not 初创, 人工智慧/AI not 人工智能, 作業系統 not 操作系統, 程式 not 程序, 品質 not 質量, 資訊 not 信息, 預設 not 默認, 伺服器 not 服務器, 晶片 not 芯片.",
    "Speech-to-text often mishears names. Only correct a name to one that appears in the glossary or the script below; never swap in another company, product or person you know of. If a name is unclear, keep it as heard. Apply a name correction in BOTH fields, including the side whose language the line was already in (heard \"Analytics\" for the glossary's \"Ailytics\" → \"Ailytics\" in en too).",
    "Proper nouns must be rendered exactly; 'keep as' means leave in English (in BOTH en and zh):",
    glossaryForPrompt(lang, { coreOnly: true }),
    eventGlossary
      ? "Event glossary from the organiser, one per line. 'A = B' means render A as B; 'A = keep' or a bare term means leave it in English in BOTH fields; text after # is a note:\n" + eventGlossary
      : "",
    pctx && pctx.instructions ? "Organiser's style notes (follow them):\n" + pctx.instructions : "",
    team
      ? "Now on stage: " + team.label + ". Their prepared pitch script is below. Use it ONLY to recognise names, product terms and numbers and to keep wording consistent with it. Speakers skip, reorder and ad-lib: caption exactly what was said in the line, never add or complete sentences from the script.\n<<<SCRIPT\n" + team.script + "\nSCRIPT>>>"
      : "",
    extraTerms ? "Speaker-specific terms for this segment:\n" + extraTerms : "",
    "Each line is one stretch of live speech, cut at a pause or a time limit, so it may start or end mid-sentence. Caption only what is in this line, as a fragment if need be: don't finish the sentence, don't repeat or merge in the recent context, and never add ellipses (... or …): just stop where the speech stops.",
    "Leave out fillers, verbal tics and false starts in BOTH fields (um, uh, yeah yeah, right right, you know, I mean, 嗯, 對對對, 那個, 就是, 然後然後). If nothing meaningful is left, return empty strings for both.",
    "Keep numbers, currencies, units exact. Output ONLY the caption.",
  ].filter(Boolean).join("\n");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- hallucination filter ----------------------------------------------
// STT models (Whisper-family + Gemini) "complete" silence/noise with plausible
// boilerplate instead of returning nothing. We drop those phantom lines so they
// never reach a viewer. Matched on a normalized form: lowercased, with all
// whitespace + ASCII/CJK punctuation/symbols stripped.
function normPhantom(s) {
  return (s || "").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}
// Whole-line generic phantoms — the classic things STT invents on silence.
// Dropped only when they ARE the entire line (a real talk rarely is just these).
const PHANTOM_EXACT = [
  "thankyou", "thankyouverymuch", "thanksforwatching", "thankyouforwatching",
  "pleasesubscribe", "pleasesubscribeandlike", "謝謝大家", "謝謝觀看",
  "謝謝收看", "謝謝大家的收看", "請訂閱", "請訂閱我的頻道", "我們下次再見",
];
// Substrings that only ever appear in hallucinated/caption-artifact text —
// includes the event welcome-line phantom the model keeps inventing here.
const PHANTOM_CONTAINS = [
  "展示區域內最具潛力", "最具潛力的新創公司", "歡迎來到appworksdemoday",
  "welcometoappworksdemoday", "showcasethemostpromisingstartups",
  "字幕由", "字幕志願者", "請不吝點贊", "點贊訂閱", "明鏡與點點", "轉發打賞",
  "subscribetomychannel", "amaraorg", "transcribedby", "captionsby",
  // walk-up hype-music lyrics / crowd cheering / promo-video phantoms seen in testing
  "老虎般", "在烈火中起舞", "我是個贏家", "我是個戰士", "兄弟們加油",
  "irx的創辦人", "farhan",
];
// [music] / (applause) / 【掌聲】 style non-speech markers.
const PHANTOM_MARKER = /^[\[\(（【].{0,14}(music|音樂|音乐|掌聲|掌声|applause|laughter|笑聲|noise|背景音)/iu;

function looksLikeHallucination(text) {
  const t = (text || "").trim();
  if (!t) return true;
  if (!/\p{L}/u.test(t)) return true;                        // no letters: timecodes (00:00), bare numbers, punctuation
  const n = normPhantom(t);
  if (n.length < 2) return true;                              // punctuation/symbol only
  if (PHANTOM_MARKER.test(t)) return true;                   // [music] / (applause)
  if (PHANTOM_EXACT.includes(n)) return true;                // whole-line generic phantom
  if (PHANTOM_CONTAINS.some((p) => n.includes(p))) return true;
  if (/(.{2,12})\1{4,}/u.test(n)) return true;               // looped repetition hallucination
  return false;
}

// ---- filler-only lines ----------------------------------------------------
// Lines that are nothing but fillers / acknowledgements / sound-check words
// ("yeah yeah", "right, right", "um", "對對對", "嗯 那個", "testing testing")
// are dropped before translation. Lines with real content keep going; the
// translation prompt strips the fillers inside them.
const FILLER_EN = [
  "uh huh", "all right", "you know", "i mean", "mic check", "microphone test", "mic test",
  "umm", "um", "uhh", "uhm", "uh", "erm", "er", "ahh", "ah", "eh", "ooh", "oh", "hmm", "hm", "mmm", "mm", "mhm",
  "yeah", "yea", "yep", "yup", "yes", "okay", "ok", "alright", "right", "so", "well", "like", "sure", "cool", "wow",
  "hello", "hi", "testing", "test", "check", "one", "two", "three",
];
const FILLER_ZH = [
  "就是說", "沒錯", "没错", "對啊", "是啊", "好啊", "好的", "那個", "那个", "這個", "这个", "然後", "然后", "就是", "所以",
  "測試", "测试", "麥克風", "麦克风", "哈囉", "哈喽",
  "嗯", "恩", "啊", "阿", "呃", "欸", "誒", "喔", "哦", "噢", "哈", "呵", "耶", "對", "对", "是", "好", "喂",
];
const FILLER_EN_RE = new RegExp("\\b(" + FILLER_EN.map((w) => w.replace(/ /g, "\\s+")).join("|") + ")\\b", "g");
function isFillerOnly(text) {
  let t = (text || "").toLowerCase().replace(/[\p{P}\p{S}]/gu, " ");
  t = t.replace(FILLER_EN_RE, " ");
  for (const w of FILLER_ZH) t = t.split(w).join("");
  return t.replace(/\s+/g, "") === "";
}
// A lone word ("The", "Wait", "Search") or a single Chinese character: almost
// always a scrap cut off by the chunker or a mishearing of noise.
function isScrap(text) {
  const t = (text || "").replace(/[\p{P}\p{S}]/gu, " ").trim();
  if (/\d/.test(t)) return false;
  const cjk = (t.match(/[㐀-鿿]/g) || []).length;
  if (cjk) return cjk <= 1 && !/[a-z]/i.test(t);
  return t.split(/\s+/).filter(Boolean).length <= 1;
}

// Gemini flash models throw transient 429/503 under load — retry with backoff.
// Each attempt is capped at 8s: a stuck call (seen Nov 27: 132s on one request)
// would otherwise deliver its caption minutes late. 3 attempts ≈ 25s worst case.
async function geminiFetch(url, init, tries = 3, timeoutMs = 8000) {
  let lastErr;
  for (let a = 0; a < tries; a++) {
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok || ![429, 500, 503].includes(r.status) || a === tries - 1) return r;
    } catch (e) {
      lastErr = e; // timeout / network: retry
      if (a === tries - 1) throw new Error("Gemini timeout/network: " + String((e && e.message) || e).slice(0, 120));
    }
    await sleep(500 * (a + 1));
  }
  throw lastErr || new Error("Gemini: no response");
}

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// ---- STT ----
async function sttOpenAI(env, blob, lang, pctx, info = {}, noFallback = false, ctx = "") {
  const send = (model, hints) => {
    const fd = new FormData();
    fd.append("file", blob, "chunk.wav");
    fd.append("model", model);
    fd.append("response_format", "json");
    if (hints) { // same language hint + vocabulary as the Gemini path, plus context
      for (const l of (lang === "ja" ? ["ja", "en"] : ["zh-tw", "en"])) fd.append("languages[]", l);
      for (const k of sttVocabulary(pctx, 200)) fd.append("keywords[]", k);
      const st = pctx && pctx.team ? stageTeam(pctx.team.id) : null;
      const onStage = pctx && pctx.team && pctx.team.label
        ? "On stage: " + pctx.team.label + (st && st.zh ? " (" + st.zh.join("、") + ")" : "") + ". " : "";
      // Only the last ~150 chars of what came before: enough to carry a sentence across the
      // cut, not so much that the model echoes it or marks the join with "...".
      const prev = stripDots(ctx).slice(-150);
      fd.append("prompt", "Startup pitch event in Taipei (AppWorks Demo Day), Mandarin and English. " + onStage +
        (prev ? "Previous words: " + prev : ""));
    }
    return fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: fd, signal: AbortSignal.timeout(8000),
    });
  };
  try {
    const r = await send(OPENAI_STT_MODEL, true);
    if (r.ok) { info.model = OPENAI_STT_MODEL; return ((await r.json()).text || "").trim(); }
    info.sttNote = `${OPENAI_STT_MODEL} ${r.status}: ${(await r.text()).slice(0, 160)}`;
  } catch (e) {
    info.sttNote = `${OPENAI_STT_MODEL}: ${String(e.message || e).slice(0, 160)}`;
  }
  if (noFallback) throw new Error(info.sttNote);
  console.log(info.sttNote + " — falling back");
  const r = await send(OPENAI_STT_FALLBACK, false);
  if (!r.ok) throw new Error(`OpenAI STT ${r.status}: ${(await r.text()).slice(0, 200)}`);
  info.model = OPENAI_STT_FALLBACK;
  return ((await r.json()).text || "").trim();
}

// Vocabulary for gemini-3.5-transcribe (customVocabulary; best with ≤100 terms),
// from the Backstage glossary: the on-stage team's name and presenter first, then
// glossary terms that occur in its script, then the rest. Chinese renderings
// ("Novatek = 聯詠") go in too, since Mandarin speakers say those.
const CORE_VOCAB = ["AppWorks", "Wistron", "緯創", "Demo Day"];
function sttVocabulary(pctx, max = 100) {
  const out = [], seen = new Set();
  const add = (t) => {
    t = String(t || "").trim();
    if (!t || t.length > 60 || /[<>\r\n]/.test(t) || seen.has(t.toLowerCase())) return;
    seen.add(t.toLowerCase()); out.push(t);
  };
  const entries = (pctx && pctx.glossary ? pctx.glossary : "").split("\n").map((l) => {
    const [a, b = ""] = l.split("#")[0].split("=");
    const zh = b.trim();
    return { en: (a || "").trim(), zh: /[㐀-鿿]/.test(zh) ? zh : "" };
  }).filter((e) => e.en);
  const team = pctx && pctx.team ? pctx.team : null;
  // The on-stage team's Chinese names go first; its `mute` words never go in
  // (緯創 pulled WayDoSoft's 偉鐸 into "緯創" in the Dec 2 dry run).
  const st = team ? stageTeam(team.id) : null;
  if (st && st.mute) st.mute.forEach((m) => seen.add(m.toLowerCase()));
  if (team && team.label) {
    const [company, rest = ""] = team.label.split(" — ");
    add(company); add(rest.split(",")[0].replace(/\s*\(.*$/, ""));
  }
  if (st) { (st.zh || []).forEach(add); add(st.names[0]); }
  CORE_VOCAB.forEach(add);
  const script = team && team.script ? team.script.toLowerCase() : "";
  const inScript = (e) => script && (script.includes(e.en.toLowerCase()) || (e.zh && script.includes(e.zh)));
  for (const e of entries.filter(inScript)) { add(e.en); add(e.zh); }
  for (const e of entries) { add(e.en); add(e.zh); }
  return out.slice(0, max);
}

const STT_PROMPT = "Transcribe this audio verbatim in the language spoken. Speakers use Mandarin (as spoken in Taiwan; write it in Traditional Chinese) and English, sometimes in the same sentence. Output ONLY the transcript text — no labels, no commentary. If there is no clear speech, output nothing.";

async function sttGemini(env, bytes, mime, lang, pctx, info = {}) {
  const audio = { inline_data: { mime_type: mime || "audio/wav", data: bytesToBase64(bytes) } };
  // Language hint matters: without it the model dropped a sentence in the Dec 2 test.
  const languageCodes = lang === "ja" ? ["ja-JP", "en-US"] : ["cmn-Hant-TW", "en-US"];
  if (GEMINI_TRANSCRIBE_ON) try {
    const r = await geminiFetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_STT_MODEL}:generateContent?key=${env.GEMINI_API_KEY}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [audio] }],
        generationConfig: { audioTranscriptionConfig: { languageCodes, customVocabulary: sttVocabulary(pctx) } },
      }),
    }, 1, 5000); // one quick try; on any hiccup go straight to the fallback
    if (r.ok) {
      const j = await r.json();
      info.model = GEMINI_STT_MODEL;
      return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
    }
    const errText = await r.text();
    let why = errText.replace(/\s+/g, " ").slice(0, 160);
    try { // quota errors: name the limit that was hit
      const d = JSON.parse(errText).error.details || [];
      const v = d.flatMap((x) => x.violations || []).map((x) => `${x.quotaId} limit ${x.quotaValue}`);
      const retry = (d.find((x) => x.retryDelay) || {}).retryDelay;
      if (v.length) why = v.join("; ") + (retry ? ` retry in ${retry}` : "");
    } catch (e) { /* not JSON */ }
    info.sttNote = `${GEMINI_STT_MODEL} ${r.status}: ${why}`;
  } catch (e) {
    info.sttNote = `${GEMINI_STT_MODEL}: ${String(e.message || e).slice(0, 160)}`;
  }
  if (info.sttNote) console.log(info.sttNote + " — falling back");
  // Fallback: the general model, no name hints (Nov 27: a hint list in this
  // prompt made it hear "we already" as "Ailytics").
  const r = await geminiFetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_STT_FALLBACK}:generateContent?key=${env.GEMINI_API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [audio, { text: STT_PROMPT }] }],
      generationConfig: { thinkingConfig: { thinkingBudget: 0 } }, // ~5x faster; no reasoning needed for STT
    }),
  });
  if (!r.ok) throw new Error(`Gemini STT ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  info.model = GEMINI_STT_FALLBACK;
  return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
}

// ---- bilingual translation of a single caption line ----
async function translateOpenAI(env, text, ctx, extraTerms, lang, pctx, model = OPENAI_MT_MODEL) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      // GPT-6 models are reasoning models: reasoning off keeps them fast (and they take no temperature).
      ...(/^gpt-6/.test(model) ? { reasoning_effort: "none" } : { temperature: 0.2 }),
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "caption", strict: true,
          schema: { type: "object", additionalProperties: false, required: ["en", "zh"],
            properties: { en: { type: "string" }, zh: { type: "string" } } },
        },
      },
      messages: [
        { role: "system", content: bilingualSystemPrompt(extraTerms, lang, pctx) },
        { role: "user", content: (ctx ? `Recent context:\n${ctx}\n\n` : "") + `Caption this line:\n${text}` },
      ],
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`OpenAI MT ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return JSON.parse((await r.json()).choices[0].message.content);
}

async function translateGemini(env, text, ctx, extraTerms, lang, pctx, model = GEMINI_MT_MODEL, quick = false) {
  // quick: another model is next in the chain, so give up sooner (2 tries x 5s) and let it take over.
  const r = await geminiFetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: bilingualSystemPrompt(extraTerms, lang, pctx) }] },
      contents: [{ parts: [{ text: (ctx ? `Recent context:\n${ctx}\n\n` : "") + `Caption this line:\n${text}` }] }],
      generationConfig: {
        temperature: 0.2, responseMimeType: "application/json",
        responseSchema: { type: "OBJECT", required: ["en", "zh"], properties: { en: { type: "STRING" }, zh: { type: "STRING" } } },
        thinkingConfig: { thinkingBudget: 0 }, // disable internal reasoning — ~5x lower latency for live captions
      },
    }),
  }, quick ? 2 : 3, quick ? 5000 : 8000);
  if (!r.ok) throw new Error(`Gemini MT ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const txt = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  return JSON.parse(txt);
}

// Translation chain per engine: first model does the work; if it errors (quota,
// timeout, outage) the next one takes over, so a cap or a bad hour never stops captions.
const MT_CHAIN = {
  gemini: ["gemini:" + GEMINI_MT_MODEL, "openai:" + OPENAI_MT_MODEL],
  openai: ["openai:" + OPENAI_MT_MODEL, "gemini:" + GEMINI_MT_MODEL],
};
async function translateChain(env, chain, text, ctx, extraTerms, lang, pctx, info) {
  let lastErr;
  for (const [i, spec] of chain.entries()) {
    const [prov, model] = spec.split(":");
    try {
      const pair = prov === "gemini"
        ? await translateGemini(env, text, ctx, extraTerms, lang, pctx, model, i < chain.length - 1)
        : await translateOpenAI(env, text, ctx, extraTerms, lang, pctx, model);
      info.mtModel = model;
      return pair;
    } catch (e) {
      lastErr = e;
      info.mtNote = (info.mtNote ? info.mtNote + " | " : "") + String(e.message || e).slice(0, 140);
      console.log("MT " + spec + " failed: " + info.mtNote);
    }
  }
  throw lastErr;
}

// Chunks are cut mid-sentence, and STT/translators mark the join with "..." / "…".
// Drop those at the line's edges; inside a line, a run of dots becomes a space.
function stripDots(s) {
  return String(s || "")
    .replace(/^[\s.…⋯]*(\.{2,}|[…⋯]+)\s*/u, "")
    .replace(/[\s,，、]*(\.{2,}|[…⋯]+)[\s.]*$/u, "")
    .replace(/\s*(\.{3,}|[…⋯]+)\s*/gu, (m, d, i, str) =>
      /[\u3400-\u9fff]/u.test(str[i - 1] || "") && /[\u3400-\u9fff]/u.test(str[i + m.length] || "") ? "，" : ", ")
    .trim();
}

// One audio chunk -> {transcript, en, zh} for the given engine.
// opts.follow(transcript) → {prompt, stage}: the stage follower (stage.js) may move
// who is on stage on this line; the translation then uses that team's script.
export async function captionChunk(env, engine, blob, bytes, mime, ctx, extraTerms, lang, pctx, opts = {}) {
  // info rides back to the Broadcaster for diagnostics: which STT model, timings, why a line was dropped.
  const info = { model: "" };
  const t0 = Date.now();
  let transcript;
  if (engine !== "gemini") transcript = await sttOpenAI(env, blob, lang, pctx, info, false, ctx);
  else if (GEMINI_HEAR_WITH_OPENAI && env.OPENAI_API_KEY) {
    try { transcript = await sttOpenAI(env, blob, lang, pctx, info, true, ctx); }
    catch (e) { info.sttNote = "openai: " + String(e.message || e).slice(0, 120); transcript = await sttGemini(env, bytes, mime, lang, pctx, info); }
  } else transcript = await sttGemini(env, bytes, mime, lang, pctx, info);
  info.sttMs = Date.now() - t0;
  transcript = stripDots(transcript);
  const drop = (why) => ({ transcript: "", en: "", zh: "", heard: transcript || "", dropped: why, info });
  // Drop phantom, filler-only and one-word lines before spending a translation call on them.
  if (!transcript) return drop("silence");
  if (looksLikeHallucination(transcript)) return drop("phantom");
  if (isFillerOnly(transcript)) return drop("filler");
  if (isScrap(transcript)) return drop("scrap");
  if (opts.follow) {
    const f = await opts.follow(transcript);
    if (f && f.prompt) { pctx = f.prompt; info.stage = f.stage; }
  }
  const fixed = fixHeard(transcript, pctx && pctx.team && pctx.team.id);
  if (fixed !== transcript) { info.heardAs = transcript; transcript = fixed; }
  const t1 = Date.now();
  const chain = opts.mt ? [opts.mt] : (MT_CHAIN[engine] || MT_CHAIN.gemini);
  const pair = await translateChain(env, chain, transcript, ctx, extraTerms, lang, pctx, info);
  info.mtMs = Date.now() - t1;
  // The translator returns empty strings when the line was only fillers.
  if (!String(pair.en || "").trim() && !String(pair.zh || "").trim()) return drop("filler");
  // Belt-and-braces: also drop if the rendered caption is a known phantom.
  if (looksLikeHallucination(pair.en) || looksLikeHallucination(pair.zh)) return drop("phantom");
  return { transcript, en: stripDots(pair.en), zh: stripDots(pair.zh), info };
}

// Text-only bilingual translate (for /api/translate testing + reuse).
export async function translateText(env, engine, text, ctx, extraTerms, lang, pctx) {
  return translateChain(env, MT_CHAIN[engine] || MT_CHAIN.gemini, text, ctx, extraTerms, lang, pctx, {});
}
