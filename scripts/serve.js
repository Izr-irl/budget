import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.BUDGET_PORT || 4174);
const types = { '.woff2': 'font/woff2', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    // Give the preview its own asset paths, outside older offline cache entries.
    const requestPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const relative = requestPath.replace(/^_preview\//, '') || 'index.html';
    const target = resolve(root, relative);
    if (!target.startsWith(resolve(root) + sep) || relative.split('/').some(part => part.startsWith('.'))) { res.writeHead(403); res.end(); return; }
    const content = await readFile(target);
    res.setHeader('Content-Type', types[extname(target)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(content);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Budget: http://127.0.0.1:${port}`));
