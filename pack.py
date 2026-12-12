"""Package the Vite app build as a standalone Cloudflare test Worker."""
import base64
import gzip
import json
import mimetypes
from pathlib import Path

root = Path(__file__).resolve().parent
dist = root / 'dist'
entry = dist / 'app/index.html'
if not entry.is_file():
    raise SystemExit('Build RideWell with npm run build first.')

# Serve the same app at the root of the test site and at its PWA start URL.
(dist / 'index.html').write_bytes(entry.read_bytes())
content_types = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json',
    '.woff2': 'font/woff2',
}

files = {}
for path in sorted(dist.rglob('*')):
    if path.is_file():
        content_type = content_types.get(path.suffix) or mimetypes.guess_type(path.name)[0]
        encoded = base64.b64encode(gzip.compress(path.read_bytes(), mtime=0)).decode()
        files['/' + path.relative_to(dist).as_posix()] = [
            content_type or 'application/octet-stream', encoded,
        ]

worker = '''export default {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    const aliases = { '/': '/index.html', '/app': '/app/index.html', '/app/': '/app/index.html' };
    const assetPath = Object.hasOwn(aliases, path) ? aliases[path] : path;
    if (!Object.hasOwn(files, assetPath)) return new Response('Not found', { status: 404 });

    const [contentType, data] = files[assetPath];
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    };
    if (request.method === 'HEAD') return new Response(null, { headers });
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
    const body = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
    return new Response(body, { headers });
  },
};
'''
(root / 'worker.mjs').write_text('const files = ' + json.dumps(files) + ';\n' + worker, encoding='utf-8')
