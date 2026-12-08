const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

function shape(tag, attrs) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function drawTraffic(series) {
  const max = Math.max(1, ...series.map((b) => b.requests));
  const bars = series.flatMap((b, i) => {
    const ok = ((b.requests - b.errors) / max) * 150;
    const err = (b.errors / max) * 150;
    return [
      shape('rect', { class: 'bar', x: i * 10 + 1, y: 160 - ok, width: 8, height: ok }),
      shape('rect', { class: 'bar err', x: i * 10 + 1, y: 160 - ok - err, width: 8, height: err }),
    ];
  });
  $('traffic').replaceChildren(...bars);
}

function drawLatency(series) {
  const max = Math.max(10, ...series.map((b) => b.p95 ?? 0));
  let d = '';
  let pen = 'M';
  series.forEach((b, i) => {
    if (b.p95 === null) { pen = 'M'; return; } // sin tráfico: hueco, no un cero falso
    const point = `${i * 10 + 5},${155 - (b.p95 / max) * 145}`;
    d += `${pen}${point} `;
    if (pen === 'M') d += `L${point} `;
    pen = 'L';
  });
  $('latency').replaceChildren(shape('path', { class: 'line', d }));
  $('latMax').textContent = `máx. ${max} ms`;
}

const duration = (s) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);

function setStatus(up, text) {
  $('status').className = `pill status ${up ? 'up' : 'down'}`;
  $('status').textContent = text;
}

async function refresh() {
  try {
    const res = await fetch('/api/status', { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(res.status);
    const s = await res.json();
    document.body.dataset.color = s.color;
    setStatus(s.ready, s.ready ? 'Sistema online' : 'Drenando');
    $('color').textContent = s.color;
    $('availability').textContent = s.availability === null ? 'sin datos' : `${s.availability.toFixed(2)} %`;
    $('availability').className = s.availability !== null && s.availability < s.slo ? 'bad' : '';
    $('sloText').textContent = `SLO ${s.slo} %`;
    $('p95').textContent = s.p95 === null ? 'sin datos' : `${s.p95} ms`;
    $('requests').textContent = s.requests;
    $('errors').textContent = `${s.errors} errores 5xx`;
    $('budget').textContent = `${Math.round(s.budget)} %`;
    $('budget').className = s.budget === 0 ? 'bad' : '';
    $('budgetBar').value = s.budget;
    $('pod').textContent = s.pod;
    $('version').textContent = s.version;
    $('node').textContent = `Node.js ${s.node}`;
    $('uptime').textContent = duration(s.uptime);
    $('memory').textContent = `${s.memoryMb} MB`;
    $('demo').hidden = !s.demo;
    $('demoHint').hidden = s.demo;
    drawTraffic(s.series);
    drawLatency(s.series);
  } catch {
    setStatus(false, 'Sin conexión');
  } finally {
    setTimeout(refresh, 2000);
  }
}

document.querySelectorAll('button[data-kind]').forEach((button) => {
  button.addEventListener('click', async () => {
    button.disabled = true;
    const { kind } = button.dataset;
    const count = kind === 'ok' ? 50 : 5;
    await Promise.allSettled(Array.from({ length: count }, () => fetch(`/api/demo/${kind}`, { method: 'POST' })));
    button.disabled = false;
  });
});

refresh();
