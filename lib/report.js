'use strict';

const GitStats = require('./stats.js');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Number(n) || 0).toLocaleString('en-US');
const fmtCompact = (n) => {
  const num = Number(n) || 0;
  if (Math.abs(num) >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (Math.abs(num) >= 10_000) return `${(num / 1000).toFixed(1)}k`;
  return fmt(num);
};
const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = GitStats.parseDate(iso);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
};
const fmtShortDate = (iso) => {
  if (!iso) return '—';
  const d = GitStats.parseDate(iso);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—';
};
const fmtHour = (h) => {
  if (h === null || h === undefined) return '—';
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 === 0 ? 12 : h % 12} ${suffix}`;
};
const fmtDuration = (minutes) => {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
};

const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const LANG_COLORS = {
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Python: '#3b82f6',
  Go: '#00add8',
  Rust: '#f78166',
  Java: '#e38c00',
  'C++': '#f34b7d',
  C: '#8b949e',
  'C#': '#39d353',
  Ruby: '#ff5c77',
  PHP: '#8993be',
  Swift: '#ff6b4a',
  Kotlin: '#a371f7',
  HTML: '#f78166',
  CSS: '#a371f7',
  Shell: '#39d353',
  Markdown: '#58a6ff',
  JSON: '#f2cc60',
  SQL: '#e3b341',
  Vue: '#41b883',
  Svelte: '#ff3e00',
  Dart: '#00d2c4',
  Scala: '#ff5c5c',
  Lua: '#58a6ff',
};
const FALLBACK_COLORS = ['#39d353', '#58a6ff', '#f2cc60', '#a371f7', '#ff7b72', '#f778ba'];
const langColor = (name, i) => LANG_COLORS[name] || FALLBACK_COLORS[i % FALLBACK_COLORS.length];

const TYPE_COLORS = {
  Feature: '#39d353',
  Fix: '#ff7b72',
  Refactor: '#58a6ff',
  Tests: '#f2cc60',
  Docs: '#a371f7',
  Chore: '#8b949e',
  Style: '#f778ba',
  Other: '#79c0ff',
};

const CSS = `
:root{
  --bg:#0d1117;
  --ink:#010409;
  --surface:#161b22;
  --surface-2:#21262d;
  --border:#e6edf3;
  --border-dim:#30363d;
  --text:#f0f6fc;
  --muted:#8b949e;
  --green:#39d353;
  --green-3:#26a641;
  --green-2:#006d32;
  --green-1:#0e4429;
  --blue:#58a6ff;
  --yellow:#f2cc60;
  --purple:#a371f7;
  --coral:#ff7b72;
  --pink:#f778ba;
  --ac:#39d353;
  --font-display:'Space Grotesk',system-ui,-apple-system,sans-serif;
  --font-mono:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
}
*{box-sizing:border-box}
html,body{height:100%;margin:0;overflow:hidden;background:var(--bg)}
body{
  background-color:var(--bg);
  background-image:radial-gradient(#242a34 1.5px,transparent 1.5px);
  background-size:24px 24px;
  color:var(--text);
  font-family:var(--font-mono);
  -webkit-font-smoothing:antialiased;
}

/* FULL-BROWSER STORY STAGE */
.stage{
  height:100svh;width:100vw;
  display:flex;align-items:center;justify-content:center;
  gap:20px;padding:18px 22px;
}

/* FLANKING NAV ARROWS */
.side-nav{
  width:54px;height:54px;flex-shrink:0;
  border:3px solid var(--border);background:var(--surface);
  box-shadow:5px 5px 0 var(--ink);
  color:var(--text);font-family:var(--font-display);font-size:1.7rem;font-weight:700;
  cursor:pointer;display:flex;align-items:center;justify-content:center;
  transition:transform .12s,box-shadow .12s,background .12s,opacity .15s;
}
.side-nav:hover{background:var(--ac);color:var(--ink);transform:translate(-2px,-2px);box-shadow:7px 7px 0 var(--ink)}
.side-nav:active{transform:translate(2px,2px);box-shadow:2px 2px 0 var(--ink)}
.side-nav:disabled{opacity:.28;pointer-events:none}

/* FULL-BROWSER WRAPPED BENTO FRAME */
.phone-frame{
  width:min(calc(100vw - 172px),1260px);
  height:min(calc(100svh - 36px),860px);
  background:var(--surface);
  border:4px solid var(--border);
  box-shadow:12px 12px 0 var(--ac);
  display:flex;flex-direction:column;
  position:relative;overflow:hidden;
  transition:box-shadow .28s ease;
}

/* TOP STORY PROGRESS + HEADER */
.story-top{
  background:var(--ink);
  border-bottom:3px solid var(--border-dim);
  padding:12px 20px 10px;
  flex-shrink:0;z-index:10;
}
.progress{display:flex;gap:6px;align-items:center;width:100%;margin-bottom:10px}
.seg{
  flex:1;height:7px;background:var(--surface-2);
  border:1.5px solid var(--border-dim);
  cursor:pointer;padding:0;position:relative;overflow:hidden;
  transition:transform .12s,border-color .15s;
}
.seg:hover{border-color:var(--border);transform:scaleY(1.35)}
.seg i{display:block;height:100%;width:0;background:var(--green);transition:width .25s ease}
.seg.current{border-color:var(--ac)}
.seg.current i{background:var(--ac)}

.story-meta{display:flex;justify-content:space-between;align-items:center;gap:12px}
.story-brand{
  display:inline-flex;align-items:center;gap:9px;
  font-family:var(--font-display);font-weight:700;font-size:1rem;
  letter-spacing:.04em;text-transform:uppercase;color:var(--text);
}
.brand-dot{width:12px;height:12px;background:var(--ac);border:2px solid var(--border);display:inline-block}
.story-right{display:flex;align-items:center;gap:10px}
.story-pill{
  font-size:.76rem;font-weight:800;color:var(--muted);
  background:var(--surface);border:2px solid var(--border-dim);
  padding:3px 10px;white-space:nowrap;
}
.story-pill b{color:var(--text)}
.jump-share{
  font-family:var(--font-mono);font-size:.74rem;font-weight:800;text-transform:uppercase;
  background:var(--green);color:var(--ink);
  border:2px solid var(--border);box-shadow:3px 3px 0 var(--ink);
  padding:4px 12px;cursor:pointer;
}
.jump-share:hover{background:var(--yellow)}

/* SLIDE DECK */
.deck{flex:1;min-height:0;position:relative;overflow:hidden}
.slide{
  position:absolute;inset:0;
  padding:clamp(14px,2svh,22px) clamp(16px,2vw,24px);
  overflow-y:auto;
  display:flex;flex-direction:column;
  opacity:0;pointer-events:none;
  transform:translateX(34px) scale(.985);
  transition:opacity .26s ease,transform .32s cubic-bezier(.22,1,.36,1);
  scrollbar-width:thin;scrollbar-color:var(--border-dim) transparent;
}
.slide.prev{transform:translateX(-34px) scale(.985)}
.slide.active{opacity:1;pointer-events:auto;transform:none}

.slide-head{
  display:flex;justify-content:space-between;align-items:center;gap:10px;
  margin-bottom:clamp(10px,1.5svh,16px);flex-shrink:0;
}
.kicker{
  display:inline-flex;align-items:center;gap:6px;
  font-family:var(--font-mono);font-weight:800;font-size:.78rem;
  text-transform:uppercase;letter-spacing:.1em;
  background:var(--ac);color:var(--ink);
  border:2.5px solid var(--ink);box-shadow:4px 4px 0 var(--border);
  padding:4px 13px;margin:0;transform:rotate(-1deg);
}
.head-tag{
  font-size:.76rem;font-weight:800;text-transform:uppercase;
  color:var(--muted);background:var(--bg);
  border:2px solid var(--border-dim);padding:4px 10px;
}

/* 12-COLUMN DESKTOP BENTO GRID */
.bento{
  display:grid;
  grid-template-columns:repeat(12,minmax(0,1fr));
  gap:clamp(10px,1.3svh,14px);
  width:100%;
  flex:1;min-height:0;
  align-content:stretch;
}
.c12{grid-column:span 12}
.c8{grid-column:span 8}
.c7{grid-column:span 7}
.c6{grid-column:span 6}
.c5{grid-column:span 5}
.c4{grid-column:span 4}
.c3{grid-column:span 3}
.r2{grid-row:span 2}

.bento-sub-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:10px;flex:1}
.bento-sub-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:10px}

.tile{
  background:var(--bg);
  border:3px solid var(--border);
  box-shadow:5px 5px 0 var(--ink);
  padding:clamp(12px,1.8svh,18px) clamp(14px,1.6vw,20px);
  display:flex;flex-direction:column;justify-content:space-between;
  text-align:left;min-width:0;min-height:0;position:relative;
  transition:transform .14s ease,box-shadow .14s ease;
}
.tile:hover{transform:translate(-2px,-2px);box-shadow:7px 7px 0 var(--ac)}
.tile.hero{
  background:var(--ac);color:var(--ink);
  border:3px solid var(--ink);box-shadow:6px 6px 0 var(--border);
  padding:clamp(16px,2.2svh,24px) clamp(18px,2vw,26px);
}
.tile.hero:hover{transform:translate(-2px,-2px);box-shadow:8px 8px 0 var(--border)}
.tile.hero .lbl,.tile.hero .sub-txt{color:rgba(1,4,9,.78)}
.tile.hero .hero-num,.tile.hero h1,.tile.hero h2{color:var(--ink)}
.tile.elev{background:var(--surface-2)}

.lbl{
  font-size:clamp(.68rem,1.05svh,.76rem);font-weight:800;text-transform:uppercase;letter-spacing:.08em;
  color:var(--muted);display:flex;justify-content:space-between;align-items:center;gap:8px;
}
.lbl .pill{
  font-size:clamp(.62rem,0.95svh,.7rem);padding:2px 8px;background:var(--surface-2);color:var(--text);
  border:1.5px solid var(--border-dim);white-space:nowrap;
}
.tile.hero .lbl .pill{background:var(--ink);color:var(--ac);border-color:var(--ink)}

