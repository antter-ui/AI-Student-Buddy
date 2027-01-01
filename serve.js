// Local server: node serve.js
// Put OPENROUTER_API_KEY=... in a .env file to use the AI features locally.

const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 4173;
const MIME = { html: 'text/html', css: 'text/css', js: 'application/javascript', json: 'application/json', svg: 'image/svg+xml', ico: 'image/x-icon', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' };
const API = { '/api/chat': './api/chat', '/api/embeddings': './api/embeddings' };

try {
    for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
        const match = line.match(/^\s*(\w+)\s*=\s*(.*?)\s*$/);
        if (match) process.env[match[1]] ??= match[2].replace(/^(["'])(.*)\1$/, '$2');
    }
} catch { /* no .env file */ }

// Runs a Vercel-style handler
async function runApi(file, req, res) {
    res.status = code => { res.statusCode = code; return res; };
    res.json = data => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); return res; };
    const parts = [];
    for await (const part of req) parts.push(part);
    try { req.body = JSON.parse(Buffer.concat(parts).toString() || 'null'); } catch { req.body = null; }
    await require(file)(req, res);
}

http.createServer((req, res) => {
    let url;
    try { url = path.posix.normalize(decodeURIComponent(req.url.split('?')[0])); } catch { url = '/.'; }

    if (API[url]) {
        runApi(API[url], req, res).catch(error => { console.error(error); res.statusCode = 500; res.end(); });
        return;
    }

    // Never serve .env, .git, server code or anything outside this folder
    const file = path.join(__dirname, url === '/' ? 'index.html' : url);
    const isPrivate = /(^|[\\/])\./.test(url) || url.startsWith('/api/') || !file.startsWith(__dirname + path.sep);
    if (isPrivate) { res.writeHead(404).end(); return; }

    fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(err.code === 'ENOENT' ? 404 : 500).end(); return; }
        const ext = path.extname(file).slice(1).toLowerCase();
        res.writeHead(200, { 'Content-Type': (MIME[ext] || 'application/octet-stream') + '; charset=utf-8' }).end(data);
    });
}).listen(PORT, () => console.log(`StudyMate AI Server: http://localhost:${PORT}`));
