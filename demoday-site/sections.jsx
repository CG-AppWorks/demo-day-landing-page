// sections.jsx — Agenda, Album, About, Partners, Sponsors, IntroModal

function Agenda({ language }) {
  return (
    <section className="section bone" id="agenda">
      <div className="container">
        <div className="section-head">
          <div>
            <h2>{tr(language, 'Agenda.', ZH.agenda.heading)}</h2>
          </div>
        </div>
        <div className={`agenda${window.EVENT_CONFIG && window.EVENT_CONFIG.wistron === false ? ' one-col' : ''}`}>
          {AGENDA.map((s, i) =>
          <div key={i} className="slot" style={s.wide ? { gridColumn: '1/-1' } : {}}>
              <div className="t">{s.t}</div>
              <div className="title">{tr(language, s.title, (ZH.agendaTitles || [])[i])}</div>
            </div>
          )}
        </div>
      </div>
    </section>);

}
window.Agenda = Agenda;

function Album({ language }) {
  const ALBUM_URL = (window.EVENT_CONFIG || {}).albumUrl;
  return (
    <section className="section tight" id="album">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">{tr(language, 'POWERED BY ACCUPAI', ZH.album.eyebrow)}</div>
            <h2>{tr(language, 'Live photo album.', ZH.album.heading)}</h2>
            <p className="sub">{tr(language, 'Real-time event photos — view, download, and share on the spot.', ZH.album.sub)}</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <a className="btn primary" href={ALBUM_URL} target="_blank" rel="noopener" data-track="album" data-x="open">{tr(language, 'Open live album', '開啟即時相簿')} <I.arrow /></a>
          </div>
        </div>
      </div>
    </section>);
}
window.Album = Album;

