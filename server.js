const http = require("http");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const port = process.env.PORT || 4184;
const states = new Map();
const clients = new Map();

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function safeFilePath(urlPath) {
  const fileName = urlPath === "/" ? "index.html" : decodeURIComponent(urlPath.slice(1));
  const fullPath = path.normalize(path.join(root, fileName));
  return fullPath.startsWith(root) ? fullPath : null;
}

function publish(roomKey, state) {
  const roomClients = clients.get(roomKey);
  if (!roomClients) return;
  const payload = `data: ${JSON.stringify(state)}\n\n`;
  for (const client of roomClients) client.write(payload);
}

function addClient(roomKey, res) {
  if (!clients.has(roomKey)) clients.set(roomKey, new Set());
  clients.get(roomKey).add(res);
  res.on("close", () => {
    clients.get(roomKey)?.delete(res);
    if (clients.get(roomKey)?.size === 0) clients.delete(roomKey);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/api/state") {
    const roomKey = url.searchParams.get("room") || "";
    return sendJson(res, 200, states.get(roomKey) || { roomKey, page: 0, focus: false });
  }

  if (req.method === "GET" && url.pathname === "/api/room") {
    const roomKey = url.searchParams.get("room") || "";
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    addClient(roomKey, res);
    res.write(`data: ${JSON.stringify(states.get(roomKey) || { roomKey, page: 0, focus: false })}\n\n`);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/room") {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 10000) req.destroy();
    });
    req.on("end", () => {
      try {
        const input = JSON.parse(body || "{}");
        const roomKey = String(input.roomKey || "");
        if (!roomKey) return sendJson(res, 400, { error: "roomKey is required" });
        const state = {
          roomKey,
          page: Number.isInteger(input.page) ? input.page : 0,
          focus: Boolean(input.focus),
          updatedAt: Date.now(),
        };
        states.set(roomKey, state);
        publish(roomKey, state);
        sendJson(res, 200, { ok: true });
      } catch {
        sendJson(res, 400, { error: "invalid json" });
      }
    });
    return;
  }

  if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });

  const filePath = safeFilePath(url.pathname);
  if (!filePath) return sendJson(res, 403, { error: "forbidden" });

  fs.readFile(filePath, (error, data) => {
    if (error) {
      fs.readFile(path.join(root, "index.html"), (fallbackError, fallback) => {
        if (fallbackError) return sendJson(res, 404, { error: "not found" });
        res.writeHead(200, { "Content-Type": mime[".html"] });
        res.end(fallback);
      });
      return;
    }
    res.writeHead(200, { "Content-Type": mime[path.extname(filePath)] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(port, () => {
  console.log(`Career lesson app running on port ${port}`);
});
