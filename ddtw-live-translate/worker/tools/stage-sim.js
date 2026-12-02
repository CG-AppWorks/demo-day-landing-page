// stage-sim.js — replay a whole show through the stage follower (src/stage.js).
// Run in a page that has the saved caption context (Backstage origin):
//   const S = loadStage(stageJsText);  runStageSim(S, ctx, seed)
// Lines are cut from each team's saved script like the Broadcaster cuts speech
// (10–28 Chinese characters or 8–18 English words), ~12% of the characters are
// swapped for random ones (mishearing), and keynote / host banter lines are mixed
// in. Teams without a saved script get host intros + generic pitch lines.
// Reports, per team: lines until the captions follow it, and any wrong switch.

function loadStage(src) {
  const body = src.replace(/^export\s+/gm, "");
  return new Function(body + "\nreturn { STAGE_TEAMS, buildStageIndex, stageStep, fixHeard, scoreLine };")();
}

function runStageSim(S, ctx, seed = 1, opts = {}) {
  let r = seed >>> 0;
  const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
  const POOL = "的一是不了人我在有他這中大來上國個到說們為子和你地出道也時年得就那要下以生會自著去之過家學對可她裡後小麼心多天而能好都然沒日於起還發成事只作當想看文無開手十用主行方又如前所本見經頭面公同三已老從動兩長知民樣現分將外但身些與高意進把法此實回二理美點月明其種聲全工己話兒者向情部正名定女問力機給等幾很業最間新什打便位因重被走電四第門相次東政海口使教西再平真聽世氣信北少關並內加化由卻代軍產入先山五太水萬市眼體別處總才場師書比住員九笑性通目華報立馬命張活難神數件安表原車白應路期叫死常提感金何更反合放做系計或司利受光王果親界及今京務制解各任至清物台象記邊共風戰接它許八特覺望直服林題建南度統色字請交愛讓認算論百吃義科怎元社術結六功指思非流每青管夫連遠資隊跟帶花快條院變聯言權往展該領傳近留紅治決周保達辦運武半候七必城父強步完深區即求品士轉量空眾技輕程告江語英基派滿式李息寫識極令黃德收臉錢倒未持取設始版雙歷越史商千片容研像找友孩站廣改議形委早房音火際則首單據導影失拿網香似專石若兵弟誰校讀志飛觀爭究包組造落視濟喜離壞";
  const garble = (s) => s.replace(/[㐀-鿿]/g, (c) => (rnd() < (opts.err ?? 0.12) ? POOL[Math.floor(rnd() * POOL.length)] : c))
    .replace(/\b[a-zA-Z]{3,}\b/g, (w) => (rnd() < (opts.err ?? 0.12) * 0.7 ? ["the", "a", "and", "uh", "so"][Math.floor(rnd() * 5)] : w));
  // Cut text into caption-sized lines.
  function cut(text) {
    const out = [];
    const parts = String(text).replace(/\[[^\]\n]*\]/g, "\n").split(/(?<=[。！？!?；;])|\n+/).map((x) => x.trim()).filter(Boolean);
    let buf = "";
    const size = (s) => (s.match(/[㐀-鿿]/g) || []).length + (s.match(/[A-Za-z0-9]+/g) || []).length * 1.6;
    const target = () => 14 + rnd() * 18;
    let tgt = target();
    for (const p of parts) {
      buf = buf ? buf + " " + p : p;
      while (size(buf) > tgt + 10) { // long sentence: split mid-way like the 6.5 s limit
        const cutAt = Math.max(6, Math.floor(buf.length * (tgt / size(buf))));
        out.push(buf.slice(0, cutAt)); buf = buf.slice(cutAt).trim(); tgt = target();
      }
      if (size(buf) >= tgt) { out.push(buf); buf = ""; tgt = target(); }
    }
    if (buf) out.push(buf);
    return out;
  }
  const KEYNOTE = [
    "各位貴賓午安，歡迎來到 AppWorks Demo Day，今天現場來了超過四百位貴賓。",
    "過去一年 AI 的發展速度超乎所有人的想像，台灣在這波浪潮裡扮演非常關鍵的角色。",
    "從半導體到伺服器，全世界的 AI 基礎建設都離不開台灣的供應鏈。",
    "We believe the next decade belongs to founders who can compile the uncompilable.",
    "這一屆我們特別關注製造業 AI、後量子密碼還有國防科技。",
    "Southeast Asia and Korea are now some of the most exciting markets for AI startups.",
    "我們也非常感謝緯創長期以來的支持，讓更多新創有機會接觸到真正的產業場域。",
    "今天上台的創辦人來自台灣、新加坡、馬來西亞、韓國、香港和美國。",
    "Every founder you will see today has spent the last six months building with real customers.",
    "等一下 Demo 結束之後，大家可以到攤位和創辦人直接交流。",
    "好，那我們就不多說，把舞台交給今天的主持人。",
    "謝謝大家，我們再給剛剛的創辦人一次掌聲！",
    "這邊提醒一下，等一下的攤位在五樓，Networking 會一路到四點半。",
    "接下來換緯創的主持人 Oscar 為大家介紹緯創加速器的團隊。",
  ];
  const GENERIC_PITCH = [
    "我們的客戶包含好幾家上市公司，導入之後效率提升了三成以上。",
    "Our platform connects cameras, sensors and machines into one system that can act in real time.",
    "現在很多工廠還是靠人工巡檢，問題往往發現得太晚。",
    "We are raising our seed round to expand into Japan and Southeast Asia.",
    "我們的團隊來自台大、清大和工研院，有十年以上的產業經驗。",
    "This year we have grown revenue three times and signed our first enterprise customers.",
  ];
  const NO_SCRIPT_INTRO = {
    roven: ["接下來這個團隊把場域裡的攝影機和感測器串成實體 AI，歡迎好友電 ROVEN 的 Sunny！", "Hi everyone, I'm Sunny from ROVEN by Sonice."],
    zig: ["下一組團隊用 AI 和數位孿生幫企業轉型，歡迎 ZiG 的 Frank！", "Hello, I'm Frank, CMO of ZiG."],
    siliconmind: ["接下來是算力捐贈計畫的團隊，歡迎 SiliconMind 的執行長！", "大家好，我們是 SiliconMind，為 IC 設計公司打造私有 AI。"],
    dentscape: ["最後一組團隊來自牙科領域，歡迎 Dentscape 的 Bill！", "Hi, I'm Bill, co-founder of Dentscape."],
  };
  // Build the show: [{line, expect}] ; expect = team that should be followed ("" = keep whatever).
  const show = [];
  KEYNOTE.slice(0, 11).forEach((l) => show.push({ line: garble(l), expect: null, seg: "keynote" }));
  const showTeams = opts.showOrder ? opts.showOrder.map((id) => S.STAGE_TEAMS.find((t) => t.id === id)) : S.STAGE_TEAMS;
  for (const t of showTeams) {
    if (t.id === "hanomi") KEYNOTE.slice(11).forEach((l) => show.push({ line: garble(l), expect: null, seg: "handoff" }));
    const e = ctx.teams[t.id];
    if (e && e.script) {
      const spoken = e.script.replace(/\n\[Slides on screen[\s\S]*$/, "");
      const lines = cut(spoken).slice(0, opts.maxLines || 40);
      lines.forEach((l) => show.push({ line: garble(opts.adlib && rnd() < opts.adlib ? GENERIC_PITCH[Math.floor(rnd() * GENERIC_PITCH.length)] : l), expect: t.id, seg: t.id }));
    } else {
      const intro = NO_SCRIPT_INTRO[t.id] || [];
      show.push({ line: garble(intro[0] || ""), expect: t.id, seg: t.id });
      GENERIC_PITCH.slice(0, 3).forEach((l) => show.push({ line: garble(l), expect: t.id, seg: t.id }));
      if (intro[1]) show.push({ line: garble(intro[1]), expect: t.id, seg: t.id });
      GENERIC_PITCH.slice(3).forEach((l) => show.push({ line: garble(l), expect: t.id, seg: t.id }));
    }
    KEYNOTE.slice(11, 12).forEach((l) => show.push({ line: garble(l), expect: null, seg: t.id + ":applause" }));
  }
  const ix = S.buildStageIndex(ctx.teams);
  let st = { team: "", pending: "", pendingN: 0 };
  const per = {}, wrong = [];
  show.forEach((x, i) => {
    const o = S.stageStep(ix, st, x.line);
    st = { team: o.team, pending: o.pending, pendingN: o.pendingN };
    const seg = per[x.seg] || (per[x.seg] = { n: 0, firstOk: -1, wrongAfter: 0 });
    seg.n++;
    if (x.expect) {
      if (st.team === x.expect && seg.firstOk < 0) seg.firstOk = seg.n;
      if (seg.firstOk >= 0 && st.team !== x.expect) seg.wrongAfter++;
    }
    if (o.switched && x.expect && o.team !== x.expect) wrong.push(`${x.seg}#${seg.n} → ${o.team} (${o.why}, ${o.sBest} vs ${o.sCur}) «${x.line.slice(0, 30)}»`);
    if (o.switched && !x.expect && !String(x.seg).endsWith(":applause")) wrong.push(`${x.seg}#${seg.n} → ${o.team} (${o.why}, ${o.sBest}) «${x.line.slice(0, 30)}»`);
  });
  const teams = showTeams.map((t) => { const p = per[t.id] || {}; return `${t.id}:${p.firstOk < 0 ? "MISS" : p.firstOk}/${p.n}${p.wrongAfter ? " flip" + p.wrongAfter : ""}`; });
  return { lines: show.length, teams: teams.join(" "), wrong };
}