function About({ language }) {
  // Follow the nav language toggle. Non-bilingual editions (e.g. SG) stay English.
  const zh = (window.EVENT_CONFIG ? window.EVENT_CONFIG.bilingual !== false : true) && language === 'zh';
  const cards = [
  {
    title: "AppWorks",
    en: "Founded in 2009, AppWorks is an accelerator built by founders, for founders — which has since expanded into a broader startup community and venture capital platform. Just as the Mobile Internet reshaped entire industries, we believe AI and blockchain are driving the next major paradigm shift. Founders lead the work of building great companies; our role is to support them from the seed stage onward with long-term guidance, capital, and a strong regional network.",
    zh: "2009 年成立，由「創業者」為「創業者」設立的加速器，以及基於加速器發展的新創社群與創投機構，致力協助下世代的創業者抓住數位革命的成長機會。正如行動網路曾引發巨大的產業變革，我們相信 AI 與區塊鏈正推動新一波關鍵的典範轉移。創業者是主角，投資人是配角；我們從種子時期開始支持團隊，陪著他們打造區域級、世界級的偉大企業。",
    link: "https://appworks.tw/",
    stats: [
    { v: "680", l: "Startups", lz: "新創", num: true },
    { v: "2,168", l: "Founders", lz: "創業者", num: true },
    { v: <span style={{ color: '#ff6b0f' }}>{zh ? "亞洲跨境" : "Pan-Asia"}</span>, l: "Region", lz: "布局" }]

  },
  {
    title: "AppWorks Accelerator",
    en: "Founded in 2010, AppWorks Accelerator selects the most promising teams every six months, helping founders go from 0 to 1 to product–market fit and scale. As of Q3 2026, the ecosystem spans 680 active startups and 2,168 founders — including 135 AI startups and 144 Web3 startups. Collectively they have raised US$ 8.2B, reached US$ 43.4B in valuation, generate US$ 19.7B in annual revenue, and created 28,592 jobs across 9 markets.",
    zh: "2010 年成立，每半年遴選最具潛力的團隊，協助創業者從 0 到 1 找到產品與市場的契合點，並在成長階段建立可持續且可擴張的商業模式。截至 2026 年第三季，生態系共有 680 家活躍新創、2,168 位創業者，包含 135 家 AI 新創與 144 家 Web3 新創；合計募得 82 億美元，總市值 434 億美元，年營收 197 億美元，提供 28,592 個工作機會，橫跨台灣、印尼、新加坡、馬來西亞、越南、菲律賓、韓國、日本與香港等九大市場。",
    link: "https://appworks.tw/accelerator/",
    stats: [
    { v: "US$ 8.2B", vz: ["82", "億美元"], l: "Total Raised", lz: "總募資", num: true },
    { v: "US$ 43.4B", vz: ["434", "億美元"], l: "Total Valuation", lz: "總市值", num: true },
    { v: "28,592", l: "Jobs Created", lz: "工作機會", num: true }]

  },
  {
    title: "AppWorks Funds",
    en: "AppWorks manages four venture capital funds totaling US$ 386M. We invest from Seed to Series C, funding 20–30 deals a year, now with 130+ portfolio names — Lalamove, Dapper Labs / Flow, Animoca Brands, 91APP, Figment, Carousell, ShopBack, 17LIVE, KKday — and have produced 6 IPOs, 9 IEOs, 1 hectocorn, 2 decacorns, 5 unicorns and 4 centaurs.",
    zh: "管理四支創投基金，總募集金額 3.86 億美元。通常投資種子輪至 C 輪，每年進行 20–30 個投資案，至今已投資超過 130 家新創，如 Lalamove、Dapper Labs / Flow、Animoca Brands、91APP、Figment、Carousell、ShopBack、17LIVE、KKday；並已有 6 個 IPO、9 個 IEO，以及 1 隻百角獸、2 隻十角獸、5 隻獨角獸與 4 隻 Centaur。",
    link: "https://appworks.tw/investments/",
    stats: [
    { v: "US$ 386M", vz: ["3.86", "億美元"], l: "AUM", lz: "管理資產", num: true },
    { v: <span style={{ color: '#ff6b0f' }}>6 / 5</span>, l: "IPOs · Unicorns", lz: "IPO · 獨角獸" },
    { v: "130+", l: "Portfolio", lz: "投資新創", num: true }]

  },
  {
    title: "Aiworks",
    en: "Aiworks supports enterprises in advancing AI and automation transformation through consulting and workforce training — from foundational literacy to practical implementation. It has helped Taiwan Mobile, SinoPac, Nanshan Life, Hotai Insurance, and Hanlin Publishing build AI capabilities. As an OpenAI Service Partner, Aiworks has empowered 200+ enterprises and 20,000+ professionals across telecom, finance, retail, publishing, and technology.",
    zh: "專注協助企業推動 AI 與自動化升級，以顧問服務與人才培訓為核心，從素養啟蒙到應用落地。曾協助台灣大哥大、永豐金控、南山人壽、和泰產險、翰林出版等企業建立 AI 與自動化能力；現為 OpenAI 台灣官方合作服務夥伴，截至目前已與超過 200 家企業合作，累計培訓逾 20,000 位學員，服務橫跨電信、金融、零售、出版與科技產業。",
    link: "https://aiworks.tw/",
    stats: [
    { v: "200+", l: "Enterprises", lz: "合作企業", num: true },
    { v: "20,000+", l: "Trained", lz: "培訓學員", num: true },
    { v: <span style={{ color: '#ff6b0f' }}>OpenAI</span>, l: "Partner", lz: "合作夥伴" }]

  }];


  return (
    <section className="section" id="about">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">{zh ? '創立於 2009 年' : 'SINCE 2009'}</div>
            <h2>{zh ? '關於 AppWorks。' : 'About AppWorks.'}</h2>
            <p className="sub">{zh ? '加速器、社群與創投，由創業者，為創業者打造。' : 'An accelerator, a community, and venture capital — built by founders, for founders.'}</p>
          </div>
        </div>
        <div className="about-grid">
          {cards.map((c, i) =>
          <div key={i} className="about-card">
              <h3>{c.title}<span className="dot">.</span></h3>
              <p className={zh ? 'zh' : ''}>{zh ? c.zh : c.en}</p>
              <div className="stats-inline">
                {c.stats.map((s, j) =>
              <div key={j} className="stat">
                    <div className="v">{zh && s.vz ? <><span className="num">{s.vz[0]}</span><span className="unit">{s.vz[1]}</span></> : s.num ? <span className="num">{s.v}</span> : s.v}</div>
                    <div className="l">{zh && s.lz ? s.lz : s.l}</div>
                  </div>
              )}
              </div>
              <a className="btn outline sm arrow" href={c.link} target="_blank" rel="noopener" data-track="about_link" data-x={c.title}>
                {zh ? '更多資訊' : 'More information'} <I.arrow />
              </a>
            </div>
          )}
        </div>
      </div>
    </section>);

}
window.About = About;

