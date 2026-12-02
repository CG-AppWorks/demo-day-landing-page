// stage.js — follow who is on stage from what is being said, so captions use the
// right team's script without anyone pressing "Use for captions now" in Backstage
// (Dec 3 2026: Cg has no hands free to switch teams during the show).
//
// Each caption line is scored against every team's saved script: shared phrases
// count by how rare they are across teams, so "掌聲歡迎" counts for nothing and
// "加工廠一顆水晶球" counts a lot. A team's own names add a bonus. The run order
// decides how much evidence a switch needs: the next two teams on the programme
// switch on one good line, any other team needs two lines in a row (or one very
// strong one). Lines that match nothing well (keynote, banter) leave it alone.
// Pure functions; CaptionHub keeps the state.

// Run order = Backstage stageOrder(): AW#33 1–19, Wistron #11 1–4, CPD 1–2.
//   names: spellings that identify the team (en or zh). Latin names ≤ 4 letters
//          must match as whole words; longer ones ignore spaces ("Way Do Soft").
//   zh:    Chinese names said on stage; go first in the STT keyword list.
//   label: fallback when no script is saved for the team.
//   heard: transcript fixes applied while this team is on stage (STT mishearings).
//   mute:  STT keywords left out while this team is on stage (they pull the
//          hearing towards the wrong word).
export const STAGE_TEAMS = [
  { id: "ailytics", names: ["Ailytics", "Prateek"] },
  { id: "mimin", names: ["Mimin", "Joseph Simbar"] },
  { id: "alpenglow", names: ["Alpenglow", "Alpen Glow"] },
  { id: "dataraai", names: ["DataraAI", "Datara", "張育林"] },
  { id: "ofek", names: ["Ofek", "Dario"] },
  { id: "vernus", names: ["Vernus"] },
  { id: "huemankind", names: ["huemankind"] },
  { id: "morphusai", names: ["MorphusAI", "Morphus"] },
  { id: "federation", names: ["Federation", "Gahee"] },
  { id: "alphaswift", names: ["Alphaswift", "Alpha Swift", "Shian"] },
  { id: "teamsync", names: ["ShuChen", "TeamSync", "數辰", "高辰晞"], zh: ["數辰創藝科技", "數辰", "高辰晞"],
    heard: [[/樹辰|舒晨|書辰|舒辰|樹晨|數晨|書晨/g, "數辰"]] },
  { id: "netellus", names: ["Netellus", "Net Tellus"] },
  { id: "tynapse", names: ["Tynapse"] },
  { id: "remited", names: ["REmited", "Harini", "Carty"] },
  { id: "qinvicta", names: ["Qinvicta", "Quin Victa", "陳君明"] },
  { id: "pqstation", names: ["PQStation", "PQ Station", "Arryaan"] },
  { id: "blocktrend", names: ["Blocktrend", "Block Trend", "區塊勢", "許明恩"], zh: ["區塊勢", "許明恩"] },
  { id: "coinpilot", names: ["Midas", "Coinpilot", "Peter Hui"] },
  { id: "ennovation", names: ["Ennovation", "Adeline", "MyoPREVA", "秒視雅"] },
  { id: "hanomi", names: ["Hanomi", "Marco Mascolo"] },
  { id: "roven", names: ["ROVEN", "Sonice", "好友電"], zh: ["好友電"],
    label: "ROVEN — Sunny Chen, General Manager · Spatial memory for the physical world · by Sonice (好友電)" },
  { id: "waydosoft", names: ["WayDoSoft", "Way Do Soft", "偉鐸", "林子堯"], zh: ["偉鐸資訊", "林子堯"],
    // Dec 2 dry run: STT wrote 偉鐸 as 緯創 (the co-host!). Only before 資訊, so
    // Oscar's "緯創加速器" stays intact even while WayDoSoft is on stage.
    heard: [[/(?:緯創|緯多|維多|偉多|為多|威多|唯多|偉朵|緯鐸|維鐸|威鐸|衛多|偉創|維創)(?=\s*資訊)/g, "偉鐸"],
            [/林子(?:瑤|遙|姚|耀|搖|窈)/g, "林子堯"]],
    mute: ["緯創", "Wistron", "Wistron Accelerator"] },
  { id: "zig", names: ["ZiG", "Zignet"],
    label: "ZiG — Frank Chang, CMO · AI + digital twins for enterprise transformation" },
  { id: "siliconmind", names: ["SiliconMind", "Silicon Mind", "Mu-Chi Chen"],
    label: "SiliconMind — Mu-Chi Chen, Co-founder & CEO · Private, on-premise AI for chip design" },
  { id: "dentscape", names: ["Dentscape", "Dent Scape", "Bill Chou"],
    label: "Dentscape — Bill Chou, Co-founder & CEO · AI crown design for dental labs" },
];
const BY_ID = Object.fromEntries(STAGE_TEAMS.map((t) => [t.id, t]));
export const stageTeam = (id) => BY_ID[id] || null;

