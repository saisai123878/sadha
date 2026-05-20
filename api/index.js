// ============================================================
// Vercel Message Relay Broker
// No WebSocket, no Ably — uses HTTP polling
// Deploy this to Vercel as api/index.js
// ============================================================

const AUTH_TOKEN = process.env.BROKER_TOKEN || 'BROKER_TOKEN_2026';

// In-memory message store
let messages = [];
let pending = { controller: [], implant: [] };

module.exports = async (req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  // ---- Health check ----
  if (pathname === '/' || pathname === '/api/health') {
    res.status(200).json({
      status: 'ok',
      totalMessages: messages.length,
      pendingController: pending.controller.length,
      pendingImplant: pending.implant.length
    });
    return;
  }

  // ---- POST /api/send — Send a message ----
  if (pathname === '/api/send' && req.method === 'POST') {
    let body = '';
    await new Promise((resolve) => {
      req.on('data', chunk => body += chunk);
      req.on('end', resolve);
    });

    try {
      const data = JSON.parse(body);

      if (data.token !== AUTH_TOKEN) {
        res.status(403).json({ error: 'Invalid token' });
        return;
      }

      const message = data.message;
      const role = data.role;

      if (!message || !role) {
        res.status(400).json({ error: 'Missing message or role' });
        return;
      }

      messages.push({
        message: message,
        role: role,
        timestamp: Date.now()
      });

      // Route to opposite role's queue
      if (role === 'controller') {
        pending.implant.push(message);
      } else {
        pending.controller.push(message);
      }

      // Keep queues small
      if (pending.controller.length > 100) pending.controller.shift();
      if (pending.implant.length > 100) pending.implant.shift();
      if (messages.length > 1000) messages.shift();

      res.status(200).json({ status: 'ok', messageId: message.id });
    } catch (e) {
      res.status(400).json({ error: 'Invalid JSON: ' + e.message });
    }
    return;
  }

  // ---- GET /api/poll — Poll for messages ----
  if (pathname === '/api/poll') {
    const token = url.searchParams.get('token');
    const role = url.searchParams.get('role');

    if (token !== AUTH_TOKEN || !role) {
      res.status(403).json({ error: 'Invalid token or missing role' });
      return;
    }

    let queue;
    if (role === 'controller') {
      queue = pending.controller;
      pending.controller = [];
    } else if (role === 'implant') {
      queue = pending.implant;
      pending.implant = [];
    } else {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }

    res.status(200).json({
      messages: queue,
      count: queue.length,
      timestamp: Date.now()
    });
    return;
  }

  // ---- 404 ----
  res.status(404).json({ error: 'Not found' });
};