function Partners({ favorites = [], onFav = () => {}, onIntro = () => {}, onOpenLive = () => {}, density = 'comfy', accentIntensity = 'balanced', language }) {
  const CFG = window.EVENT_CONFIG || {};
  const waTeams = (window.TEAMS || []).filter((t) => t.batch === CFG.wistronBatch);
  const donationTeams = CFG.donationBatch ? (window.TEAMS || []).filter((t) => t.batch === CFG.donationBatch) : [];
  const card = (t) =>
    <window.TeamCard key={t.id} team={t}
      density={density}
      favorited={favorites.includes(t.id)}
      onFav={onFav} onIntro={onIntro} onOpenLive={onOpenLive}
      accentLive={accentIntensity !== 'restrained'}
      liveTeamId={null} language={language} />;
  const zh = (window.EVENT_CONFIG ? window.EVENT_CONFIG.bilingual !== false : true) && language === 'zh';
  return (
    <section className="section bone" id="partners">
      <div className="container">
        <div className="section-head">
          <div>
            <h2>{CFG.wistronLabel}.</h2>
          </div>
        </div>
        <div className="about-grid">
          <div className="about-card">
            <h3>Wistron<span className="dot">.</span></h3>
            <p className={zh ? 'zh' : ''}>{tr(language,
              "Wistron is one of the world's leading manufacturers in the ICT industry. In recent years it has invested in R&D, technology innovation, and diversified product development, integrating hardware devices, software services, and cloud data systems into technical-service platforms and solutions — building new technology supply chains and innovation platforms, and expanding into new fields such as education, enterprise services, IoT, and healthcare. Building toward a sustainable, long-term business, Wistron pursues forward-looking strategic investments and technology partners, and in recent years has already invested over NT$14 billion across more than 60 companies.",
              "緯創資通集團身為全球 ICT 產業領導廠商之一，正積極佈局未來、邁向永續。憑藉堅強的研發及技術創新能力，以及多元化產品發展，將硬體設備結合軟體服務、雲端數據系統，提供技術服務與解決方案，建立新技術產業鏈以及創新平台，大力將事業擴展至教育、企業服務、物聯網及醫療等新領域。緯創邁向永續的關鍵作法之一，就是採取積極的前瞻性投資，引進策略技術夥伴，投資並攜手新創團隊；近幾年已投入超過新台幣 140 億元、橫跨超過 60 家投資甚或長期經營的案例。")}</p>
            <div className="stats-inline">
              <div className="stat"><div className="v"><span className="num">NT$14B+</span></div><div className="l">{tr(language, 'Invested', '累計投資')}</div></div>
              <div className="stat"><div className="v"><span className="num">60+</span></div><div className="l">{tr(language, 'Companies', '投資案例')}</div></div>
              <div className="stat"><div className="v"><span style={{ color: '#ff6b0f' }}>ICT</span></div><div className="l">{tr(language, 'Global leader', '全球領導廠商')}</div></div>
            </div>
            <a className="btn outline sm arrow" href="https://www.wistron.com/" target="_blank" rel="noopener" data-track="wistron_link" data-x="wistron">{tr(language, 'More information', '更多資訊')} <I.arrow /></a>
          </div>
          <div className="about-card">
            <h3>Wistron Accelerator<span className="dot">.</span></h3>
            <p className={zh ? 'zh' : ''}>{tr(language,
              "To broaden and deepen its collaboration with startups, Wistron set up its corporate venture capital office (CVC) in 2021 and launched the Wistron Accelerator together with AppWorks — a leading launchpad for bold and ambitious entrepreneurs targeting Greater Southeast Asia (GSEA). Through strategic investment and partnership, it actively builds Wistron's growth engines for the future. The program is operated by AppWorks, runs twice a year, and recruits a limited cohort of 7 startups per batch.",
              "為了擴大與新創合作的廣度與深度，緯創在 2021 年成立企業投資辦公室 (CVC)，並與大東南亞領先的新創加速器 AppWorks 合作啟動 Wistron Accelerator 緯創垂直加速器，透過策略投資與結盟，積極佈局未來的成長引擎；由 AppWorks 提供營運等核心業務，並以每年舉辦兩屆、限額招募 7 家新創來進行。")}</p>
            <div className="stats-inline">
              <div className="stat"><div className="v"><span className="num">{CFG.wistronPrograms}</span></div><div className="l">{tr(language, 'Programs', ZH.partners.programs)}</div></div>
              <div className="stat"><div className="v"><span className="num">7</span></div><div className="l">{tr(language, 'Per batch', '每屆名額')}</div></div>
              <div className="stat"><div className="v"><span className="num">{waTeams.length}</span></div><div className="l">{tr(language, 'Teams pitching today', ZH.partners.pitching)}</div></div>
            </div>
            <a className="btn outline sm arrow" href="https://appworks.tw/wistron/" target="_blank" rel="noopener" data-track="wistron_link" data-x="wistron-accelerator">{tr(language, 'More information', '更多資訊')} <I.arrow /></a>
          </div>
        </div>
        {waTeams.length > 0 && window.TeamCard &&
        <div className={`teams ${density}`} style={{ marginTop: 24 }}>
          {waTeams.map(card)}
        </div>
        }
        {/* Computing Power Donation recipients: share results in the Wistron segment */}
        {donationTeams.length > 0 && window.TeamCard &&
        <div className="donation-block">
            <h3>{tr(language, CFG.donationLabel, CFG.donationLabelZh)}<span className="dot">{zh ? '。' : '.'}</span></h3>
            <p className={`sub${zh ? ' zh' : ''}`}>{tr(language, CFG.donationIntro, CFG.donationIntroZh)}</p>
            <div className={`teams ${density}`}>
              {donationTeams.map(card)}
            </div>
          </div>
        }
      </div>
    </section>);
}
window.Partners = Partners;

