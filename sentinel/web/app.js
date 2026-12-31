'use strict';

const $ = id => document.getElementById(id);
const languageKey = 'sentinel.language';
let messages, language, defaultLanguage, locale;
let stale = false, feedbackReport;

function tr(key, values = {}) {
  return messages[key][language].replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

function diagnostic(report, field) {
  // Unknown legacy reports still have their original plain text.
  const key = report.code + '.' + field;
  return messages[key] ? tr(key) : report[field];
}

function setLanguage(next) {
  language = next;
  locale = language === 'fr' ? 'fr-FR' : 'en-US';
  document.documentElement.lang = language;
  document.querySelectorAll('[data-i18n]').forEach(el => el.textContent = tr(el.dataset.i18n));
  document.querySelectorAll('[data-label]').forEach(el => el.setAttribute('aria-label', tr(el.dataset.label)));
  document.querySelectorAll('[data-language]').forEach(button => {
    button.disabled = false;
    button.title = button.getAttribute('aria-label') +
      (button.dataset.language === defaultLanguage ? ' · ' + tr('defaultLanguage') : '');
  });
  activate('language', language);
  if (snapshot) render();
  else {
    $('state').textContent = tr('connecting');
    $('coverage').textContent = tr('waiting');
    $('reason').textContent = tr('analyzing');
  }
  if (stale) showStale();
  if (!$('feedback').hidden) renderFeedback();
}

function useDefault(value) {
  defaultLanguage = value;
  let override;
  try {
    override = localStorage.getItem(languageKey);
    if (override === value) localStorage.removeItem(languageKey);
  } catch { /* Storage may be blocked in Ingress. */ }
  setLanguage(['en','fr'].includes(override) ? override : defaultLanguage);
}

document.querySelectorAll('[data-language]').forEach(button => button.onclick = () => {
  const next = button.dataset.language;
  try {
    if (next === defaultLanguage) localStorage.removeItem(languageKey);
    else localStorage.setItem(languageKey, next);
  } catch { /* Keep the selection for this page even without storage. */ }
  setLanguage(next);
});

const fmt = (val, digits = 1) => val == null ? '—' :
  val.toLocaleString(locale, {maximumFractionDigits: digits});
const time = (t, seconds = true) => new Date(t * 1000).toLocaleTimeString(locale,
  {hour:'2-digit', minute:'2-digit', hourCycle:'h23', ...(seconds ? {second:'2-digit'} : {})});
const date = t => new Date(t * 1000).toLocaleDateString(locale, {day:'2-digit', month:'2-digit'});
const duration = value => value == null ? '—' : value < 60 ? value + ' s' :
  value < 3600 ? Math.floor(value/60) + ' min ' + value%60 + ' s' :
  Math.floor(value/3600) + ' h ' + Math.floor(value%3600/60) + ' min';
const glyph = name => '<div class="symbol"><svg aria-hidden="true"><use href="#'+name+'"/></svg></div>';
let span = 300, kind = 'all', snapshot, sequence = 0, selected = null, feedbackTimer;
let marking = false;

function metric(id, value, unit) {
  const field = $(id);
  field.textContent = value;
  field.classList.remove('compound');
  if (value !== '—' && unit) {
    const suffix = document.createElement('small');
    suffix.textContent = unit;
    field.append(suffix);
  }
}

function incidentDuration(seconds) {
  if (seconds == null || seconds < 60) return metric('longest', fmt(seconds), 's');
  const field = $('longest');
  const divisor = seconds < 3600 ? 60 : 3600;
  const rest = divisor === 60 ? seconds % 60 : Math.floor(seconds % 3600 / 60);
  metric('longest', fmt(Math.floor(seconds / divisor)), divisor === 60 ? 'min' : 'h');
  if (!rest) return;
  const unit = document.createElement('small');
  unit.textContent = divisor === 60 ? 's' : 'min';
  field.classList.add('compound');
  field.append(String(rest), unit);
}

function render() {
  const d = snapshot, c = d.config;
  $('state').textContent = tr('state.' + d.state);
  $('state').dataset.status = d.state;
  $('mark').disabled = marking;
  $('coverage').textContent = tr('coverage', {duration:duration(d.samples)});
  // A single missed second must not disappear behind a rounded 100%.
  const rate = d.availability;
  metric('availability', rate < 100 && rate > 99.995 ? '< 100' : fmt(rate, 2), '%');
  metric('micro', fmt(d.micro));
  metric('mean', fmt(d.mean), 'ms');
  incidentDuration(d.longest);
  const o = d.origin;
  const recent = o.kind === 'outage' ? tr('outageTime', {time:time(o.t)}) : tr('lastMinute');
  $('reason-label').textContent = d.ongoing ? tr('activeIncident') : recent;
  $('reason').textContent = diagnostic(o, 'title');
  $('detail').textContent = d.state === 'unknown' ? tr('noRecent') :
    d.ongoing && rate === 0 ? tr('neverUp') : diagnostic(o, 'detail');
  $('live').textContent = d.last ? time(d.last) : '—';
  const probes = [
    ['lan', 'wifi', tr('router'), c.gateway],
    ['a', 'globe', 'Internet 1', c.target_a],
    ['b', 'globe', 'Internet 2', c.target_b],
    ['dns', 'dns', 'DNS', c.dns_server]
  ];
  $('probes').replaceChildren();
  for (const [key, icon, name, ip] of probes) {
    const el = document.createElement('div'), value = d.probes[key];
    el.className = 'probe';
    el.innerHTML = glyph(icon) + '<div><b></b><small></small></div><strong></strong>';
    el.querySelector('b').textContent = name;
    el.querySelector('small').textContent = ip === 'off' || ip === 'auto' ? tr(ip) : ip;
    const label = el.querySelector('strong');
    label.textContent = ip === 'off' ? (key === 'lan' ? tr('configure') : '—') :
      value === null ? '—' : value < 0 ? tr('noReply') : fmt(value) + ' ms';
    if (value !== null && ip !== 'off') label.dataset.status =
      value < 0 ? 'down' : value >= c.latency_alert_ms ? 'warn' : 'up';
    $('probes').append(el);
  }
  draw();
  journal();
}

function journal() {
  const box = $('events');
  const open = new Set([...box.querySelectorAll('details[open]')].map(e => e.id));
  const pos = box.scrollTop;
  const focused = document.activeElement?.closest('.event')?.id;
  box.replaceChildren();
  for (const event of snapshot.events.filter(e => kind === 'all' || kind === e.kind)) {
    const marker = event.kind === 'marker';
    const item = document.createElement('details');
    item.id = event.kind + event.t;
    item.className = 'event ' + event.kind;
    item.open = open.has(item.id);
    item.innerHTML = '<summary class="event-line">' + glyph(marker ? 'flag' : 'loss') +
      '<b></b><small></small><time></time></summary><p><b></b> <span></span></p><p></p>';
    item.querySelector('b').textContent = marker ? tr('reported') :
      tr(event.ongoing ? 'ongoing' : event.duration <= 60 ? 'shortOutage' : 'outage') + ' · ' + duration(event.duration);
    const title = diagnostic(event, 'title');
    item.querySelector('small').textContent = title;
    item.querySelector('time').textContent = date(event.t) + ' · ' + time(event.t);
    item.querySelector('p b').textContent = title + '.';
    item.querySelector('p span').textContent = diagnostic(event, 'detail');
    item.lastChild.textContent = marker ?
      tr('previousMinute', event) + (event.peak == null ? '' : ' · ' + tr('peak', {value:fmt(event.peak)})) :
      tr('outageSummary', {time:time(event.t), duration:duration(event.duration)});
    box.append(item);
  }
  if (!box.childElementCount) {
    box.innerHTML = '<p class="empty"></p>';
    box.firstChild.textContent = tr('empty.' + kind);
  }
  if (focused && $(focused)) $(focused).querySelector('summary').focus({preventScroll:true});
  box.scrollTop = pos;
}

function draw() {
  if (!snapshot) return;
  const d = snapshot, canvas = $('chart'), ctx = canvas.getContext('2d');
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
  if (!w || !h) return;
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  ctx.scale(ratio, ratio);
  const css = getComputedStyle(document.documentElement);
  const color = key => css.getPropertyValue('--' + key).trim();
  const max = Math.max(10, ...d.series.map(s => s[1] || 0));
  const ceiling = Math.ceil(max * 1.15 / 20) * 20;
  ctx.font = '400 11px ' + color('mono');
  const left = Math.ceil(ctx.measureText(ceiling + ' ms').width) + 12;
  const right = w - 8, top = 12, bottom = h - 32;
  const x = i => left + i / 299 * (right - left);
  const y = ms => bottom - ms / ceiling * (bottom - top);
  function line(x1, y1, x2, y2, key, width = 1) {
    ctx.beginPath(); ctx.strokeStyle = color(key); ctx.lineWidth = width;
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.textAlign = 'right'; ctx.fillStyle = color('mute');
  for (let k=0; k<=4; k++) {
    const v = ceiling * k/4;
    const yy = Math.round(y(v)) + .5;
    line(left, yy, right, yy, k === 0 ? 'rim' : 'line');
    line(left-4, yy, left, yy, 'rim');
    ctx.fillText(v + ' ms', left - 10, yy + 4);
  }
  const seconds = d.step === 1;
  const ticks = seconds ? (w < 340 ? 2 : w < 540 ? 3 : 5) : (w < 400 ? 3 : 6);
  for (let k=0; k<=ticks*5; k++) {
    const xx = Math.round(x(299*k/(ticks*5))) + .5;
    const major = k % 5 === 0;
    line(xx,bottom,xx,bottom+(major ? 6 : 3),'rim');
    if (major) {
      ctx.setLineDash([2,4]);
      line(xx,top,xx,bottom,'line');
      ctx.setLineDash([]);
    }
  }
  for (let k=0; k<=ticks; k++) {
    ctx.textAlign = k === 0 ? 'left' : k === ticks ? 'right' : 'center';
    ctx.fillText(time(d.first + Math.round((d.now-d.first)*k/ticks), seconds), x(299*k/ticks), h-6);
  }
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, color('trace') + '35'); fill.addColorStop(1, color('trace') + '03');
  let group = [];
  function segment() {
    if (!group.length) return;
    ctx.beginPath();
    for (const [i,v] of group) ctx.lineTo(x(i), y(v));
    ctx.lineWidth = 1.75; ctx.strokeStyle = color('trace'); ctx.lineJoin = 'round'; ctx.stroke();
    ctx.lineTo(x(group.at(-1)[0]), bottom); ctx.lineTo(x(group[0][0]), bottom);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    const [i,v] = group.at(-1);
    if (group.length === 1 || i === d.series.at(-1)[0]) {
      ctx.beginPath(); ctx.arc(x(i), y(v), 3.5, 0, 2*Math.PI);
      ctx.fillStyle = color('trace'); ctx.fill();
      ctx.strokeStyle = color('paper'); ctx.lineWidth = 1.5; ctx.stroke();
    }
    group = [];
  }
  for (const row of d.series) {
    if (row[1] === null || (group.length && group.at(-1)[0] !== row[0]-1)) segment();
    if (row[1] !== null) group.push(row);
  }
  segment();
  for (const [i,,,loss] of d.series) if (loss) line(x(i),bottom-12,x(i),bottom,'red',Math.max(3,x(1)-left));
  for (const event of d.events) {
    if (event.kind !== 'marker' || event.t < d.first || event.t > d.now) continue;
    const xx = x(Math.floor((event.t-d.first)/d.step));
    ctx.setLineDash([4,4]); line(xx,top,xx,bottom,'flag',1.5); ctx.setLineDash([]);
    ctx.fillStyle = color('flag');
    ctx.beginPath(); ctx.moveTo(xx-4,top-4); ctx.lineTo(xx+4,top-4);
    ctx.lineTo(xx,top+2); ctx.fill();
  }
  if (selected === null) return;
  const i = Math.max(0, Math.min(299, Math.round((selected-left)/(right-left)*299)));
  const row = d.series.find(r => r[0] === i);
  const parts = [time(d.first + i*d.step)];
  if (!row || !row[4]) parts.push(tr('noData'));
  else {
    parts.push(row[1] === null ? tr('outage') : fmt(row[1]) + ' ms');
    if (d.step > 1 && row[1] !== null) parts.push('max ' + fmt(row[2]) + ' ms');
    if (row[3]) parts.push(tr('lost', {seconds:row[3]}));
  }
  const label = parts.join(' · ');
  line(x(i),top,x(i),bottom,'mute');
  const lines = ctx.measureText(label).width+16 > w ?
    [parts.slice(0,2).join(' · '),parts.slice(2).join(' · ')] : [label];
  const width = Math.min(w, Math.max(...lines.map(s=>ctx.measureText(s).width))+16);
  const xx = Math.max(0, Math.min(w-width,x(i)-width/2));
  ctx.fillStyle = color('ink'); ctx.beginPath(); ctx.roundRect(xx,0,width,8+16*lines.length,4); ctx.fill();
  ctx.fillStyle = color('paper'); ctx.textAlign = 'center';
  lines.forEach((s,j) => ctx.fillText(s,xx+width/2,16+j*16,width-12));
}

function renderFeedback() {
  const r = feedbackReport;
  $('feedback').textContent = r ? tr('saved', {time:time(r.t)}) + ' · ' +
    diagnostic(r, 'title') + '. ' + diagnostic(r, 'detail') : tr('failed');
}

function flash(report) {
  clearTimeout(feedbackTimer);
  feedbackReport = report;
  renderFeedback();
  $('feedback').classList.toggle('error', !report);
  $('feedback').hidden = false;
  feedbackTimer = setTimeout(() => $('feedback').hidden = true, 11000);
}

async function request(path, opts = {}) {
  const reply = await fetch('api/' + path, {...opts, signal: AbortSignal.timeout(4500)});
  if (!reply.ok) throw new Error('HTTP ' + reply.status);
  return reply.json();
}

function showStale() {
  stale = true;
  $('state').textContent = messages ? tr('stale') : 'Connexion impossible / Connection failed';
  $('state').dataset.status = 'down';
}

async function refresh() {
  const seq = ++sequence;
  try {
    if (!messages) {
      const bundle = await request('translations');
      if (seq !== sequence) return;
      messages = bundle.messages;
      useDefault(bundle.language);
    }
    const data = await request('view/' + span);
    if (seq !== sequence) return;
    stale = false;
    snapshot = data;
    if (data.config.language !== defaultLanguage) useDefault(data.config.language);
    else render();
  } catch {
    if (seq !== sequence) return;
    showStale();
  }
}

function activate(group,value) {
  document.querySelectorAll('[data-'+group+']').forEach(el =>
    el.setAttribute('aria-pressed',String(el.dataset[group] === String(value))));
}
$('mark').onclick = async () => {
  $('mark').disabled = marking = true;
  try {
    const r = await request('mark',{method:'POST',headers:{'X-Sentinel':'mark'}});
    flash(r);
    kind = 'all'; activate('kind',kind);
    await refresh();
    const item = $('marker'+r.t);
    if (item) { item.open = true; $('events').scrollTop = 0; }
  } catch {
    flash(null);
  } finally {
    setTimeout(() => $('mark').disabled = marking = false,3000);
  }
};
document.querySelectorAll('[data-span]').forEach(el => el.onclick = () => {
  span = Number(el.dataset.span); selected = null; activate('span', span); refresh();
});
document.querySelectorAll('[data-kind]').forEach(el => el.onclick = () => {
  kind = el.dataset.kind; activate('kind',kind); if (snapshot) journal();
});
$('chart').onpointermove = $('chart').onpointerdown = e => {selected=e.offsetX; draw();};
$('chart').onpointerleave = e => {if (e.pointerType === 'mouse') {selected=null; draw();}};
new ResizeObserver(draw).observe($('chart'));
document.fonts.ready.then(draw);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',draw);
document.addEventListener('visibilitychange', () => {if (!document.hidden) refresh();});
refresh();
setInterval(() => {if (!document.hidden) refresh();}, 5000);