// Tuning (Dec 3 simulation on the saved scripts; see tools/stage-sim.mjs).
const NAME_BONUS = 5;    // per distinct name heard (max 2)
const T_NEAR = 6;        // next two teams in the run order: one line this strong switches
const T_FAR = 9;         // any other team: two lines in a row this strong…
const T_STRONG = 20;     // …or one line this strong
const BEAT = 1.6;        // and the winner must beat the current team by this factor (+2)
const NEAR_BOOST = 1.3;  // ranking boost for the next two teams

const CJK = /[㐀-鿿]/;
function feats(text) {
  const s = String(text || "").toLowerCase();
  const out = new Set();
  for (const run of s.match(/[㐀-鿿]+/g) || []) for (let i = 0; i + 1 < run.length; i++) out.add(run.slice(i, i + 2));
  const words = s.match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/g) || [];
  for (let i = 0; i < words.length; i++) {
    if (words[i].length >= 4) out.add(words[i]);
    if (i + 1 < words.length) out.add(words[i] + " " + words[i + 1]);
  }
  return out;
}
const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9㐀-鿿]/g, "");
function nameMatchers(t) {
  return (t.names || []).map((n) => {
    if (CJK.test(n)) return (line) => line.replace(/\s+/g, "").includes(n);
    const q = squash(n);
    if (q.length <= 4) { const re = new RegExp("\\b" + n.replace(/[^A-Za-z0-9]/g, "") + "\\b", "i"); return (line) => re.test(line); }
    return (_, sq) => sq.includes(q);
  });
}

// teamsCtx: CaptionHub's saved entries {id: {label, script}}.
export function buildStageIndex(teamsCtx) {
  const teams = STAGE_TEAMS.map((t, pos) => {
    const e = (teamsCtx && teamsCtx[t.id]) || null;
    const label = (e && e.label) || t.label || t.id;
    // The "[Slides on screen …]" block is never spoken: leave it out of the fingerprint.
    const script = String((e && e.script) || "").replace(/\n\[Slides on screen[\s\S]*$/, "");
    return { id: t.id, pos, label, f: feats(script + "\n" + label + "\n" + (t.names || []).join(" ")), match: nameMatchers(t) };
  });
  const df = new Map();
  for (const t of teams) for (const g of t.f) df.set(g, (df.get(g) || 0) + 1);
  const N = teams.length;
  // Phrases shared by more than a quarter of the teams carry no weight.
  const floor = Math.log((N + 1) / (N / 4 + 0.5));
  const w = (g) => { const d = df.get(g) || 0; return d ? Math.max(0, Math.log((N + 1) / (d + 0.5)) - floor) : 0; };
  return { teams, byId: Object.fromEntries(teams.map((t) => [t.id, t])), w };
}

export function scoreLine(ix, line) {
  const g = [...feats(line)];
  const sq = squash(line);
  const scores = {};
  for (const t of ix.teams) {
    let s = 0;
    for (const x of g) if (t.f.has(x)) s += ix.w(x);
    let hits = 0;
    for (const m of t.match) if (m(line, sq)) hits++;
    scores[t.id] = s + NAME_BONUS * Math.min(hits, 2);
  }
  return scores;
}

// state: {team, pending, pendingN}. Returns the new state plus why.
export function stageStep(ix, state, line) {
  const cur = state.team && ix.byId[state.team] ? state.team : "";
  const curPos = cur ? ix.byId[cur].pos : -1;
  const near = new Set([ix.teams[curPos + 1], ix.teams[curPos + 2]].filter(Boolean).map((t) => t.id));
  const scores = scoreLine(ix, line);
  let best = "", rank = 0;
  for (const t of ix.teams) {
    const r = scores[t.id] * (near.has(t.id) ? NEAR_BOOST : 1);
    if (r > rank) { rank = r; best = t.id; }
  }
  const sBest = scores[best] || 0, sCur = cur ? scores[cur] : 0;
  const out = { team: cur, pending: "", pendingN: 0, switched: false, from: cur, best, sBest: +sBest.toFixed(1), sCur: +sCur.toFixed(1) };
  if (!best || best === cur) return out;
  const beats = sBest >= BEAT * sCur + 2;
  if (near.has(best) && sBest >= T_NEAR && beats) return { ...out, team: best, switched: true, why: "next in order" };
  if (sBest >= T_STRONG && beats) return { ...out, team: best, switched: true, why: "strong match" };
  if (sBest >= T_FAR && beats) {
    const n = state.pending === best ? (state.pendingN || 0) + 1 : 1;
    if (n >= 2) return { ...out, team: best, switched: true, why: "two lines in a row" };
    return { ...out, pending: best, pendingN: n };
  }
  return out;
}

// Transcript fixes for the team on stage (see `heard` above).
export function fixHeard(text, teamId) {
  const t = BY_ID[teamId];
  if (!t || !t.heard || !text) return text;
  let s = text;
  for (const [re, to] of t.heard) s = s.replace(re, to);
  return s;
}