function Sponsors({ language }) {
  // Demo Day sponsors — logo lockups from EVENT_CONFIG.sponsors ({ name, src, h }),
  // so each edition can list its own (SG adds Stripe).
  const sponsors = (window.EVENT_CONFIG || {}).sponsors || [];
  if (!sponsors.length) return null;
  const layout = { 2: 'two', 3: 'three', 4: 'four' }[sponsors.length] || '';

  return (
    <section className="section tight" id="sponsors">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">{tr(language, 'Thank you to our sponsors & partners', ZH.sponsors.eyebrow)}</div>
            <h2>{tr(language, 'Demo Day sponsors.', ZH.sponsors.heading)}</h2>
          </div>
        </div>
        <div className={`sponsors ${layout}`}>
          {sponsors.map((s, i) =>
          <div key={i} className="sp">
              <img src={s.src} alt={s.name} style={{ height: s.h + 'px', width: 'auto' }} />
            </div>
          )}
        </div>
      </div>
    </section>);

}
window.Sponsors = Sponsors;

/* ─── Event partners (attendee perks + promo codes, from the deck) ─── */
function EventPartners({ language }) {
  // Perks come from EVENT_PARTNERS in the data file; [en, zh] pairs.
  // Renders nothing until that edition's perks are confirmed.
  const list = window.EVENT_PARTNERS || [];
  if (!list.length) return null;
  const partners = list.map((p) => ({ ...p, note: Array.isArray(p.note) ? tr(language, p.note[0], p.note[1]) : p.note, offers: p.offers.map((o) => ({
    perk: tr(language, o.perk[0], o.perk[1]), code: o.code, valid: tr(language, o.valid[0], o.valid[1]) })) }));
  return (
    <section className="section tight" id="event-partners">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">{tr(language, 'Perks for attendees', '與會者專屬優惠')}</div>
            <h2>{tr(language, 'Event partners.', '活動夥伴。')}</h2>
          </div>
        </div>
        <div className="ep-grid">
          {partners.map((p, i) =>
          <div key={i} className={`ep-card ${p.width || ''}`}>
            <div className="ep-name">{p.logo ? <img className="ep-logo" src={p.logo} alt={p.name}/> : <span>{p.name}</span>}{p.note && <span className="ep-batch">{p.note}</span>}</div>
            {p.offers.map((o, j) =>
            <div key={j} className="ep-offer">
              <div className="ep-perk">{o.perk}</div>
              <div className="ep-meta"><span className="ep-code-label">{tr(language, 'Promo code', '優惠碼')}</span><code className="ep-code">{o.code}</code>{o.valid && <span className="ep-valid">{o.valid}</span>}</div>
            </div>
            )}
          </div>
          )}
        </div>
      </div>
    </section>);

}
window.EventPartners = EventPartners;