h1,h2,h3{font-family:var(--font-display);font-weight:700;letter-spacing:-.03em;line-height:1.0;margin:8px 0 6px}
h1{font-size:clamp(2.6rem,5.2vw,4.6rem)}
h2{font-size:clamp(1.85rem,3.4vw,3rem)}
.hero-num{
  font-family:var(--font-display);font-size:clamp(3.2rem,6.5vw,5.8rem);
  font-weight:700;line-height:.94;letter-spacing:-.04em;
  font-variant-numeric:tabular-nums;margin:8px 0 6px;
}
.val{
  font-family:var(--font-display);font-size:clamp(1.6rem,2.8vw,2.45rem);
  font-weight:700;line-height:1.05;color:var(--green);
  font-variant-numeric:tabular-nums;margin:6px 0 2px;
}
.val.yellow{color:var(--yellow)}
.val.blue{color:var(--blue)}
.val.purple{color:var(--purple)}
.val.coral{color:var(--coral)}
.val.pink{color:var(--pink)}
.sub-txt{font-size:clamp(.76rem,1.15svh,.88rem);color:var(--muted);line-height:1.45;margin:4px 0 0}
.sub-txt strong{color:var(--text)}
.tile.hero .sub-txt strong{color:var(--ink)}

/* PROFILE */
.profile-row{display:flex;align-items:center;gap:14px;margin-top:8px}
.avatar{
  width:64px;height:64px;flex-shrink:0;
  border:3px solid var(--border);box-shadow:4px 4px 0 var(--ink);
  object-fit:cover;background:var(--green);color:var(--ink);
  display:flex;align-items:center;justify-content:center;
  font-family:var(--font-display);font-size:1.85rem;font-weight:700;
}
.profile-name{font-family:var(--font-display);font-size:1.3rem;font-weight:700;color:var(--text);line-height:1.15}
.profile-handle{font-size:.84rem;color:var(--green);font-weight:800}
.profile-bio{font-size:.76rem;color:var(--muted);margin-top:3px;line-height:1.38;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.pill-row{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}
.gh-pill{
  display:inline-flex;align-items:center;gap:5px;
  font-size:.74rem;font-weight:800;
  background:var(--surface-2);color:var(--text);
  border:2px solid var(--border-dim);padding:3px 9px;
}
.gh-pill b{color:var(--yellow)}

/* SPLIT BARS */
.split-head{display:flex;justify-content:space-between;font-size:.76rem;font-weight:800;margin:8px 0 6px;text-transform:uppercase}
.split-bar{
  display:flex;height:20px;width:100%;
  border:2.5px solid var(--border);box-shadow:3px 3px 0 var(--ink);
  background:var(--surface-2);overflow:hidden;
}
.tile.hero .split-bar{border-color:var(--ink);box-shadow:3px 3px 0 rgba(1,4,9,.4)}
.split-seg{height:100%;border-right:2px solid var(--ink)}
.split-seg:last-child{border-right:0}

/* HORIZONTAL BARS */
.bar-row{
  display:grid;grid-template-columns:130px 1fr 90px;gap:12px;
  align-items:center;margin:clamp(6px,0.9svh,10px) 0;width:100%;
}
.bar-name{
  font-weight:800;font-size:.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  display:flex;align-items:center;gap:8px;
}
.swatch{width:12px;height:12px;border:2px solid var(--border);display:inline-block;flex-shrink:0}
.bar-track{height:16px;background:var(--surface-2);border:2px solid var(--border);overflow:hidden;display:block}
.bar-fill{display:block;height:100%;width:0;background:var(--c,var(--green));border-right:2px solid var(--ink);transition:width .75s cubic-bezier(.22,1,.36,1) .08s}
.slide.active .bar-fill{width:var(--w)}
.bar-val{color:var(--text);font-weight:800;font-size:.82rem;text-align:right;white-space:nowrap}
.bar-val small{color:var(--muted);font-weight:700}

/* MONTH CHART */
.month-chart{display:flex;gap:8px;align-items:flex-end;height:clamp(140px,24svh,240px);width:100%;margin-top:12px}
.month-col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:6px}
.month-wrap{flex:1;width:100%;display:flex;align-items:flex-end}
.month-bar{width:100%;min-height:4px;height:2%;background:var(--green);border:2px solid var(--ink);transition:height .75s cubic-bezier(.22,1,.36,1) .08s}
.month-col:hover .month-bar{background:var(--blue)}
.month-col.best .month-bar{background:var(--yellow);border-color:var(--border)}
.slide.active .month-bar{height:var(--h)}
.month-lbl{font-size:.7rem;color:var(--muted);font-weight:800;text-transform:uppercase}
.month-col.best .month-lbl{color:var(--yellow)}
.month-val{font-size:.68rem;font-weight:800;color:var(--text)}

