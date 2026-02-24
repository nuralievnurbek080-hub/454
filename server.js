const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const publicDir = path.join(__dirname, 'public');

const sessions = new Map();

function ensureSession(sessionId) {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, {
      queues: { phone: [], tablet: [] },
      lastStatus: 'Ожидание устройства...',
    });
  }
  return sessions.get(sessionId);
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => {
      if (!data) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(data));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function routeApi(req, res, url) {
  if (url.pathname === '/health' && req.method === 'GET') {
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (url.pathname === '/api/join' && req.method === 'POST') {
    readBody(req)
      .then(({ sessionId, role }) => {
        const session = ensureSession(sessionId);
        session.lastStatus = role === 'phone' ? 'Телефон подключен' : 'Планшет подключен';
        sendJson(res, 200, { ok: true, status: session.lastStatus });
      })
      .catch(() => sendJson(res, 400, { ok: false, error: 'Invalid JSON' }));
    return true;
  }

  if (url.pathname === '/api/send' && req.method === 'POST') {
    readBody(req)
      .then(({ sessionId, to, type, payload }) => {
        const session = ensureSession(sessionId);
        session.queues[to].push({ type, payload, at: Date.now() });
        sendJson(res, 200, { ok: true });
      })
      .catch(() => sendJson(res, 400, { ok: false, error: 'Invalid JSON' }));
    return true;
  }

  if (url.pathname === '/api/poll' && req.method === 'GET') {
    const sessionId = url.searchParams.get('sessionId');
    const role = url.searchParams.get('role');
    const session = ensureSession(sessionId);
    const items = session.queues[role] || [];
    session.queues[role] = [];
    sendJson(res, 200, { ok: true, status: session.lastStatus, items });
    return true;
  }

  return false;
}

function serveStatic(req, res, url) {
  const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
  const filePath = path.normalize(path.join(publicDir, pathname));

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath);
    const contentTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    };

    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (routeApi(req, res, url)) {
    return;
  }

  serveStatic(req, res, url);
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