function BoothMap({ language }) {
  // Venue layout comes from BOOTH_MAP in the data file ([name, team id] per
  // booth); renders nothing until the floor plan is set.
  const BM = window.BOOTH_MAP;
  if (!BM) return null;
  const CFG = window.EVENT_CONFIG || {};
  const { left, right, bottom } = BM;
  // Tap a booth -> scroll to that team's card and flash it.
  const jump = (id) => {
    const card = document.getElementById('team-' + id);
    const target = card || document.getElementById('teams');
    if (!target) return;
    const y = target.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo({ top: y, behavior: 'smooth' });
    if (card) { card.classList.add('card-flash'); setTimeout(() => card.classList.remove('card-flash'), 1500); }
  };
  const booth = ([n, id], cls) => <button key={id} type="button" className={`bm-booth ${cls}`} onClick={() => jump(id)} data-track="booth" data-team={id}>{n}</button>;
  return (
    <section className="section tight" id="booth-map">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="eyebrow">{tr(language, 'At the venue', '活動現場')}</div>
            <h2>{tr(language, 'Booth map.', '攤位地圖。')}</h2>
            <p className="sub">{tr(language, 'Find each team during the open-floor networking.', '交流時間在這裡找到各團隊。')}</p>
          </div>
        </div>
        <div className="bm-scroll">
          <div className="bm-venue">
            <div className="bm-stage">{tr(language, 'Stage', '舞台')}</div>
            <div className="bm-mid">
              <div className="bm-col">{left.map((n) => booth(n, 'wa'))}</div>
              <div className="bm-col">{right.map((n) => booth(n, 'aw'))}</div>
            </div>
            <div className="bm-bottom">{bottom.map((n) => booth(n, 'aw'))}</div>
          </div>
        </div>
        <div className="bm-legend">
          <span><i className="bm-dot aw" />{CFG.batchLabel}</span>
          <span><i className="bm-dot wa" />{tr(language, CFG.wistronLabel, CFG.wistronLabelZh)}</span>
        </div>
      </div>
    </section>);
}
window.BoothMap = BoothMap;

/* ─── Intro modal ─── */
function IntroModal({ team, onClose }) {
  const [copied, setCopied] = useState(false);
  if (!team) return null;

  const subject = `[AppWorks Demo Day] Intro request — ${team.name}`;
  const body =
  `Hi ${team.name} team,

I'm connecting after attending ${window.EVENT_CONFIG && window.EVENT_CONFIG.eventName} in ${window.EVENT_CONFIG && window.EVENT_CONFIG.city || 'Taipei'}. Your pitch — "${team.pitch}" — resonated with us, and we'd love to explore working together.

A quick note about us:
• Name / Role:
• Organisation:
• Focus area / Why we're reaching out:

Could we set up a 30-minute chat in the next two weeks?

Best,
(via AppWorks Demo Day)`;

  const mailto = `mailto:${team.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const copy = () => {
    navigator.clipboard?.writeText(`To: ${team.email}\nSubject: ${subject}\n\n${body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="modal-back" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="head">
          <h3>Connect with <span className="accent">{team.name}</span></h3>
          <button className="close" onClick={onClose} aria-label="Close" data-track="contact_close" data-team={team.id}>×</button>
        </div>
        <div className="body">
          <div>
            <label>To</label>
            <div className="field">{team.email}</div>
          </div>
          <div>
            <label>Subject</label>
            <div className="field">{subject}</div>
          </div>
          <div>
            <label>Message</label>
            <div className="field">{body}</div>
          </div>
        </div>
        <div className="foot">
          <span className="hint">Opens your default email client, pre-filled.</span>
          <button className="btn outline sm" onClick={copy} data-track="contact_copy" data-team={team.id}>{copied ? 'Copied ✓' : 'Copy to clipboard'}</button>
          <a className="btn primary sm" href={mailto} data-track="contact_email" data-team={team.id}>Open email <I.send /></a>
        </div>
      </div>
    </div>);

}
window.IntroModal = IntroModal;