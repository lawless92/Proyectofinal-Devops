const { shutdownTracing } = require('./tracing');
const { createApp } = require('./app');

const port = Number(process.env.PORT) || 5000;
// Margen para que Kubernetes retire el pod de los endpoints antes de cerrar.
const drainMs = Number(process.env.SHUTDOWN_DELAY_MS ?? 5000);
let ready = true;

const log = (level, msg, extra = {}) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, msg, ...extra }));

const server = createApp({ isReady: () => ready }).listen(port, '0.0.0.0', () =>
  log('info', 'listening', { port }));

function shutdown(signal) {
  if (!ready) return;
  ready = false;
  log('info', 'shutting down', { signal });

  // Salida forzada si algo se cuelga (menor que terminationGracePeriodSeconds).
  setTimeout(() => process.exit(1), drainMs + 10_000).unref();

  setTimeout(() => {
    server.close(async () => {
      try {
        await shutdownTracing(); // envía las trazas pendientes
      } catch (err) {
        log('error', 'tracing shutdown failed', { error: err.message });
      }
      process.exit(0);
    });
  }, drainMs);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
