const express = require('express');
const client = require('prom-client');
const { trace } = require('@opentelemetry/api');

const APP_VERSION = process.env.APP_VERSION || 'dev';
const DEPLOY_COLOR = process.env.DEPLOY_COLOR || 'local';
const PROBES = new Set(['/livez', '/readyz', '/health', '/metrics']);

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function createApp({ isReady = () => true } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // Un registro por instancia: evita métricas duplicadas en los tests.
  const register = new client.Registry();
  client.collectDefaultMetrics({ register });

  const labelNames = ['method', 'route', 'status'];
  const requestsTotal = new client.Counter({
    name: 'http_requests_total',
    help: 'Total de peticiones HTTP',
    labelNames,
    registers: [register],
  });
  const requestDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'Latencia de las peticiones HTTP',
    labelNames,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register],
  });
  new client.Gauge({
    name: 'app_build_info',
    help: 'Versión y color desplegados (valor siempre 1)',
    labelNames: ['version', 'color'],
    registers: [register],
  }).set({ version: APP_VERSION, color: DEPLOY_COLOR }, 1);

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    });
    if (PROBES.has(req.path)) return next(); // no contaminan los SLI

    const end = requestDuration.startTimer();
    const traceId = trace.getActiveSpan()?.spanContext().traceId;

    res.on('finish', () => {
      // req.route es la plantilla (/users/:id), no la URL real: cardinalidad acotada.
      const labels = {
        method: req.method,
        route: req.route?.path ?? 'unmatched',
        status: res.statusCode,
      };
      requestsTotal.inc(labels);
      const seconds = end(labels);
      if (process.env.NODE_ENV !== 'test') {
        console.log(JSON.stringify({
          time: new Date().toISOString(),
          level: res.statusCode >= 500 ? 'error' : 'info',
          msg: 'request',
          ...labels,
          duration_ms: Math.round(seconds * 1000),
          trace_id: traceId,
        }));
      }
    });
    next();
  });

  app.get('/', (req, res) => {
    const cards = [
      ['Versión', APP_VERSION],
      ['Color activo', DEPLOY_COLOR],
      ['Runtime', `Node.js ${process.version}`],
    ].map(([title, value]) =>
      `<section><h2>${title}</h2><p>${escapeHtml(value)}</p></section>`).join('');

    res.send(`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DevOps NodeApp</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;
       background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif}
  main{max-width:860px} h1 span{color:#3b82f6}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
  section{background:#1e293b;border:1px solid #334155;border-radius:16px;padding:20px}
  h2{font-size:.75rem;text-transform:uppercase;color:#94a3b8;margin:0}
  section p{font-size:1.4rem;font-weight:700;margin:8px 0 0}
</style>
</head>
<body>
<main>
  <h1>DevOps <span>NodeApp</span></h1>
  <p>Proyecto Final - Pipeline de Despliegue Continuo</p>
  <div class="grid">${cards}</div>
</main>
</body>
</html>`);
  });

  // Liveness: ¿el proceso responde? Si falla, Kubernetes reinicia el pod.
  app.get(['/livez', '/health'], (req, res) => res.json({ status: 'UP' }));

  // Readiness: ¿debe recibir tráfico? Si falla, sale del Service sin reiniciarse.
  app.get('/readyz', (req, res) => {
    const ready = isReady();
    res.status(ready ? 200 : 503).json({ status: ready ? 'READY' : 'NOT_READY' });
  });

  app.get('/metrics', async (req, res) => {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  });

  return app;
}

module.exports = { createApp };