'use strict';

const $ = id => document.getElementById(id);
const fmt = (val, digits = 1) => val == null ? '—' :
  val.toLocaleString('fr-FR', {maximumFractionDigits: digits});
const time = (t, seconds = true) => new Date(t * 1000).toLocaleTimeString('fr-FR',
  {hour:'2-digit', minute:'2-digit', ...(seconds ? {second:'2-digit'} : {})});
const date = t => new Date(t * 1000).toLocaleDateString('fr-FR', {day:'2-digit', month:'2-digit'});
const duration = value => value == null ? '—' : value < 60 ? value + ' s' :
  value < 3600 ? Math.floor(value/60) + ' min ' + value%60 + ' s' :
  Math.floor(value/3600) + ' h ' + Math.floor(value%3600/60) + ' min';
const glyph = name => '<div class="symbol"><svg aria-hidden="true"><use href="#'+name+'"/></svg></div>';
let span = 300, kind = 'all', snapshot, sequence = 0, selected = null, feedbackTimer;
let marking = false;

function metric(id, value, unit) {
  $(id).textContent = value;
  if (value !== '—' && unit) {
    const suffix = document.createElement('small');
    suffix.textContent = unit;
    $(id).append(suffix);
  }
}

function render() {
  const d = snapshot, c = d.config;
  $('state').textContent = {
    up:'Réseau stable', warn:'Réseau à vérifier', down:'Cibles injoignables', unknown:'Mesure indisponible'
  }[d.state];
  $('state').dataset.status = d.state;
  $('mark').disabled = marking;
  $('coverage').textContent = duration(d.samples) + ' de mesures';
  // A single missed second must not disappear behind a rounded 100%.
  const rate = d.availability;
  metric('availability', rate < 100 && rate > 99.995 ? '< 100' : fmt(rate, 2), '%');
  metric('micro', fmt(d.micro));
  metric('mean', fmt(d.mean), 'ms');
  if (d.longest !== null && d.longest < 60) metric('longest', fmt(d.longest), 's');
  else metric('longest', duration(d.longest));
  const o = d.origin;
  const recent = o.kind === 'outage' ? 'coupure de ' + time(o.t) : 'dernière minute';
  $('reason-label').textContent = 'Origine probable · ' + (d.ongoing ? 'incident en cours' : recent);
  $('reason').textContent = o.title;
  $('detail').textContent = d.state === 'unknown' ? 'Pas de mesure récente exploitable. Vérifie le journal de Sentinel.' :
    d.ongoing && rate === 0 ? 'Aucune réponse Internet depuis le début des mesures. Vérifie la connectivité et essaie le mode TCP si les pings sont filtrés.' :
    o.detail;
  $('live').textContent = d.last ? time(d.last) : '—';
  const probes = [
    ['lan', 'wifi', 'Box', c.gateway],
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
    el.querySelector('small').textContent = ip === 'off' ? 'Désactivé' : ip === 'auto' ? 'Automatique' : ip;
    const label = el.querySelector('strong');
    label.textContent = ip === 'off' ? (key === 'lan' ? 'À configurer' : '—') :
      value === null ? '—' : value < 0 ? 'Sans réponse' : fmt(value) + ' ms';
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
    item.querySelector('b').textContent = marker ? 'Lag signalé' :
      (event.ongoing ? 'En cours' : event.duration <= 60 ? 'Microcoupure' : 'Coupure') + ' · ' + duration(event.duration);
    item.querySelector('small').textContent = event.title;
    item.querySelector('time').textContent = date(event.t) + ' · ' + time(event.t);
    item.querySelector('p b').textContent = event.title + '.';
    item.querySelector('p span').textContent = event.detail;
    item.lastChild.textContent = marker ?
      'Minute précédente · ' + event.samples + ' s mesurées · ' + event.lost + ' s sans réponse' +
        (event.peak == null ? '' : ' · Pic à ' + fmt(event.peak) + ' ms') :
      'Début à ' + time(event.t) + ' · ' + duration(event.duration) + ' sans réponse simultanée des deux cibles.';
    box.append(item);
  }
  if (!box.childElementCount) {
    box.innerHTML = '<p class="empty"></p>';
    box.firstChild.textContent = kind === 'marker' ? 'Aucun lag signalé depuis 30 jours.' :
      kind === 'outage' ? 'Aucune coupure mesurée sur 24 h.' : 'Aucune coupure ni aucun signalement pour le moment.';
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
  const left = 44, right = w - 5, top = 9, bottom = h - 25;
  const x = i => left + i / 299 * (right - left);
  const max = Math.max(10, ...d.series.map(s => s[1] || 0));
  const ceiling = Math.ceil(max * 1.15 / 20) * 20;
  const y = ms => bottom - ms / ceiling * (bottom - top);
  function line(x1, y1, x2, y2, key, width = 1) {
    ctx.beginPath(); ctx.strokeStyle = color(key); ctx.lineWidth = width;
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.font = '11px -apple-system, system-ui, sans-serif';
  ctx.textAlign = 'right'; ctx.fillStyle = color('mute');
  for (let k=0; k<=4; k++) {
    const v = ceiling * k/4;
    line(left, y(v), right, y(v), 'line');
    ctx.fillText(v + ' ms', left - 6, y(v) + 3);
  }
  const ticks = w < 400 ? 3 : 5;
  for (let k=0; k<=ticks; k++) {
    ctx.textAlign = k === 0 ? 'left' : k === ticks ? 'right' : 'center';
    ctx.fillText(time(d.first + Math.round((d.now-d.first)*k/ticks), false), x(299*k/ticks), h-4);
  }
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, color('trace') + '4a'); fill.addColorStop(1, color('trace') + '03');
  let group = [];
  function segment() {
    if (!group.length) return;
    ctx.beginPath();
    for (const [i,v] of group) ctx.lineTo(x(i), y(v));
    ctx.lineWidth = 1.9; ctx.strokeStyle = color('trace'); ctx.lineJoin = 'round'; ctx.stroke();
    ctx.lineTo(x(group.at(-1)[0]), bottom); ctx.lineTo(x(group[0][0]), bottom);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    const [i,v] = group.at(-1);
    ctx.beginPath(); ctx.arc(x(i), y(v), 3, 0, 2*Math.PI);
    ctx.fillStyle = color('trace'); ctx.fill(); group = [];
  }
  for (const row of d.series) {
    if (row[1] === null || (group.length && group.at(-1)[0] !== row[0]-1)) segment();
    if (row[1] !== null) group.push(row);
  }
  segment();
  for (const [i,,,loss] of d.series) if (loss) line(x(i),bottom-12,x(i),bottom,'red',3);
  for (const event of d.events) {
    if (event.kind !== 'marker' || event.t < d.first || event.t > d.now) continue;
    const xx = x(Math.floor((event.t-d.first)/d.step));
    ctx.setLineDash([3,3]); line(xx,top,xx,bottom,'blue',1.5); ctx.setLineDash([]);
  }
  if (selected === null) return;
  const i = Math.max(0, Math.min(299, Math.round((selected-left)/(right-left)*299)));
  const row = d.series.find(r => r[0] === i);
  const label = time(d.first + i*d.step) + ' · ' + (!row || !row[4] ? 'Sans mesure' :
    (row[1] === null ? 'Coupure' : fmt(row[1]) + ' ms · max ' + fmt(row[2]) + ' ms') +
    (row[3] ? ' · ' + row[3] + ' s perdues' : ''));
  line(x(i),top,x(i),bottom,'mute');
  const width = Math.min(w,ctx.measureText(label).width+18);
  const xx = Math.max(0, Math.min(w-width,x(i)-width/2));
  ctx.fillStyle = color('ink'); ctx.beginPath(); ctx.roundRect(xx,1,width,25,6); ctx.fill();
  ctx.fillStyle = color('paper'); ctx.textAlign = 'center'; ctx.fillText(label,xx+width/2,17,width-12);
}

function flash(text, error = false) {
  clearTimeout(feedbackTimer);
  $('feedback').textContent = text;
  $('feedback').classList.toggle('error', error);
  $('feedback').hidden = false;
  feedbackTimer = setTimeout(() => $('feedback').hidden = true, 11000);
}

async function request(path, opts = {}) {
  const reply = await fetch('api/' + path, {...opts, signal: AbortSignal.timeout(4500)});
  if (!reply.ok) throw new Error('HTTP ' + reply.status);
  return reply.json();
}

async function refresh() {
  const seq = ++sequence;
  try {
    const data = await request('view/' + span);
    if (seq !== sequence) return;
    snapshot = data;
    render();
  } catch {
    if (seq !== sequence) return;
    $('state').textContent = 'Données non actualisées';
    $('state').dataset.status = 'down';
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
    flash('Lag enregistré à ' + time(r.t) + ' · ' + r.title + '. ' + r.detail);
    kind = 'all'; activate('kind',kind);
    await refresh();
    const item = $('marker'+r.t);
    if (item) { item.open = true; $('events').scrollTop = 0; }
  } catch {
    flash('Enregistrement non confirmé. Vérifie le journal avant de réessayer.',true);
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
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',draw);
document.addEventListener('visibilitychange', () => {if (!document.hidden) refresh();});
refresh();
setInterval(() => {if (!document.hidden) refresh();}, 5000);
