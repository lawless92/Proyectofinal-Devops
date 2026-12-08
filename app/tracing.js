// Se carga ANTES que la app (node --require ./tracing.js) para poder instrumentar express y http.
const { NodeSDK } = require('@opentelemetry/sdk-node');
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http');
const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');

// Sondas y scraping: generan ruido (y coste) sin aportar nada en las trazas.
const IGNORED_PATHS = new Set(['/livez', '/readyz', '/health', '/metrics',
  '/api/status', '/style.css', '/dashboard.js', '/favicon.ico']);

function createTraceExporter() {
  if (process.env.APPLICATIONINSIGHTS_CONNECTION_STRING) {
    const { AzureMonitorTraceExporter } = require('@azure/monitor-opentelemetry-exporter');
    return new AzureMonitorTraceExporter();
  }
  // Endpoint configurable con OTEL_EXPORTER_OTLP_ENDPOINT
  const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-grpc');
  return new OTLPTraceExporter();
}

const sdk = new NodeSDK({
  serviceName: process.env.OTEL_SERVICE_NAME || 'devops-nodeapp',
  traceExporter: createTraceExporter(),
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (req) => IGNORED_PATHS.has(req.url.split('?')[0]),
    }),
    new ExpressInstrumentation(),
  ],
});

sdk.start();

module.exports = { shutdownTracing: () => sdk.shutdown() };
