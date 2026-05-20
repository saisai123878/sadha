// ============================================================
// Vercel Message Relay Broker
// Fixed: Larger payload support, better queue management
// ============================================================

const AUTH_TOKEN = process.env.BROKER_TOKEN || 'BROKER_TOKEN_2026';

let messages = [];
let pending = { controller: [], implant: [] };

module.exports = async (req, res) => {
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
    req.on('data', chunk => body += chunk);
    await new Promise((resolve) => req.on('end', resolve));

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

      // Keep queues manageable — larger limit for chunks
      const MAX_QUEUE = 10000;
      if (pending.controller.length > MAX_QUEUE) pending.controller.shift();
      if (pending.implant.length > MAX_QUEUE) pending.implant.shift();
      if (messages.length > MAX_QUEUE) messages.shift();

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

  res.status(404).json({ error: 'Not found' });
};
