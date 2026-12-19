/* A small static file server for the browser tests, on a free local port, with no
   dependencies. It serves the site at the root and again under /earball-lab/, the subpath a
   GitHub Pages project site uses, so both can be checked. Directories serve index.html. */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8'
};

export const SUBPATH = '/earball-lab/';

/* Serves root; resolves with { origin, close() }. */
export function serve(root) {
  const base = root.endsWith(sep) ? root : root + sep;
  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path === SUBPATH.slice(0, -1)) { res.writeHead(301, { Location: SUBPATH }); res.end(); return; }
      if (path.startsWith(SUBPATH)) path = '/' + path.slice(SUBPATH.length);
      let file = normalize(join(root, path));
      if (file + sep !== base && !file.startsWith(base)) { res.writeHead(403); res.end(); return; }
      if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch (e) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
    }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    resolve({ origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) });
  }));
}
