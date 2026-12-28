// Local development server: the site in 'api' mode plus the real API code, with no AWS involved.
// Data is the sample data, kept in backend/.data/dev-db.json. Sign-in is faked: the browser sends
// "Authorization: Dev <e-mail>" and any code is accepted. Never deployed.
//
//   npm run dev            then open http://localhost:8000
//   npm run dev -- --reset to start again from fresh sample data
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeed } from '../js/seed.js';
import { createMemoryRepo } from '../js/shared/memory-repo.js';
import { createApi } from './src/api.js';

const root = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const dataFile = join(root, 'backend', '.data', 'dev-db.json');
const port = Number(process.env.PORT) || 8000;

mkdirSync(dirname(dataFile), { recursive: true });
const db = existsSync(dataFile) && !process.argv.includes('--reset') ? JSON.parse(readFileSync(dataFile, 'utf8')) : buildSeed();
const save = () => writeFileSync(dataFile, JSON.stringify(db));
save();
// E-mails are printed here instead of sent, so nobody receives mail from development.
const mail = async (m) => console.log(`[mail] to ${m.to}: ${m.subject}
       ${m.text} (${m.install ? '/get' : `#/${m.link}`})`);
const deleteSignIn = async (email) => {
  if (process.env.SIGN_IN_DELETE_FAILS) throw new Error('SIGN_IN_DELETE_FAILS is set'); // to see the message
  console.log(`[sign-in] account deleted: ${email}`);
};
const handle = createApi(createMemoryRepo(() => db, save), { mail, deleteSignIn, owners: (process.env.OWNER_EMAILS || '').split(',') });

const CONFIG = `export const config = { mode: 'api', apiUrl: '/api', auth: 'dev', region: '', userPoolClientId: '' };\n`;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
};
const PUBLIC = ['index.html', 'manifest.webmanifest', `assets${sep}`, `css${sep}`, `js${sep}`];

async function body(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

createServer(async (req, res) => {
  const send = (status, type, content) => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(content);
  };
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname.startsWith('/api/')) {
      if (req.method !== 'POST') return send(405, 'application/json', '{"ok":false,"error":"Use POST."}');
      const m = /^Dev (.+)$/.exec(req.headers.authorization || '');
      const r = await handle({ email: m ? m[1].trim().toLowerCase() : '', action: pathname.slice(5), args: await body(req) });
      return send(r.status, 'application/json', JSON.stringify(r.body));
    }
    if (pathname === '/js/config.js') return send(200, TYPES['.js'], CONFIG);
    const rel = normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)).replace(/^[\\/]+/, '');
    if (rel.includes('..') || !PUBLIC.some((p) => rel === p || rel.startsWith(p))) return send(404, 'text/plain', 'Not found');
    return send(200, TYPES[extname(rel)] || 'application/octet-stream', await readFile(join(root, rel)));
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'EISDIR') return send(404, 'text/plain', 'Not found');
    console.error(e);
    return send(500, 'text/plain', 'Server error');
  }
}).listen(port, () => console.log(`SMPW dev server: http://localhost:${port}  (data: ${dataFile})`));