/* HEATMAP (FULL-WIDTH DESKTOP) */
.heat-wrap{overflow-x:auto;max-width:100%;padding:10px 0 6px}
.heat-grid-outer{display:grid;grid-template-columns:34px auto;gap:8px;width:max-content;margin:0 auto}
.heat-months{display:grid;grid-auto-flow:column;gap:4px;grid-column:2;font-size:.72rem;font-weight:800;color:var(--muted);height:16px}
.heat-months span{width:14px;overflow:visible;white-space:nowrap}
.heat-days{display:grid;grid-template-rows:repeat(7,14px);gap:4px;font-size:.66rem;font-weight:800;color:var(--muted);align-items:center;text-align:right;padding-right:4px}
.heat-map{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,14px);gap:4px;width:max-content}
.heat-cell{width:14px;height:14px;background:#161b22;border:1px solid #30363d;display:block;transition:transform .1s}
.heat-cell:hover{transform:scale(1.35);z-index:3;border-color:var(--text)}
.heat-cell.l1{background:var(--green-1);border-color:#196c2e}
.heat-cell.l2{background:var(--green-2);border-color:#26a641}
.heat-cell.l3{background:var(--green-3);border-color:#39d353}
.heat-cell.l4{background:var(--green);border-color:var(--text)}
.heat-cell.best{outline:2.5px solid var(--yellow);outline-offset:1px;z-index:2}
.heat-footer{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:10px;font-size:.76rem;color:var(--muted)}
.heat-legend{display:flex;gap:5px;align-items:center;font-weight:700}
.heat-legend i{width:13px;height:13px;border:1px solid #30363d;display:inline-block}
.heat-tip{font-weight:800;color:var(--yellow)}

/* 24H CLOCK */
.clock{display:flex;gap:5px;align-items:flex-end;height:clamp(130px,22svh,210px);width:100%;margin-top:10px}
.clock-col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:5px}
.clock-bar{width:100%;min-height:4px;height:2%;background:var(--green);border:2px solid var(--ink);transition:height .75s ease .08s}
.slide.active .clock-bar{height:var(--h)}
.clock-col.night .clock-bar{background:var(--purple)}
.clock-col.peak .clock-bar{background:var(--yellow);border-color:var(--border)}
.clock-lbl{font-size:.64rem;color:var(--muted);font-weight:800;white-space:nowrap}
.legend{display:flex;gap:14px;color:var(--muted);font-size:.76rem;font-weight:700;margin-top:10px;flex-wrap:wrap}
.legend span{display:inline-flex;align-items:center;gap:6px}
.legend i{width:11px;height:11px;border:1.5px solid var(--border);display:inline-block}

/* LISTS, WORDS & REPOS */
.list{display:flex;flex-direction:column;gap:9px;margin-top:10px}
.list-row{
  display:flex;justify-content:space-between;align-items:center;gap:12px;
  background:var(--surface);border:2px solid var(--border-dim);padding:10px 14px;
}
.list-row .title{font-weight:800;font-size:.86rem;word-break:break-word;color:var(--text)}
.list-row .meta{color:var(--muted);font-size:.74rem;margin-top:2px}
.list-row .num{font-family:var(--font-display);font-weight:700;font-size:1.05rem;color:var(--green);white-space:nowrap}

.words{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.word{
  border:2px solid var(--border);background:var(--surface-2);
  box-shadow:3px 3px 0 var(--ink);
  padding:6px 12px;font-size:.82rem;font-weight:800;color:var(--text);
}
.word span{color:var(--yellow)}

.repo-row{
  background:var(--surface);border:2.5px solid var(--border);
  box-shadow:4px 4px 0 var(--ink);padding:10px 14px;
}
.repo-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}
.repo-name{font-family:var(--font-display);font-weight:700;font-size:1.05rem;color:var(--blue)}
.repo-stats{font-size:.78rem;font-weight:800;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.repo-stats .add{color:var(--green)}.repo-stats .del{color:var(--coral)}.repo-stats .star{color:var(--yellow)}
.repo-bar-wrap{margin-top:7px;height:9px;background:var(--surface-2);border:1.5px solid var(--border-dim);overflow:hidden}
.repo-bar-fill{height:100%;width:0;background:var(--blue);transition:width .75s cubic-bezier(.22,1,.36,1) .08s}
.slide.active .repo-bar-fill{width:var(--w)}

/* PERSONA SEAL */
.seal{
  width:92px;height:92px;flex-shrink:0;
  border:3.5px solid var(--ink);background:var(--bg);color:var(--ac);
  box-shadow:5px 5px 0 var(--ink);transform:rotate(-4deg);
  display:flex;align-items:center;justify-content:center;
  font-family:var(--font-display);font-weight:700;font-size:3.2rem;
  margin:8px 0 12px;
}

/* STORY FOOTER BAR */
.story-foot{
  background:var(--ink);border-top:3px solid var(--border-dim);
  padding:10px 20px;display:flex;justify-content:space-between;align-items:center;
  font-size:.76rem;font-weight:700;color:var(--muted);flex-shrink:0;
}
.foot-btns{display:flex;gap:8px}
.foot-btn{
  background:var(--surface);color:var(--text);
  border:2px solid var(--border-dim);padding:5px 14px;
  font-family:var(--font-mono);font-size:.76rem;font-weight:800;cursor:pointer;
}
.foot-btn:hover{border-color:var(--border);background:var(--ac);color:var(--ink)}

/* SHARE ACTIONS */
.btn-row{display:flex;gap:10px;margin-top:14px;width:100%}
.btn{
  flex:1;display:inline-flex;align-items:center;justify-content:center;gap:8px;
  background:var(--green);color:var(--ink);
  border:3px solid var(--border);box-shadow:5px 5px 0 var(--ink);
  padding:13px 18px;font-family:var(--font-display);font-size:.98rem;font-weight:700;
  text-transform:uppercase;letter-spacing:.04em;cursor:pointer;text-decoration:none;
  transition:transform .12s,box-shadow .12s,background .12s;
}
.btn:hover{transform:translate(-2px,-2px);box-shadow:7px 7px 0 var(--ink);background:#56e36e}
.btn:active{transform:translate(2px,2px);box-shadow:2px 2px 0 var(--ink)}
.btn.secondary{flex:0 0 auto;background:var(--surface-2);color:var(--text)}
.btn.secondary:hover{background:var(--border-dim)}
.privacy-note{color:var(--muted);font-size:.74rem;margin:10px 0 0;line-height:1.4}

@media(max-width:900px){
  .stage{padding:10px;gap:10px}
  .side-nav{display:none}
  .phone-frame{width:100%;height:calc(100svh - 20px)}
  .bento{grid-template-columns:repeat(2,minmax(0,1fr))}
  .c12,.c8,.c7,.c6{grid-column:span 2}
  .c5,.c4,.c3{grid-column:span 1}
  .r2{grid-row:span 1}
}
@media(prefers-reduced-motion:reduce){
  .slide,.bar-fill,.month-bar,.clock-bar,.repo-bar-fill{transition:none}
}
`;

const CLIENT_JS = `
(function(){
  var frame=document.getElementById('phoneFrame');
  var slides=[].slice.call(document.querySelectorAll('.slide'));
  var bar=document.getElementById('progress');
  var counter=document.getElementById('slideCounter');
  var prevSide=document.getElementById('prevSide');
  var nextSide=document.getElementById('nextSide');
  var prevFoot=document.getElementById('prevFoot');
  var nextFoot=document.getElementById('nextFoot');
  var jumpShare=document.getElementById('jumpShare');

  slides.forEach(function(sl,i){
    var s=document.createElement('button');
    s.type='button';
    s.className='seg';
    s.setAttribute('aria-label','Go to slide '+(i+1));
    s.innerHTML='<i></i>';
    s.addEventListener('click',function(){show(i);});
    bar.appendChild(s);
  });
  var segs=[].slice.call(bar.children);
  var counted=new WeakSet();

  function countUp(el){
    if(counted.has(el))return;
    counted.add(el);
    var target=Number(el.getAttribute('data-count'))||0;
    var prefix=el.getAttribute('data-prefix')||'';
    var suffix=el.getAttribute('data-suffix')||'';
    var start=performance.now();
    function tick(now){
      var p=Math.min(1,(now-start)/850);
      var eased=1-Math.pow(1-p,3);
      el.textContent=prefix+Math.round(target*eased).toLocaleString('en-US')+suffix;
      if(p<1)requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  var current=0;
  function show(idx){
    idx=Math.max(0,Math.min(slides.length-1,idx));
    current=idx;
    var accent=slides[idx].getAttribute('data-accent')||'#39d353';
    document.documentElement.style.setProperty('--ac',accent);
    if(frame)frame.style.setProperty('--ac',accent);
    slides.forEach(function(sl,i){
      sl.classList.toggle('active',i===idx);
      sl.classList.toggle('prev',i<idx);
      if(i===idx){
        sl.scrollTop=0;
        sl.querySelectorAll('[data-count]').forEach(countUp);
      }
    });
    var pad=function(n){return n<10?'0'+n:''+n;};
    if(counter)counter.textContent=pad(idx+1)+' / '+pad(slides.length);
    segs.forEach(function(seg,i){
      seg.classList.toggle('current',i===idx);
      seg.children[0].style.width=(i<=idx?'100%':'0%');
    });
    if(prevSide)prevSide.disabled=(idx===0);
    if(nextSide)nextSide.disabled=(idx===slides.length-1);
    if(prevFoot)prevFoot.disabled=(idx===0);
    if(nextFoot)nextFoot.textContent=(idx===slides.length-1?'Done':'Next →');
  }
  function go(delta){show(current+delta);}

  if(prevSide)prevSide.addEventListener('click',function(){go(-1);});
  if(nextSide)nextSide.addEventListener('click',function(){go(1);});
  if(prevFoot)prevFoot.addEventListener('click',function(){go(-1);});
  if(nextFoot)nextFoot.addEventListener('click',function(){go(1);});
  if(jumpShare)jumpShare.addEventListener('click',function(){show(slides.length-1);});

  document.addEventListener('keydown',function(e){
    if(e.key==='ArrowRight'||e.key==='ArrowDown'||e.key===' '||e.key==='PageDown'){e.preventDefault();go(1);}
    if(e.key==='ArrowLeft'||e.key==='ArrowUp'||e.key==='PageUp'){e.preventDefault();go(-1);}
  });

  var deck=document.getElementById('deck');
  if(deck){
    var touchX=0,touchY=0;
    deck.addEventListener('touchstart',function(e){
      if(e.touches.length===1){touchX=e.touches[0].clientX;touchY=e.touches[0].clientY;}
    },{passive:true});
    deck.addEventListener('touchend',function(e){
      if(!e.changedTouches.length)return;
      var dx=e.changedTouches[0].clientX-touchX;
      var dy=e.changedTouches[0].clientY-touchY;
      if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.2){go(dx<0?1:-1);}
    },{passive:true});
  }

  var wheelLock=0;
  window.addEventListener('wheel',function(e){
    if(e.target.closest('.heat-wrap'))return;
    var now=Date.now();
    if(now-wheelLock<420)return;
    if(Math.abs(e.deltaY)>28||Math.abs(e.deltaX)>28){
      wheelLock=now;
      go((Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY)>0?1:-1);
    }
  },{passive:true});

  show(0);

  var tip=document.getElementById('heatTip');
  if(tip){
    document.querySelectorAll('.heat-cell[data-tip]').forEach(function(cell){
      cell.addEventListener('mouseenter',function(){tip.textContent=cell.getAttribute('data-tip');});
      cell.addEventListener('mouseleave',function(){tip.textContent='Hover any day to inspect';});
    });
  }

  var copyBtn=document.getElementById('copySummary');
  if(copyBtn){
    copyBtn.addEventListener('click',function(){
      var D=JSON.parse(document.getElementById('shareData').textContent);
      var txt=[
        'GitSaga '+D.year+(D.login?' (@'+D.login+')':''),
        'Persona: '+D.persona+' — '+D.personaTagline,
        'Commits: '+D.commits.toLocaleString('en-US')+' | Active Days: '+D.activeDays+' | Streak: '+D.streak+'d',
        'Top Language: '+(D.topLanguage||'-')+' | Peak Hour: '+D.peakhour+' | Focused: ~'+D.hours+'h',
      ].join('\\n');
      if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(txt).then(function(){
          copyBtn.textContent='COPIED!';
          setTimeout(function(){copyBtn.textContent='Copy';},1800);
        });
      }
    });
  }

  function fitFont(ctx,text,maxW,maxSize,minSize,family,weight){
    var size=maxSize;
    while(size>minSize){
      ctx.font=weight+' '+size+'px '+family;
      if(ctx.measureText(text).width<=maxW)break;
      size-=2;
    }
    return size;
  }

  function wrapLines(ctx,text,maxW,maxLines){
    var words=String(text||'').split(/\\s+/),lines=[],line='';
    for(var i=0;i<words.length;i++){
      var test=line?line+' '+words[i]:words[i];
      if(ctx.measureText(test).width>maxW&&line){
        lines.push(line);
        line=words[i];
        if(lines.length>=maxLines-1)break;
      }else{line=test;}
    }
    if(line&&lines.length<maxLines)lines.push(line);
    return lines;
  }

  function drawBentoTile(ctx,x,y,w,h,fill,border,shadow,offset){
    var o=offset||6;
    ctx.fillStyle=shadow||'#010409';
    ctx.fillRect(x+o,y+o,w,h);
    ctx.fillStyle=fill;
    ctx.fillRect(x,y,w,h);
    ctx.strokeStyle=border||'#e6edf3';
    ctx.lineWidth=4;
    ctx.strokeRect(x,y,w,h);
  }

  function triggerDownload(canvas,filename,btn){
    var finish=function(url,isObjectUrl){
      var a=document.createElement('a');
      a.href=url;
      a.download=filename;
      a.style.display='none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if(isObjectUrl)setTimeout(function(){URL.revokeObjectURL(url);},10000);
      if(btn){
        var old=btn.textContent;
        btn.textContent='SAVED PNG ✓';
        setTimeout(function(){btn.textContent=old;},2000);
      }
    };
    if(canvas.toBlob){
      canvas.toBlob(function(blob){
        if(blob){finish(URL.createObjectURL(blob),true);}
        else{finish(canvas.toDataURL('image/png'),false);}
      },'image/png');
    }else{
      finish(canvas.toDataURL('image/png'),false);
    }
  }

  // Vertical 9:16 Share Story PNG (1080 x 1920)
  function renderShareCanvas(D){
    var W=1080,H=1920;
    var c=document.createElement('canvas');
    c.width=W;c.height=H;
    var ctx=c.getContext('2d');
    var DISPLAY='"Space Grotesk", system-ui, sans-serif';
    var MONO='"JetBrains Mono", ui-monospace, monospace';

    ctx.fillStyle='#0d1117';
    ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#242a34';
    for(var gx=20;gx<W;gx+=28){for(var gy=20;gy<H;gy+=28){ctx.fillRect(gx,gy,3,3);}}

    drawBentoTile(ctx,40,40,W-80,H-80,'#161b22','#e6edf3','#39d353',12);

    var pad=76, innerW=W-pad*2, gap=20;

    var segCount=14, segGap=6, segW=(innerW-(segCount-1)*segGap)/segCount;
    for(var si=0;si<segCount;si++){
      ctx.fillStyle=(si===segCount-1)?'#f2cc60':'#39d353';
      ctx.fillRect(pad+si*(segW+segGap),74,segW,10);
    }

    drawBentoTile(ctx,pad,104,310,50,'#f2cc60','#010409','#e6edf3',4);
    ctx.fillStyle='#010409';
    ctx.font='800 23px '+MONO;
    ctx.textAlign='left';
    ctx.fillText('GITSAGA // '+D.year,pad+18,137);

    var rightTag=D.login?'@'+D.login:'LOCAL REPORT';
    ctx.font='800 23px '+MONO;
    var tagW=Math.min(440,ctx.measureText(rightTag).width+34);
    ctx.fillStyle='#0d1117';
    ctx.fillRect(W-pad-tagW,106,tagW,46);
    ctx.strokeStyle='#30363d';ctx.lineWidth=3;
    ctx.strokeRect(W-pad-tagW,106,tagW,46);
    ctx.fillStyle='#39d353';
    ctx.textAlign='right';
    ctx.fillText(rightTag,W-pad-16,137);

    // HERO 1: Commits
    var y=180, h1=264;
    drawBentoTile(ctx,pad,y,innerW,h1,'#39d353','#010409','#e6edf3',6);
    ctx.fillStyle='#010409';
    ctx.textAlign='left';
    ctx.font='800 21px '+MONO;
    ctx.fillText('TOTAL OUTPUT // '+D.year,pad+26,y+44);
    var commitStr=Number(D.commits||0).toLocaleString('en-US');
    var cSize=fitFont(ctx,commitStr,innerW-52,138,68,DISPLAY,'700');
    ctx.font='700 '+cSize+'px '+DISPLAY;
    ctx.fillText(commitStr,pad+26,y+178);
    ctx.font='800 22px '+MONO;
    ctx.fillText('COMMITS SHIPPED · '+D.activeDays+' ACTIVE DAYS · '+D.streak+'D STREAK',pad+26,y+232);

    // HERO 2: Persona with Monogram Seal
    y+=h1+gap;
    var h2=226, pColor=D.personaColor||'#f2cc60';
    drawBentoTile(ctx,pad,y,innerW,h2,pColor,'#010409','#e6edf3',6);
    drawBentoTile(ctx,pad+26,y+34,148,148,'#0d1117','#010409','#010409',6);
    ctx.fillStyle=pColor;
    ctx.textAlign='center';
    ctx.font='700 84px '+DISPLAY;
    var initial=String(D.persona||'S').replace(/^The\\s+/i,'').charAt(0).toUpperCase()||'S';
    ctx.fillText(initial,pad+26+74,y+34+104);

    var tx=pad+204, tw=innerW-230;
    ctx.fillStyle='#010409';
    ctx.textAlign='left';
    ctx.font='800 20px '+MONO;
    ctx.fillText('DEVELOPER ARCHETYPE',tx,y+52);
    var pTitle=String(D.persona||'THE CODER').toUpperCase();
    var pSize=fitFont(ctx,pTitle,tw,54,28,DISPLAY,'700');
    ctx.font='700 '+pSize+'px '+DISPLAY;
    ctx.fillText(pTitle,tx,y+112);
    ctx.font='700 21px '+MONO;
    ctx.fillStyle='rgba(1,4,9,0.82)';
    var tagLines=wrapLines(ctx,D.personaTagline||'',tw,2);
    tagLines.forEach(function(ln,idx){ctx.fillText(ln,tx,y+154+idx*30);});

    // 2 x 3 BENTO STATS GRID
    y+=h2+gap;
    var stats=[
      {v:D.streak+'d',l:'LONGEST STREAK',c:'#f2cc60'},
      {v:String(D.activeDays),l:'ACTIVE DAYS',c:'#39d353'},
      {v:D.topLanguage||'—',l:'TOP LANGUAGE',c:'#58a6ff'},
      {v:'~'+D.hours+'h',l:'FOCUSED TIME*',c:'#a371f7'},
      {v:D.peakhour||'—',l:'PEAK HOUR',c:'#ff7b72'},
      {v:D.nightPercent+'%',l:'NIGHT COMMITS',c:'#f778ba'}
    ];
    var colW=(innerW-gap)/2, tileH=154;
    stats.forEach(function(st,i){
      var col=i%2, row=Math.floor(i/2);
      var bx=pad+col*(colW+gap), by=y+row*(tileH+gap);
      drawBentoTile(ctx,bx,by,colW,tileH,'#0d1117','#e6edf3','#010409',5);
      ctx.textAlign='left';
      ctx.fillStyle='#8b949e';
      ctx.font='800 19px '+MONO;
      ctx.fillText(st.l,bx+22,by+40);
      ctx.fillStyle=st.c;
      var vSize=fitFont(ctx,st.v,colW-44,58,30,DISPLAY,'700');
      ctx.font='700 '+vSize+'px '+DISPLAY;
      ctx.fillText(st.v,bx+22,by+118);
    });

    // MONTHLY SPARKLINE BENTO TILE
    y+=3*(tileH+gap);
    var sparkH=196;
    drawBentoTile(ctx,pad,y,innerW,sparkH,'#0d1117','#e6edf3','#010409',6);
    ctx.textAlign='left';
    ctx.fillStyle='#8b949e';
    ctx.font='800 20px '+MONO;
    ctx.fillText('MONTHLY MOMENTUM // '+D.year,pad+24,y+40);
    var months=D.months||[];
    var maxM=Math.max.apply(null,[1].concat(months.map(function(m){return m.total||0;})));
    var mGap=12, mAreaW=innerW-48, mBarW=(mAreaW-11*mGap)/12;
    months.forEach(function(m,idx){
      var mx=pad+24+idx*(mBarW+mGap);
      var mh=Math.max(8,Math.round(((m.total||0)/maxM)*94));
      var my=y+154-mh;
      ctx.fillStyle=(m.total===maxM&&maxM>0)?'#f2cc60':'#39d353';
      ctx.fillRect(mx,my,mBarW,mh);
      ctx.strokeStyle='#010409';ctx.lineWidth=2;ctx.strokeRect(mx,my,mBarW,mh);
      ctx.fillStyle='#8b949e';ctx.font='800 16px '+MONO;ctx.textAlign='center';
      ctx.fillText((m.label||'').charAt(0),mx+mBarW/2,y+178);
    });

    // ANONYMIZED PROJECTS BENTO TILE
    y+=sparkH+gap;
    var projH=342;
    drawBentoTile(ctx,pad,y,innerW,projH,'#0d1117','#e6edf3','#010409',6);
    ctx.textAlign='left';
    ctx.fillStyle='#8b949e';
    ctx.font='800 20px '+MONO;
    ctx.fillText('ANONYMIZED PROJECT SHARE',pad+24,y+44);
    ctx.textAlign='right';
    ctx.fillStyle='#f2cc60';
    ctx.fillText('REPO NAMES HIDDEN',pad+innerW-24,y+44);

    var projs=(D.projects||[]).slice(0,4);
    var pColors=['#39d353','#58a6ff','#f2cc60','#a371f7'];
    if(!projs.length){
      ctx.textAlign='left';ctx.fillStyle='#8b949e';ctx.font='700 22px '+MONO;
      ctx.fillText('No project breakdown available.',pad+24,y+140);
    }else{
      projs.forEach(function(pr,idx){
        var py=y+86+idx*60;
        var pct=Math.max(0,Math.min(100,Number(pr.sharePercent)||0));
        ctx.textAlign='left';
        ctx.fillStyle='#f0f6fc';
        ctx.font='800 22px '+MONO;
        ctx.fillText(String(pr.label||'Project'),pad+24,py+22);

        var bx=pad+200, bw=innerW-304, bh=26;
        ctx.fillStyle='#21262d';ctx.fillRect(bx,py,bw,bh);
        ctx.strokeStyle='#e6edf3';ctx.lineWidth=3;ctx.strokeRect(bx,py,bw,bh);
        var fw=Math.max(pct>0?12:0,Math.round((bw-4)*(pct/100)));
        if(fw>0){
          ctx.fillStyle=pColors[idx%pColors.length];
          ctx.fillRect(bx+2,py+2,fw,bh-4);
        }
        ctx.textAlign='right';
        ctx.fillStyle='#f0f6fc';
        ctx.font='800 22px '+MONO;
        ctx.fillText(pct+'%',pad+innerW-24,py+22);
      });
    }

    ctx.textAlign='center';
    ctx.fillStyle='#8b949e';
    ctx.font='700 20px '+MONO;
    ctx.fillText('PRIVACY-SAFE SHARE CARD · *ESTIMATED FROM COMMIT GAPS · GITSAGA '+D.year,W/2,H-78);

    return c;
  }

  var dl=document.getElementById('dlCard');
  if(dl){
    dl.addEventListener('click',function(){
      var D=JSON.parse(document.getElementById('shareData').textContent);
      var ready=(document.fonts&&document.fonts.ready)?document.fonts.ready:Promise.resolve();
      ready.then(function(){
        var canvas=renderShareCanvas(D);
        triggerDownload(canvas,'gitsaga-'+D.year+'-share-card.png',dl);
      });
    });
  }
})();
`;

function heatmapHtml(s) {
  const counts = new Map((s.daily || []).map((d) => [d.date, d.count]));
  const max = Math.max(4, ...(s.daily || []).map((d) => d.count));
  const start = Date.UTC(s.year, 0, 1);
  const days = Math.round((Date.UTC(s.year, 11, 31) - start) / 86400000) + 1;
  const offset = new Date(start).getUTCDay();
  const totalSlots = offset + days;
  const weeks = Math.ceil(totalSlots / 7);

  const monthLabels = Array.from({ length: weeks }, () => '');
  let lastMonth = -1;
  for (let w = 0; w < weeks; w += 1) {
    const dayIndex = w * 7 - offset;
    const clamped = Math.max(0, Math.min(days - 1, dayIndex));
    const m = new Date(start + clamped * 86400000).getUTCMonth();
    if (m !== lastMonth) {
      monthLabels[w] = MONTH_SHORT[m];
      lastMonth = m;
    }
  }

  let cells = '';
  for (let i = 0; i < offset; i += 1) cells += '<i class="heat-cell" style="visibility:hidden"></i>';
  for (let i = 0; i < days; i += 1) {
    const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
    const count = counts.get(date) || 0;
    const level = count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4));
    const best = s.bestDay && date === s.bestDay.date ? ' best' : '';
    const tip = `${fmtDate(date)} — ${fmt(count)} ${count === 1 ? 'contribution' : 'contributions'}`;
    cells += `<i class="heat-cell${level ? ` l${level}` : ''}${best}" title="${esc(tip)}" data-tip="${esc(tip)}"></i>`;
  }

  return `<div class="heat-wrap">
    <div class="heat-grid-outer">
      <div class="heat-months">${monthLabels.map((m) => `<span>${m}</span>`).join('')}</div>
      <div class="heat-days"><span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span></div>
      <div class="heat-map">${cells}</div>
    </div>
  </div>
  <div class="heat-footer">
    <span class="heat-tip" id="heatTip">Hover any day to inspect</span>
    <div class="heat-legend">Less <i style="background:#161b22"></i><i style="background:#0e4429"></i><i style="background:#006d32"></i><i style="background:#26a641"></i><i style="background:#39d353"></i> More</div>
  </div>`;
}

function barRows(items, render) {
  return items.map(render).join('');
}

function buildPersonaEvidence(s) {
  const namedLangs = (s.languages || []).filter((l) => l.percent >= 5).length;
  return [
    { v: `${s.nightPercent}%`, l: 'Night commits', c: 'purple' },
    { v: `${fmt(s.longestStreak)}d`, l: 'Longest streak', c: 'yellow' },
    { v: `${s.weekendPercent}%`, l: 'Weekend share', c: 'blue' },
    s.pullRequestsMerged > 0
      ? { v: fmt(s.pullRequestsMerged), l: 'PRs merged', c: 'pink' }
      : { v: String(namedLangs || s.languages.length), l: 'Active langs', c: 'green' },
  ];
}

function slideWrap(accent, kicker, tag, body) {
  return `<section class="slide" data-accent="${accent}" style="--ac:${accent}">
    <div class="slide-head">
      <p class="kicker">${kicker}</p>
      <span class="head-tag">${tag}</span>
    </div>
    ${body}
  </section>`;
}

function buildHtml(s) {
  const p = s.persona;
  const totalDaysInYear = (s.year % 4 === 0 && (s.year % 100 !== 0 || s.year % 400 === 0)) ? 366 : 365;
  const maxMonth = Math.max(...(s.months || []).map((m) => m.total), 1);
  const avgMonth = Math.round(((s.months || []).reduce((sum, m) => sum + m.total, 0) / 12) * 10) / 10;
  const maxHour = Math.max(...(s.hourCounts || []).map((h) => h.count), 1);
  const topTypes = (s.commitTypes || []).slice(0, 6);
  const totalTyped = (s.commitTypes || []).reduce((sum, t) => sum + t.count, 0) || 1;
  const maxType = Math.max(...topTypes.map((t) => t.count), 1);
  const weekdayOrder = [1, 2, 3, 4, 5, 6, 0].map((d) => s.weekdays[d]);
  const maxWeekday = Math.max(...weekdayOrder.map((w) => w.total), 1);
  const weekdayPercent = Math.max(0, 100 - (s.weekendPercent || 0));

  const totalLinesChanged = (s.additions || 0) + (s.deletions || 0);
  const addPct = totalLinesChanged > 0 ? Math.round(((s.additions || 0) / totalLinesChanged) * 100) : 50;
  const delPct = totalLinesChanged > 0 ? 100 - addPct : 50;

  const workdaysEq = Math.round(((s.estimatedHours || 0) / 8) * 10) / 10;
  const prMergeRate = s.pullRequestsCreated > 0
    ? Math.min(100, Math.round((s.pullRequestsMerged / s.pullRequestsCreated) * 100))
    : 0;
  const issueCloseRate = s.issuesCreated > 0
    ? Math.min(100, Math.round((s.issuesClosed / s.issuesCreated) * 100))
    : 0;

  const totalRepoCommits = (s.repoStats || []).reduce((sum, r) => sum + (r.commits || 0), 0) || 1;
  const maxRepoWeight = Math.max(...(s.repoStats || []).map((r) => (r.additions + r.deletions) || r.commits || 0), 1);
  const topRepoShare = s.repoStats?.[0]
    ? Math.round(((s.repoStats[0].commits || 0) / totalRepoCommits) * 100)
    : 0;

  const topFileTouches = Math.max(...(s.topFiles || []).map((f) => f.touches || 0), 1);
  const timeBlocks = s.timeBlocks || [
    { id: 'morning', label: 'Morning', range: '5–11 AM', count: 0, percent: 0 },
    { id: 'afternoon', label: 'Afternoon', range: '12–5 PM', count: 0, percent: 0 },
    { id: 'evening', label: 'Evening', range: '6–9 PM', count: 0, percent: 0 },
    { id: 'night', label: 'Late Night', range: '10P–4A', count: 0, percent: 0 },
  ];
  const quarters = s.quarters || [
    { quarter: 1, label: 'Q1', total: 0, percent: 0 },
    { quarter: 2, label: 'Q2', total: 0, percent: 0 },
    { quarter: 3, label: 'Q3', total: 0, percent: 0 },
    { quarter: 4, label: 'Q4', total: 0, percent: 0 },
  ];
  const evidence = buildPersonaEvidence(s);
  const streakRangeText = s.longestStreakRange
    ? `${fmtShortDate(s.longestStreakRange.start)} – ${fmtShortDate(s.longestStreakRange.end)}`
    : '—';
  const userTag = s.user?.login ? `@${esc(s.user.login)}` : `LOCAL · ${s.year}`;

  const shareData = {
    year: s.year,
    commits: s.totalCommits,
    persona: p.title,
    personaColor: p.color,
    personaTagline: p.tagline,
    streak: s.longestStreak,
    activeDays: s.activeDays,
    topLanguage: s.languages[0]?.name || '',
    hours: s.estimatedHours,
    peakhour: fmtHour(s.peakHour),
    nightPercent: s.nightPercent,
    projects: s.shareProjects,
    months: (s.months || []).map((m) => ({ label: m.label, total: m.total })),
    login: s.user?.login || '',
  };

  const slides = [
    // 1. COVER
    slideWrap('#39d353', `GitSaga // ${s.year}`, userTag, `
      <div class="bento">
        <div class="tile hero c7 r2">
          <div class="lbl"><span>YEAR IN CODE</span><span class="pill">WRAPPED ${s.year}</span></div>
          <h1>YOUR ${s.year}<br/>IN CODE.</h1>
          <p class="sub-txt"><strong>${fmt(s.totalCommits)} commits</strong> shipped across <strong>${fmt(s.reposScanned)} ${s.reposScanned === 1 ? 'repository' : 'repositories'}</strong>${s.source === 'github' ? ' on GitHub' : s.source === 'seed' ? ' (seed preview)' : ' locally'}.</p>
        </div>
        <div class="tile c5">
          <div class="lbl"><span>PROFILE</span><span class="pill">${esc(s.user?.source || s.source)}</span></div>
          ${s.user ? `<div class="profile-row">
            ${s.user.avatar
              ? `<img class="avatar" src="${esc(s.user.avatar)}" alt="${esc(s.user.name || s.user.login)}"/>`
              : `<div class="avatar">${esc((s.user.name || s.user.login || 'G').charAt(0).toUpperCase())}</div>`}
            <div style="min-width:0">
              <div class="profile-name">${esc(s.user.name || s.user.login)}</div>
              <div class="profile-handle">@${esc(s.user.login)}</div>
              ${s.user.bio ? `<div class="profile-bio">${esc(s.user.bio)}</div>` : ''}
            </div>
          </div>
          <div class="pill-row">
            ${s.user.followers ? `<span class="gh-pill"><b>${fmtCompact(s.user.followers)}</b> followers</span>` : ''}
            ${s.publicRepos ? `<span class="gh-pill"><b>${fmt(s.publicRepos)}</b> repos</span>` : ''}
            ${s.accountAgeYears ? `<span class="gh-pill"><b>${s.accountAgeYears}y</b> on GitHub</span>` : ''}
          </div>` : `<div style="margin-top:8px"><div class="val">${esc(s.topAuthor?.author || 'Local Developer')}</div><div class="sub-txt">${esc(s.authorMode)}</div></div>`}
        </div>
        <div class="tile c5">
          <div class="lbl"><span>CONSISTENCY</span><span class="pill">${s.consistencyPercent ?? Math.round((s.activeDays / totalDaysInYear) * 100)}% OF ${s.year}</span></div>
          <div class="val yellow">${fmt(s.activeDays)} <span style="font-size:.55em;color:var(--muted)">/ ${totalDaysInYear} days</span></div>
          <div class="sub-txt">Longest streak: <strong>${fmt(s.longestStreak)} days</strong> (${esc(streakRangeText)})</div>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>TOTAL COMMITS</span></div>
          <div class="val" data-count="${s.totalCommits}">0</div>
          <div class="sub-txt">${fmt(s.totalContributions || s.totalCommits)} total contributions</div>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>TOP LANGUAGE</span></div>
          <div class="val blue">${esc(s.languages[0]?.name || '—')}</div>
          <div class="sub-txt">${s.languages[0] ? `${s.languages[0].percent.toFixed(0)}% share · ${s.languages.length} languages` : '—'}</div>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>PEAK CODING HOUR</span></div>
          <div class="val purple">${esc(fmtHour(s.peakHour))}</div>
          <div class="sub-txt">${s.nightPercent}% night · ${s.weekendPercent}% weekend</div>
        </div>
      </div>
    `),

    // 2. OUTPUT & DIFF
    slideWrap('#39d353', '01 // Output & Diff Volume', userTag, `
      <div class="bento">
        <div class="tile hero c6 r2">
          <div class="lbl"><span>COMMITS SHIPPED</span><span class="pill">${s.avgPerActiveDay ?? 0} / ACTIVE DAY</span></div>
          <div class="hero-num" data-count="${s.totalCommits}">0</div>
          <p class="sub-txt">Median <strong>${s.medianActiveDay ?? 0}</strong> per active day · <strong>${fmt(s.daysWith10Plus ?? 0)} power days</strong> with 10+ contributions.</p>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>LINES ADDED</span></div>
          <div class="val" data-count="${s.additions || 0}" data-prefix="+">${s.additions === null ? '—' : '+0'}</div>
          <div class="sub-txt">${s.linesSampled ? `Sampled ${s.linesSampled}` : 'Gross additions'}</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>LINES DELETED</span></div>
          <div class="val coral" data-count="${s.deletions || 0}" data-prefix="-">${s.deletions === null ? '—' : '-0'}</div>
          <div class="sub-txt">Code pruned</div>
        </div>
        <div class="tile c6">
          <div class="lbl"><span>ADDITIONS VS DELETIONS</span><span class="pill">${totalLinesChanged > 0 ? `${addPct}% / ${delPct}%` : 'NO DIFF'}</span></div>
          <div class="split-head"><span style="color:var(--green)">++ Added ${addPct}%</span><span style="color:var(--coral)">-- Deleted ${delPct}%</span></div>
          <div class="split-bar">
            <div class="split-seg" style="width:${addPct}%;background:var(--green)"></div>
            <div class="split-seg" style="width:${delPct}%;background:var(--coral)"></div>
          </div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>NET DELTA</span></div>
          <div class="val blue">${s.netLines === null ? '—' : `${s.netLines >= 0 ? '+' : ''}${fmtCompact(s.netLines)}`}</div>
          <div class="sub-txt">Net lines shipped</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>UNIQUE FILES</span></div>
          <div class="val yellow" data-count="${s.uniqueFiles || 0}">${s.uniqueFiles === null ? '—' : '0'}</div>
          <div class="sub-txt">${s.avgFilesPerCommit ? `${s.avgFilesPerCommit} avg / commit` : 'Files touched'}</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>AVG COMMIT SIZE</span></div>
          <div class="val purple">${s.avgLinesPerCommit !== null && s.avgLinesPerCommit !== undefined ? `${fmt(s.avgLinesPerCommit)} ln` : '—'}</div>
          <div class="sub-txt">Lines per commit</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>POWER DAYS</span></div>
          <div class="val">${fmt(s.daysWith10Plus ?? 0)}</div>
          <div class="sub-txt">Days with 10+ contribs</div>
        </div>
      </div>
    `),

    // 3. DEEP WORK
    slideWrap('#f2cc60', '02 // Deep Work & Endurance', userTag, `
      <div class="bento">
        <div class="tile hero c6 r2">
          <div class="lbl"><span>FOCUSED CODING TIME*</span><span class="pill">~${workdaysEq} WORKDAYS</span></div>
          <div class="hero-num">~${s.estimatedHours}<span style="font-size:.42em">HRS</span></div>
          <p class="sub-txt">Estimated from commit cadence across <strong>${fmt(s.sessions)} coding sessions</strong> (${fmt(s.estimatedMinutes || 0)} total mins).</p>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>SESSIONS</span></div>
          <div class="val yellow">${fmt(s.sessions)}</div>
          <div class="sub-txt">${s.avgCommitsPerSession ?? 0} commits / session</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>AVG SESSION</span></div>
          <div class="val">${fmtDuration(s.avgSessionMinutes || 0)}</div>
          <div class="sub-txt">Per coding block</div>
        </div>
        <div class="tile c6">
          <div class="lbl"><span>LONGEST STREAK</span><span class="pill">${fmt(s.activeWeeks ?? 0)} / 52 WEEKS</span></div>
          <div class="val blue">${fmt(s.longestStreak)} DAYS</div>
          <div class="sub-txt">${esc(streakRangeText)}</div>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>LONGEST SESSION</span></div>
          <div class="val purple">${fmtDuration(s.longestSessionMinutes || 0)}</div>
          <div class="sub-txt">${s.longestSessionCommits ? `${fmt(s.longestSessionCommits)} commits in one stretch` : 'Single stretch'}</div>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>BUSIEST SINGLE DAY</span></div>
          <div class="val yellow">${s.bestDay ? fmt(s.bestDay.count) : '—'}</div>
          <div class="sub-txt">${s.bestDay ? esc(fmtDate(s.bestDay.date)) : '—'}</div>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>LONGEST BREAK</span></div>
          <div class="val coral">${fmt(s.longestBreak ?? 0)} DAYS</div>
          <div class="sub-txt">Longest quiet stretch in ${s.year}</div>
        </div>
      </div>
    `),

    // 4. HEATMAP
    slideWrap('#39d353', '03 // Contribution Graph', `${fmt(s.totalContributions || s.totalCommits)} contributions`, `
      <div class="bento">
        <div class="tile c12">
          <div class="lbl"><span>EVERY DAY, MAPPED // ${s.year}</span><span class="pill">FIRST ${esc(fmtShortDate(s.firstCommitDate))} · LAST ${esc(fmtShortDate(s.lastCommitDate))}</span></div>
          ${heatmapHtml(s)}
        </div>
        <div class="tile c3">
          <div class="lbl"><span>ACTIVE DAYS</span></div>
          <div class="val">${fmt(s.activeDays)}<span style="font-size:.55em;color:var(--muted)">/${totalDaysInYear}</span></div>
          <div class="sub-txt">Days shipped</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>CONSISTENCY</span></div>
          <div class="val yellow">${s.consistencyPercent ?? Math.round((s.activeDays / totalDaysInYear) * 100)}%</div>
          <div class="sub-txt">Of the entire year</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>ACTIVE WEEKS</span></div>
          <div class="val blue">${fmt(s.activeWeeks ?? 0)}<span style="font-size:.55em;color:var(--muted)">/52</span></div>
          <div class="sub-txt">Weeks active</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>BEST DAY</span></div>
          <div class="val purple">${s.bestDay ? fmt(s.bestDay.count) : '—'}</div>
          <div class="sub-txt">${s.bestDay ? esc(fmtDate(s.bestDay.date)) : '—'}</div>
        </div>
      </div>
    `),

    // 5. SEASONS
    slideWrap('#f2cc60', '04 // Seasonal Velocity', `Avg ${fmt(avgMonth)} / month`, `
      <div class="bento">
        <div class="tile c8 r2">
          <div class="lbl"><span>MONTHLY COMMITS // ${s.year}</span><span class="pill">GOLD = PEAK</span></div>
          <div class="month-chart">
            ${s.months.map((m) => `<div class="month-col ${s.bestMonth && m.month === s.bestMonth.month ? 'best' : ''}" title="${esc(MONTH_FULL[m.month - 1])}: ${fmt(m.total)} (${m.activeDays} active days)">
              <span class="month-val">${m.total ? fmtCompact(m.total) : ''}</span>
              <div class="month-wrap"><div class="month-bar" style="--h:${Math.max(3, Math.round((m.total / maxMonth) * 100))}%"></div></div>
              <span class="month-lbl">${m.label}</span>
            </div>`).join('')}
          </div>
        </div>
        <div class="tile hero c4">
          <div class="lbl"><span>PEAK MONTH</span><span class="pill">#1</span></div>
          <h2>${s.bestMonth ? MONTH_FULL[s.bestMonth.month - 1].toUpperCase() : '—'}</h2>
          <p class="sub-txt"><strong>${s.bestMonth ? fmt(s.bestMonth.total) : 0}</strong> commits across ${s.bestMonth ? fmt(s.bestMonth.activeDays) : 0} active days.</p>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>QUIETEST MONTH</span><span class="pill">BEST: ${s.bestQuarter?.label || '—'}</span></div>
          <div class="val blue">${s.quietestMonth ? MONTH_FULL[s.quietestMonth.month - 1] : '—'}</div>
          <div class="sub-txt">${s.quietestMonth ? `${fmt(s.quietestMonth.total)} commits` : '—'}</div>
        </div>
        ${quarters.map((q) => `<div class="tile c3">
          <div class="lbl"><span>${q.label}</span><span class="pill">${q.percent}%</span></div>
          <div class="val ${s.bestQuarter && q.quarter === s.bestQuarter.quarter ? 'yellow' : ''}">${fmtCompact(q.total)}</div>
          <div class="sub-txt">${fmt(q.activeDays || 0)} active days</div>
        </div>`).join('')}
      </div>
    `),

    // 6. CODING CLOCK
    slideWrap('#a371f7', '05 // Circadian Rhythm', `${fmt(s.commitSampleCount || 0)} timestamped commits`, `
      <div class="bento">
        <div class="tile c8">
          <div class="lbl"><span>24-HOUR CODING CLOCK</span><span class="pill">${s.nightPercent}% LATE NIGHT</span></div>
          <div class="clock">
            ${s.hourCounts.map((h) => `<div class="clock-col ${h.hour >= 22 || h.hour < 5 ? 'night' : ''} ${h.hour === s.peakHour ? 'peak' : ''}" title="${fmtHour(h.hour)}: ${fmt(h.count)} commits">
              <div class="clock-bar" style="--h:${Math.max(3, Math.round((h.count / maxHour) * 100))}%"></div>
              <span class="clock-lbl">${h.hour % 4 === 0 ? fmtHour(h.hour).replace(' ', '') : ''}</span>
            </div>`).join('')}
          </div>
          <div class="legend">
            <span><i style="background:var(--yellow)"></i>Peak (${fmtHour(s.peakHour)})</span>
            <span><i style="background:var(--purple)"></i>Late Night (10 PM–4 AM)</span>
            <span><i style="background:var(--green)"></i>Daytime</span>
          </div>
        </div>
        <div class="tile hero c4">
          <div class="lbl"><span>PEAK HOUR</span><span class="pill">9-TO-5: ${s.workHoursPercent ?? 0}%</span></div>
          <div class="hero-num" style="font-size:clamp(2.6rem,4.8vw,4.2rem)">${fmtHour(s.peakHour)}</div>
          <div class="split-head" style="color:var(--ink)"><span>9–5 ${s.workHoursPercent ?? 0}%</span><span>After ${s.afterHoursPercent ?? 0}%</span></div>
          <div class="split-bar">
            <div class="split-seg" style="width:${s.workHoursPercent ?? 0}%;background:#010409"></div>
            <div class="split-seg" style="width:${s.afterHoursPercent ?? 0}%;background:#f0f6fc"></div>
          </div>
          ${s.latestNightCommit ? `<p class="sub-txt" style="margin-top:8px">Latest night: <strong>${esc(fmtShortDate(s.latestNightCommit))} @ ${fmtHour(new Date(s.latestNightCommit).getHours())}</strong></p>` : ''}
        </div>
        ${timeBlocks.map((b, i) => `<div class="tile c3">
          <div class="lbl"><span>${esc(b.label)}</span><span class="pill">${esc(b.range)}</span></div>
          <div class="val ${['yellow', '', 'blue', 'purple'][i]}">${b.percent}%</div>
          <div class="sub-txt">${fmt(b.count)} commits</div>
        </div>`).join('')}
      </div>
    `),

    // 7. LANGUAGES
    slideWrap('#58a6ff', '06 // Language Stack', `${s.languages.length} languages detected`, `
      <div class="bento">
        <div class="tile hero c5">
          <div class="lbl"><span>#1 TOP LANGUAGE</span><span class="pill">${s.languages[0] ? `${s.languages[0].percent.toFixed(0)}% SHARE` : '—'}</span></div>
          <h2>${s.languages[0] ? esc(s.languages[0].name).toUpperCase() : 'NO DATA'}</h2>
          <p class="sub-txt">${s.languages[1] ? `Followed by <strong>${esc(s.languages[1].name)}</strong> (${s.languages[1].percent.toFixed(0)}%).` : 'Primary language for the year.'}</p>
        </div>
        <div class="tile c7">
          <div class="lbl"><span>LINGUIST PROPORTION</span><span class="pill">${esc(s.languagesBasis || 'lines changed')}</span></div>
          ${s.languages.length ? `<div class="split-bar" style="height:26px;margin:12px 0">
            ${s.languages.slice(0, 6).map((l, i) => `<div class="split-seg" title="${esc(l.name)} (${l.percent.toFixed(1)}%)" style="width:${Math.max(2, l.percent).toFixed(1)}%;background:${langColor(l.name, i)}"></div>`).join('')}
          </div>
          <div class="pill-row">${s.languages.slice(0, 5).map((l, i) => `<span class="gh-pill"><i class="swatch" style="background:${langColor(l.name, i)};width:9px;height:9px"></i>${esc(l.name)} <b>${l.percent.toFixed(0)}%</b></span>`).join('')}</div>`
          : '<p class="sub-txt">No language data available.</p>'}
        </div>
        <div class="tile c12">
          <div class="lbl"><span>TOP LANGUAGES BREAKDOWN</span><span class="pill">TOP ${Math.min(6, s.languages.length)}</span></div>
          <div style="margin-top:6px">
            ${barRows(s.languages.slice(0, 6), (l, i) => `<div class="bar-row">
              <span class="bar-name"><i class="swatch" style="background:${langColor(l.name, i)}"></i>${esc(l.name)}</span>
              <span class="bar-track"><span class="bar-fill" style="--w:${l.percent.toFixed(1)}%;--c:${langColor(l.name, i)}"></span></span>
              <span class="bar-val">${l.percent.toFixed(1)}%</span>
            </div>`) || '<p class="sub-txt">No languages detected.</p>'}
          </div>
        </div>
      </div>
    `),

    // 8. SHIPPING STYLE
    slideWrap('#ff7b72', '07 // Shipping Style', `${fmt(totalTyped)} classified`, `
      <div class="bento">
        <div class="tile c8 r2">
          <div class="lbl"><span>COMMIT INTENT MIX</span><span class="pill">BY SUBJECT</span></div>
          <div style="margin-top:8px">
            ${barRows(topTypes, (t) => {
              const pct = Math.round((t.count / totalTyped) * 100);
              const col = TYPE_COLORS[t.name] || '#39d353';
              return `<div class="bar-row">
                <span class="bar-name"><i class="swatch" style="background:${col}"></i>${esc(t.name)}</span>
                <span class="bar-track"><span class="bar-fill" style="--w:${((t.count / maxType) * 100).toFixed(1)}%;--c:${col}"></span></span>
                <span class="bar-val">${fmtCompact(t.count)} <small>${pct}%</small></span>
              </div>`;
            })}
          </div>
        </div>
        <div class="tile hero c4">
          <div class="lbl"><span>TOP CATEGORY</span><span class="pill">${topTypes[0] ? `${Math.round((topTypes[0].count / totalTyped) * 100)}%` : '—'}</span></div>
          <h2>${topTypes[0] ? esc(topTypes[0].name).toUpperCase() : '—'}</h2>
          <p class="sub-txt">${topTypes[0] ? `<strong>${fmt(topTypes[0].count)}</strong> commits classified as ${esc(topTypes[0].name.toLowerCase())}.` : 'No commits classified.'}</p>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>COMMIT CRAFT</span></div>
          <div class="bento-sub-2">
            <div><div class="val yellow">${s.conventionalPercent ?? 0}%</div><div class="sub-txt">Conventional</div></div>
            <div><div class="val blue">${s.avgSubjectLength ?? 0}ch</div><div class="sub-txt">Avg subject</div></div>
          </div>
        </div>
      </div>
    `),

    // 9. OPEN SOURCE (GITHUB & SEED)
    ...(s.source === 'github' || s.source === 'seed' ? [slideWrap('#f778ba', '08 // Open Source & Collaboration', userTag, `
      <div class="bento">
        <div class="tile hero c5 r2">
          <div class="lbl"><span>PULL REQUESTS MERGED</span><span class="pill">${prMergeRate}% MERGE RATE</span></div>
          <div class="hero-num" data-count="${s.pullRequestsMerged}">0</div>
          <p class="sub-txt">Out of <strong>${fmt(s.pullRequestsCreated)} PRs opened</strong> in ${s.year}.</p>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>PRS OPENED</span></div>
          <div class="val blue" data-count="${s.pullRequestsCreated}">0</div>
          <div class="sub-txt">Authored in ${s.year}</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>PR REVIEWS</span></div>
          <div class="val yellow" data-count="${s.reviews}">0</div>
          <div class="sub-txt">${s.reviews ? 'Reviews given' : 'Token = exact'}</div>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>ISSUES CLOSED</span><span class="pill">${issueCloseRate}%</span></div>
          <div class="val" data-count="${s.issuesClosed}">0</div>
          <div class="sub-txt">${fmt(s.issuesCreated)} issues opened</div>
        </div>
        <div class="tile c3">
          <div class="lbl"><span>STARS EARNED</span></div>
          <div class="val yellow">★ ${fmtCompact(s.totalStars)}</div>
          <div class="sub-txt">Across repos</div>
        </div>
        <div class="tile c6">
          <div class="lbl"><span>PUBLIC REPOSITORIES</span></div>
          <div class="val blue">${fmt(s.publicRepos)}</div>
          <div class="sub-txt">Owned public repositories</div>
        </div>
        <div class="tile c6">
          <div class="lbl"><span>COMMUNITY</span></div>
          <div class="val pink">${fmtCompact(s.user?.followers || 0)} <span style="font-size:.55em;color:var(--muted)">followers · ${fmtCompact(s.user?.following || 0)} following</span></div>
          <div class="sub-txt">GitHub network</div>
        </div>
      </div>
    `)] : []),

    // 10. WEEKLY RHYTHM
    slideWrap('#39d353', '09 // Weekly Cadence', `${s.weekendPercent}% weekend`, `
      <div class="bento">
        <div class="tile c8 r2">
          <div class="lbl"><span>COMMITS BY WEEKDAY</span><span class="pill">PURPLE = WEEKEND</span></div>
          <div style="margin-top:8px">
            ${barRows(weekdayOrder, (w) => {
              const isWeekend = w.day === 0 || w.day === 6;
              const isBest = s.bestWeekday && w.day === s.bestWeekday.day;
              const col = isBest ? 'var(--yellow)' : (isWeekend ? 'var(--purple)' : 'var(--green)');
              return `<div class="bar-row">
                <span class="bar-name"><i class="swatch" style="background:${col}"></i>${esc(w.label)}</span>
                <span class="bar-track"><span class="bar-fill" style="--w:${((w.total / maxWeekday) * 100).toFixed(1)}%;--c:${col}"></span></span>
                <span class="bar-val">${fmtCompact(w.total)} <small>${w.activeDays}d</small></span>
              </div>`;
            })}
          </div>
        </div>
        <div class="tile hero c4">
          <div class="lbl"><span>STRONGEST DAY</span><span class="pill">#1</span></div>
          <h2>${s.bestWeekday ? `${esc(s.bestWeekday.label).toUpperCase()}S` : '—'}</h2>
          <p class="sub-txt"><strong>${s.bestWeekday ? fmt(s.bestWeekday.total) : 0}</strong> commits landed on your best day.</p>
        </div>
        <div class="tile c4">
          <div class="lbl"><span>WEEKDAY VS WEEKEND</span></div>
          <div class="split-head"><span style="color:var(--green)">Mon–Fri ${weekdayPercent}%</span><span style="color:var(--purple)">Sat–Sun ${s.weekendPercent}%</span></div>
          <div class="split-bar">
            <div class="split-seg" style="width:${weekdayPercent}%;background:var(--green)"></div>
            <div class="split-seg" style="width:${s.weekendPercent}%;background:var(--purple)"></div>
          </div>
          <div class="sub-txt" style="margin-top:8px">Quietest: <strong>${s.quietestWeekday ? esc(s.quietestWeekday.label) : '—'}</strong> (${s.quietestWeekday ? fmt(s.quietestWeekday.total) : 0})</div>
        </div>
      </div>
    `),

    // 11. HOTSPOTS (PRIVATE)
    slideWrap('#f2cc60', '10 // Hotspots & Vocabulary', 'LOCAL ONLY · PRIVATE', `
      <div class="bento">
        <div class="tile c7 r2">
          <div class="lbl"><span>MOST-EDITED FILES</span><span class="pill">${fmt(s.uniqueFiles || 0)} UNIQUE</span></div>
          <div class="list">
            ${s.topFiles.slice(0, 5).map((f) => `<div class="list-row">
              <div style="min-width:0;flex:1">
                <div class="title">${esc(f.path)}</div>
                <div class="meta">${fmt(f.touches)} touches · ${Math.round((f.touches / topFileTouches) * 100)}% of #1 hotspot</div>
              </div>
              <span class="num">${fmtCompact(f.lines)} ln</span>
            </div>`).join('') || '<p class="sub-txt">No file-level diff data available.</p>'}
          </div>
        </div>
        <div class="tile c5">
          <div class="lbl"><span>COMMIT VOCABULARY</span><span class="pill">TOP WORDS</span></div>
          ${s.favoriteWords.length
            ? `<div class="words">${s.favoriteWords.slice(0, 8).map((w) => `<span class="word">${esc(w.word)} <span>×${fmt(w.count)}</span></span>`).join('')}</div>`
            : '<p class="sub-txt">No commit subjects sampled.</p>'}
        </div>
        <div class="tile c5">
          <div class="lbl"><span>FILE METRICS</span><span class="pill">NEVER ON PNG</span></div>
          <div class="bento-sub-2">
            <div><div class="val yellow">${s.topFiles[0] ? fmt(s.topFiles[0].touches) : '—'}</div><div class="sub-txt">Max touches</div></div>
            <div><div class="val blue">${s.avgFilesPerCommit ?? '—'}</div><div class="sub-txt">Files / commit</div></div>
          </div>
        </div>
      </div>
    `),

    // 12. REPOSITORIES (PRIVATE)
    slideWrap('#58a6ff', '11 // Territory', 'LOCAL ONLY · PRIVATE', `
      <div class="bento">
        <div class="tile hero c4 r2">
          <div class="lbl"><span>REPOSITORIES</span><span class="pill">${fmt(s.reposScanned)} SCANNED</span></div>
          <div class="hero-num">${fmt(s.repoStats.length)}</div>
          <p class="sub-txt"><strong>${topRepoShare}%</strong> of top-repo commits landed in <strong>${esc(s.repoStats[0]?.name || '—')}</strong>.<br/><br/>Repository names stay local only and are anonymized on the share card.</p>
        </div>
        <div class="tile c8 r2">
          <div class="lbl"><span>TOP REPOSITORIES</span><span class="pill">ANONYMIZED ON PNG</span></div>
          <div class="list">
            ${s.repoStats.slice(0, 5).map((r) => {
              const weight = (r.additions + r.deletions) || r.commits || 0;
              const pct = Math.max(4, Math.round((weight / maxRepoWeight) * 100));
              return `<div class="repo-row">
                <div class="repo-top">
                  <span class="repo-name">${esc(r.name)}</span>
                  <span class="repo-stats">
                    <span>${fmt(r.commits)} commits</span>
                    ${r.additions ? `<span class="add">+${fmtCompact(r.additions)}</span>` : ''}
                    ${r.deletions ? `<span class="del">-${fmtCompact(r.deletions)}</span>` : ''}
                    ${r.stars ? `<span class="star">★ ${fmtCompact(r.stars)}</span>` : ''}
                    ${r.language ? `<span class="gh-pill">${esc(r.language)}</span>` : ''}
                  </span>
                </div>
                <div class="repo-bar-wrap"><div class="repo-bar-fill" style="--w:${pct}%"></div></div>
              </div>`;
            }).join('') || '<p class="sub-txt">No repositories found.</p>'}
          </div>
        </div>
      </div>
    `),

    // 13. ARCHETYPE
    slideWrap(esc(p.color), '12 // Developer Archetype', userTag, `
      <div class="bento">
        <div class="tile hero c5 r2">
          <div class="lbl"><span>THE SAGA NAMES YOU</span><span class="pill">${s.year}</span></div>
          <div>
            <div class="seal">${esc(p.title.replace(/^The\s+/i, '').charAt(0) || 'S')}</div>
            <h2>${esc(p.title).toUpperCase()}</h2>
            <p class="sub-txt" style="font-size:.95rem">${esc(p.tagline)}</p>
          </div>
        </div>
        <div class="tile c7">
          <div class="lbl"><span>WHY YOU EARNED THIS</span><span class="pill">4 SIGNALS</span></div>
          <div class="bento-sub-2">
            ${evidence.map((e) => `<div class="tile elev" style="padding:12px 14px">
              <div class="lbl"><span>${esc(e.l)}</span></div>
              <div class="val ${e.c === 'green' ? '' : e.c}">${esc(e.v)}</div>
            </div>`).join('')}
          </div>
        </div>
        <div class="tile c7">
          <div class="lbl"><span>SAGA SIGNATURE</span></div>
          <div class="pill-row">
            <span class="gh-pill"><b>${fmt(s.totalCommits)}</b> commits</span>
            <span class="gh-pill"><b>${esc(s.languages[0]?.name || '—')}</b> #1 language</span>
            <span class="gh-pill"><b>~${s.estimatedHours}h</b> focused time</span>
            <span class="gh-pill"><b>${fmtHour(s.peakHour)}</b> peak hour</span>
          </div>
        </div>
      </div>
    `),

    // 14. PRIVACY-SAFE SHARE CARD
    slideWrap('#39d353', `GITSAGA // ${s.year}`, 'PRIVACY-SAFE SHARE CARD', `
      <div class="bento">
        <div class="tile hero c4">
          <div class="lbl"><span>TOTAL OUTPUT</span></div>
          <div class="hero-num" style="font-size:clamp(2.8rem,5vw,4.2rem)">${fmt(s.totalCommits)}</div>
          <div class="sub-txt"><strong>COMMITS IN ${s.year}</strong></div>
        </div>
        <div class="tile hero c8" style="--ac:${esc(p.color)}">
          <div class="lbl"><span>DEVELOPER ARCHETYPE</span><span class="pill">${s.user?.login ? `@${esc(s.user.login)}` : 'LOCAL'}</span></div>
          <h2>${esc(p.title).toUpperCase()}</h2>
          <div class="sub-txt" style="font-size:.92rem">${esc(p.tagline)}</div>
        </div>
        <div class="tile c7">
          <div class="lbl"><span>KEY METRICS</span><span class="pill">INCLUDED ON PNG</span></div>
          <div class="bento-sub-3">
            <div class="tile elev" style="padding:10px 12px"><div class="lbl"><span>STREAK</span></div><div class="val yellow">${fmt(s.longestStreak)}d</div></div>
            <div class="tile elev" style="padding:10px 12px"><div class="lbl"><span>ACTIVE</span></div><div class="val">${fmt(s.activeDays)}</div></div>
            <div class="tile elev" style="padding:10px 12px"><div class="lbl"><span>TOP LANG</span></div><div class="val blue" style="font-size:1.3rem">${esc(s.languages[0]?.name || '—')}</div></div>
            <div class="tile elev" style="padding:10px 12px"><div class="lbl"><span>FOCUSED*</span></div><div class="val purple">~${s.estimatedHours}h</div></div>
            <div class="tile elev" style="padding:10px 12px"><div class="lbl"><span>PEAK HOUR</span></div><div class="val coral">${esc(fmtHour(s.peakHour))}</div></div>
            <div class="tile elev" style="padding:10px 12px"><div class="lbl"><span>NIGHT</span></div><div class="val pink">${s.nightPercent}%</div></div>
          </div>
        </div>
        <div class="tile c5">
          <div>
            <div class="lbl"><span>ANONYMIZED PROJECTS</span><span class="pill">NAMES HIDDEN</span></div>
            <div style="margin-top:10px">
              ${s.shareProjects.slice(0, 4).map((pr, i) => `<div class="bar-row" style="grid-template-columns:92px 1fr 44px;margin:7px 0">
                <span class="bar-name">${esc(pr.label)}</span>
                <span class="bar-track" style="height:13px"><span class="bar-fill" style="--w:${pr.sharePercent}%;--c:${FALLBACK_COLORS[i % FALLBACK_COLORS.length]}"></span></span>
                <span class="bar-val">${pr.sharePercent}%</span>
              </div>`).join('')}
            </div>
          </div>
          <div>
            <div class="btn-row">
              <button class="btn" id="dlCard" type="button">Download 9:16 PNG</button>
              <button class="btn secondary" id="copySummary" type="button">Copy</button>
            </div>
            <p class="privacy-note">*Estimated from commit gaps · exports crisp 1080×1920 vertical story PNG · repo names hidden.</p>
          </div>
        </div>
      </div>
    `),
  ];

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>GitSaga ${s.year} — Your Year in Code</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;700;800&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<main class="stage">
  <button class="side-nav" id="prevSide" type="button" aria-label="Previous slide">‹</button>
  <div class="phone-frame" id="phoneFrame">
    <header class="story-top">
      <div class="progress" id="progress" role="navigation" aria-label="Story progress"></div>
      <div class="story-meta">
        <span class="story-brand"><span class="brand-dot"></span>GITSAGA ${s.year}</span>
        <div class="story-right">
          <span class="story-pill" id="slideCounter">01 / ${String(slides.length).padStart(2, '0')}</span>
          <button class="jump-share" id="jumpShare" type="button">Share Card</button>
        </div>
      </div>
    </header>
    <div class="deck" id="deck">
      ${slides.join('\n')}
    </div>
    <footer class="story-foot">
      <span>Use ← → keys · Scroll wheel · Click progress bar</span>
      <div class="foot-btns">
        <button class="foot-btn" id="prevFoot" type="button">← Prev</button>
        <button class="foot-btn" id="nextFoot" type="button">Next →</button>
      </div>
    </footer>
  </div>
  <button class="side-nav" id="nextSide" type="button" aria-label="Next slide">›</button>
</main>
<script type="application/json" id="shareData">${JSON.stringify(shareData).replace(/</g, '\\u003c')}</script>
<script>${CLIENT_JS}</script>
</body>
</html>`;
}

module.exports = {
  esc, fmt, fmtCompact, fmtDate, fmtHour, fmtDuration,
  heatmapHtml, buildHtml,
};
