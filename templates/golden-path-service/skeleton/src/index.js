const express = require('express');
const client = require('prom-client');

const app = express();
const port = process.env.PORT || 3000;

client.collectDefaultMetrics();
const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
});

app.use((req, res, next) => {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    end({
      method: req.method,
      route: req.route?.path ?? 'unmatched',
      status: res.statusCode,
    });
  });
  next();
});

app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});

// Shows which platform resources were injected (names only, never values).
app.get('/', (_req, res) => {
  const prefixes = ['DB_', 'BUCKET_', 'QUEUE_'];
  const injected = prefixes.filter(p =>
    Object.keys(process.env).some(k => k.startsWith(p)),
  );
  res.json({
    service: '${{ values.name }}',
    cloud: process.env.CLOUD,
    injectedResources: injected.map(p => p.replace(/_$/, '').toLowerCase()),
  });
});

app.listen(port, () => console.log(`${{ values.name }} listening on ${port}`));
