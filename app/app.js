const os = require('node:os');
const path = require('node:path');
const express = require('express');
const client = require('prom-client');
const { trace } = require('@opentelemetry/api');

const APP_VERSION = process.env.APP_VERSION || 'dev';
const DEPLOY_COLOR = process.env.DEPLOY_COLOR || 'local';
// Sondas, scraping y el propio panel no cuentan para los SLI.
const IGNORED = new Set(['/livez', '/readyz', '/health', '/metrics',
  '/api/status', '/style.css', '/dashboard.js', '/favicon.ico']);
const SLO = 99.5; // % de peticiones sin error 5xx
const BUCKET_MS = 5000;
const BUCKETS = 60; // ventana de 5 minutos
const PUBLIC = path.join(__dirname, 'public');

const p95 = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]);
};

// Ventana deslizante en memoria, acotada. Es solo para el panel de este pod;
// la fuente de verdad sigue siendo Prometheus.
function createWindow() {
  const buckets = new Map();
  const prune = (now) => {
    for (const id of buckets.keys()) if (id <= now - BUCKETS) buckets.delete(id);
  };
  return {
    add(status, ms) {
      const now = Math.floor(Date.now() / BUCKET_MS);
      prune(now);
      const b = buckets.get(now) ?? { requests: 0, errors: 0, latencies: [] };
      b.requests += 1;
      if (status >= 500) b.errors += 1;
      if (b.latencies.length < 500) b.latencies.push(ms);
      buckets.set(now, b);
    },
    snapshot() {
      const now = Math.floor(Date.now() / BUCKET_MS);
      prune(now);
      const series = Array.from({ length: BUCKETS }, (_, i) => {
        const b = buckets.get(now - BUCKETS + 1 + i);
        return { requests: b?.requests ?? 0, errors: b?.errors ?? 0, p95: p95(b?.latencies ?? []) };
      });
      const all = [...buckets.values()];
      const requests = all.reduce((n, b) => n + b.requests, 0);
      const errors = all.reduce((n, b) => n + b.errors, 0);
      const availability = requests ? 100 * (1 - errors / requests) : null;
      return {
        requests,
        errors,
        availability,
        budget: requests ? Math.max(0, 100 - (100 * (errors / requests)) / (1 - SLO / 100)) : 100,
        p95: p95(all.flatMap((b) => b.latencies)),
        series,
      };
    },
  };
}

function createApp({ isReady = () => true, demo = process.env.DEMO_MODE === 'true' } = {}) {
  const recent = createWindow();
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
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'",
    });
    if (IGNORED.has(req.path)) return next();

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
      recent.add(res.statusCode, seconds * 1000);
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

  app.get('/', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));
  app.use(express.static(PUBLIC, { index: false }));

  app.get('/api/status', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      version: APP_VERSION,
      color: DEPLOY_COLOR,
      pod: os.hostname(),
      node: process.version,
      uptime: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      ready: isReady(),
      demo,
      slo: SLO,
      ...recent.snapshot(),
    });
  });

  // Solo con DEMO_MODE=true: tráfico y fallos para enseñar métricas y alertas.
  if (demo) {
    app.post('/api/demo/ok', (req, res) => {
      setTimeout(() => res.json({ ok: true }), 10 + Math.random() * 250);
    });
    app.post('/api/demo/error', (req, res) => res.status(500).json({ ok: false }));
  }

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
