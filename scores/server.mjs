// The score service: GET /scores, POST /scores, GET /health. Node's standard library only.
import { createServer } from 'node:http';
import { Store } from './store.mjs';

const store = new Store(process.env.SCORES_FILE ?? '/data/scores.json');

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(text);
}

const server = createServer((req, res) => {
  const path = (req.url ?? '').split('?')[0];
  if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });
  if (req.method === 'GET' && path === '/scores') return send(res, 200, store.scores);
  if (req.method === 'POST' && path === '/scores') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (part) => {
      body += part;
      if (body.length > 1024) req.destroy(); // a score is three short fields
    });
    req.on('end', () => {
      try {
        const place = store.add(JSON.parse(body));
        send(res, 200, { place });
      } catch (error) {
        send(res, 400, { error: error instanceof SyntaxError ? 'the body is not JSON' : error.message });
      }
    });
    return undefined;
  }
  return send(res, 404, { error: 'not found' });
});

server.listen(8080, '0.0.0.0', () => console.log('scores on 8080'));

// Process 1 in a container gets no default signal action: stop on purpose when Docker asks.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
