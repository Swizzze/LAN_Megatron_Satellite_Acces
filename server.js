const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

// ── HTTP Server ──────────────────────────────────────────────
const server = http.createServer((req, res) => {
  const safePath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(__dirname, safePath);

  // Security: only serve files inside __dirname
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js':   'text/javascript',
    '.css':  'text/css',
    '.ico':  'image/x-icon',
    '.png':  'image/png',
  };

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('404 Not Found'); return; }
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

// ── WebSocket Signaling Server ───────────────────────────────
const wss = new WebSocketServer({ server });
let clients = {}, counter = 1;

const broadcast = (data, excludeId) => {
  const msg = JSON.stringify(data);
  Object.entries(clients).forEach(([id, c]) => {
    if (id !== excludeId && c.ws.readyState === 1) c.ws.send(msg);
  });
};

const sendTo = (toId, data) => {
  const c = clients[toId];
  if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(data));
};

const userList = () =>
  Object.entries(clients).map(([id, c]) => ({ id, name: c.name, avatar: c.avatar }));

const ts = () => new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

wss.on('connection', (ws, req) => {
  const id = String(counter++);
  clients[id] = { ws, name: `User${id}`, avatar: '😊' };
  console.log(`[+] ${id} connected | total: ${Object.keys(clients).length}`);

  ws.send(JSON.stringify({ type: 'welcome', id, users: userList() }));
  broadcast({ type: 'user-joined', id, name: clients[id].name, avatar: clients[id].avatar, users: userList() }, id);

  ws.on('message', raw => {
    let d; try { d = JSON.parse(raw); } catch { return; }
    const c = clients[id];
    if (!c) return;

    switch (d.type) {
      case 'set-profile':
        c.name   = (d.name   || '').slice(0, 24) || c.name;
        c.avatar = (d.avatar || '').slice(0, 8)  || c.avatar;
        broadcast({ type: 'user-update', id, name: c.name, avatar: c.avatar, users: userList() });
        break;

      case 'chat':
        if (!d.message || !d.message.trim()) break;
        broadcast({ type: 'chat', from: id, name: c.name, avatar: c.avatar,
          message: d.message.slice(0, 2000), time: ts() });
        break;

      case 'file':
        if (!d.fileData) break;
        broadcast({ type: 'file', from: id, name: c.name, avatar: c.avatar,
          fileName: (d.fileName||'file').slice(0,100),
          fileType: (d.fileType||'').slice(0,50),
          fileSize: d.fileSize || 0,
          fileData: d.fileData,
          time: ts() });
        break;

      // WebRTC Signaling
      case 'call-request': sendTo(d.to, { type:'call-request', from:id, name:c.name, avatar:c.avatar, callType:d.callType }); break;
      case 'call-accept':  sendTo(d.to, { type:'call-accept',  from:id }); break;
      case 'call-reject':  sendTo(d.to, { type:'call-reject',  from:id }); break;
      case 'call-end':     sendTo(d.to, { type:'call-end',     from:id }); break;
      case 'offer':        sendTo(d.to, { type:'offer',        from:id, offer:d.offer }); break;
      case 'answer':       sendTo(d.to, { type:'answer',       from:id, answer:d.answer }); break;
      case 'ice-candidate':sendTo(d.to, { type:'ice-candidate',from:id, candidate:d.candidate }); break;
    }
  });

  ws.on('close', () => {
    const name = clients[id]?.name;
    delete clients[id];
    console.log(`[-] ${id} (${name}) disconnected | total: ${Object.keys(clients).length}`);
    broadcast({ type: 'user-left', id, name, users: userList() });
  });

  ws.on('error', err => console.error(`[!] WS error ${id}:`, err.message));
});

server.listen(PORT, () => {
  console.log(`\n🚀 LAN COMM running on port ${PORT}\n`);
});
