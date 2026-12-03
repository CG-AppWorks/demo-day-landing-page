// analytics.js — anonymous page-view + click counts for the Demo Day pages.
// Events go to the StatsHub on the captions Worker (EVENT_CONFIG.analytics);
// read them at <worker>/stats with the admin token.
//
// No cookies and no personal data: one random visitor id in localStorage.
// Clicks are picked up from any element carrying data-track="<event>"
// (+ data-team="<team id>", data-x="<detail>"); every other button or link counts as
// "click"; code can also call window.ddTrack().
// Staff devices opt out by opening the page once with ?notrack=1 (undo: ?notrack=0).
// On localhost the beacons go to a local `wrangler dev` (:8787), never production.
(function () {
  var CFG = window.EVENT_CONFIG || {};
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var base = local ? 'http://localhost:8787' : CFG.analytics;
  var q = new URLSearchParams(location.search);

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; }
  if (q.has('notrack')) store('dd.notrack', q.get('notrack') === '0' ? '' : '1');
  var off = !base || store('dd.notrack') === '1';

  var vid = store('dd.vid');
  if (!vid || !/^[a-z0-9]{8,40}$/.test(vid)) {
    vid = Math.random().toString(36).slice(2) + Date.now().toString(36);
    store('dd.vid', vid);
  }

  // Traffic source: tagged link first, else the referring site.
  var ref = '';
  try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) {}
  if (ref === location.hostname) ref = '';
  // Kept for the browser session, so a reload or in-page jump keeps the original source.
  var src = q.get('utm_source') || q.get('ref') || ref;
  try { if (src) sessionStorage.setItem('dd.src', src); else src = sessionStorage.getItem('dd.src'); } catch (e) {}
  src = src || 'direct';

  function clean(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').slice(0, 40); }

  function track(e, team, x) {
    if (off) return;
    var body = JSON.stringify({ ed: CFG.edition, e: e, t: team || '', x: clean(x), v: vid, src: clean(src) });
    var url = base + '/api/track';
    try {
      // text/plain keeps it a "simple" request (no CORS preflight) and survives mailto/outbound navigation.
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return;
      fetch(url, { method: 'POST', body: body, keepalive: true, mode: 'no-cors' });
    } catch (err) {}
  }
  window.ddTrack = track;

  // Every button and link is counted (Dec 3 2026). Elements with data-track keep their
  // own event name; anything else is counted as "click" with a short key for what was
  // pressed (data-x, aria-label, title, id, link target, English label, class).
  // Backstage and anything inside [data-notrack] are never counted.
  var PRESSABLE = 'a,button,[role="button"],summary,label,select';
  var SKIP = '.bk-backdrop,.twk-panel,[data-notrack]';
  function keyOf(b) {
    var k = b.getAttribute('data-x') || b.getAttribute('aria-label') || b.getAttribute('title') || b.id || '';
    if (!k && b.tagName === 'A') k = (b.getAttribute('href') || '').replace(/^https?:\/\/(www\.)?/, '').replace(/^mailto:.*/, 'mailto');
    if (!k) { var txt = (b.textContent || '').replace(/\s+/g, ' ').trim(); if (/[a-z]{2}/i.test(txt)) k = txt.slice(0, 30); }
    if (!k) k = (typeof b.className === 'string' && b.className.split(/\s+/)[0]) || b.tagName.toLowerCase();
    return k;
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.closest || t.closest(SKIP)) return;
    var tagged = t.closest('[data-track]');
    var btn = t.closest(PRESSABLE);
    // A plain button nested inside a tagged card is its own click, not the card's.
    if (tagged && !(btn && btn !== tagged && tagged.contains(btn))) {
      track(tagged.getAttribute('data-track'), tagged.getAttribute('data-team'), tagged.getAttribute('data-x'));
      return;
    }
    if (!btn) return;
    var teamEl = btn.closest('[data-team]');
    track('click', teamEl ? teamEl.getAttribute('data-team') : '', keyOf(btn));
  }, true);

  // The captions viewer (an iframe on the Worker) reports its own buttons here,
  // so they count under this page's visitor id and edition.
  var workerOrigin = '';
  try { workerOrigin = new URL(CFG.captionsWorker || CFG.analytics || '').origin; } catch (e) {}
  window.addEventListener('message', function (ev) {
    if (!workerOrigin || ev.origin !== workerOrigin) return;
    var d = ev.data;
    if (!d || d.dd !== 'track' || !/^caption_[a-z_]{2,20}$/.test(d.e || '')) return;
    track(d.e, '', d.x);
  });

  track('page_view', '', window.matchMedia && window.matchMedia('(max-width: 768px)').matches ? 'mobile' : 'desktop');
})();
