// Rectify 2.0 — minimal dependency-free server.
// Single-page prototype: serves index.html for every route, plus /health.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const INDEX = path.join(__dirname, 'index.html');

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }
  fs.readFile(INDEX, (err, data) => {
    if (err) { res.writeHead(500); return res.end('Server error'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => console.log('Rectify 2.0 running on http://' + HOST + ':' + PORT));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
