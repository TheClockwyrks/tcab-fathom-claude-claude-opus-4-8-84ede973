// Minimal static file server that serves the built site under a non-root
// sub-path (/sub/path/), to prove the build works when mounted below the
// origin root — exactly how it is played back. No dependencies.
import { createServer } from "http";
import { readFile, stat } from "fs/promises";
import { join, extname, normalize } from "path";

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webm": "video/webm",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".map": "application/json",
};

export function startServer(root, prefix = "/sub/path", port = 0) {
  const server = createServer(async (req, res) => {
    try {
      let url = decodeURIComponent((req.url || "/").split("?")[0]);
      if (!url.startsWith(prefix)) {
        res.writeHead(404);
        res.end("outside prefix");
        return;
      }
      let rel = url.slice(prefix.length);
      if (rel === "" || rel === "/") rel = "/index.html";
      const path = normalize(join(root, rel));
      if (!path.startsWith(normalize(root))) {
        res.writeHead(403);
        res.end("no");
        return;
      }
      let s;
      try {
        s = await stat(path);
      } catch {
        res.writeHead(404);
        res.end("not found: " + rel);
        return;
      }
      const file = s.isDirectory() ? join(path, "index.html") : path;
      const data = await readFile(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(data);
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  return new Promise((resolve) => {
    server.listen(port, () => {
      const addr = server.address();
      resolve({ server, port: addr.port, base: `http://localhost:${addr.port}${prefix}/` });
    });
  });
}
