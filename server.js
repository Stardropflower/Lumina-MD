'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { spawn, execFile } = require('child_process');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const NODE_MODULES = path.join(ROOT_DIR, 'node_modules');
const DEMO_FILE = path.join(ROOT_DIR, 'demo.md');
const RUNTIME_FILE = path.join(ROOT_DIR, '.runtime.json');
const RECENT_FILE = path.join(ROOT_DIR, '.recent.json');

const ALLOWED_TEXT_EXTS = new Set(['.md', '.markdown', '.mdown', '.mkd', '.mkdn', '.mdwn', '.txt', '.qmd', '.rmd']);
const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.venv', 'venv', '__pycache__',
  '.idea', '.vscode', 'dist', 'build', 'target', '.next', '.nuxt', 'out',
  '$RECYCLE.BIN', 'System Volume Information'
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

function getMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStaticFile(res, filePath, cacheControl = 'public, max-age=3600') {
  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': getMime(filePath),
      'Content-Length': stats.size,
      'Cache-Control': cacheControl
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function safeJoin(baseDir, subPath) {
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, subPath);
  if (target !== resolvedBase && !target.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return target;
}

// --- Recent files store ---
function loadRecent() {
  try {
    if (!fs.existsSync(RECENT_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(RECENT_FILE, 'utf8'));
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && typeof item.path === 'string' && fs.existsSync(item.path));
  } catch {
    return [];
  }
}

function recordRecent(filePath) {
  try {
    const abs = path.resolve(filePath);
    if (abs.toLowerCase() === DEMO_FILE.toLowerCase()) return;
    const list = loadRecent().filter((item) => item.path.toLowerCase() !== abs.toLowerCase());
    list.unshift({
      path: abs,
      name: path.basename(abs),
      dir: path.dirname(abs),
      openedAt: Date.now()
    });
    fs.writeFileSync(RECENT_FILE, JSON.stringify(list.slice(0, 20), null, 2), 'utf8');
  } catch {
    // ignore persistence errors
  }
}

function removeRecent(targetPath) {
  try {
    if (!targetPath) {
      fs.writeFileSync(RECENT_FILE, '[]', 'utf8');
      return [];
    }
    const norm = path.resolve(targetPath).toLowerCase();
    const list = loadRecent().filter((item) => item.path.toLowerCase() !== norm);
    fs.writeFileSync(RECENT_FILE, JSON.stringify(list, null, 2), 'utf8');
    return list;
  } catch {
    return [];
  }
}

// --- Directory tree scanning ---
function scanMarkdownTree(dirPath, maxDepth = 4, state = { count: 0, maxCount: 600 }) {
  const absDir = path.resolve(dirPath);
  function walk(currentDir, depth) {
    if (depth > maxDepth || state.count >= state.maxCount) return [];
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const dirs = [];
    const files = [];

    for (const entry of entries) {
      if (state.count >= state.maxCount) break;
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;

      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const children = walk(fullPath, depth + 1);
        if (children.length > 0) {
          dirs.push({
            type: 'dir',
            name: entry.name,
            path: fullPath,
            children
          });
        }
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ALLOWED_TEXT_EXTS.has(ext)) {
          state.count++;
          files.push({
            type: 'file',
            name: entry.name,
            path: fullPath
          });
        }
      }
    }

    const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
    dirs.sort((a, b) => collator.compare(a.name, b.name));
    files.sort((a, b) => collator.compare(a.name, b.name));
    return [...dirs, ...files];
  }

  return {
    root: absDir,
    name: path.basename(absDir) || absDir,
    items: walk(absDir, 0),
    truncated: state.count >= state.maxCount
  };
}

// --- Native Windows file/folder dialogs via PowerShell ---
function runPowerShellDialog(psScript) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded],
      { windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        resolve((stdout || '').trim());
      }
    );
  });
}

async function pickWindowsFile(initialDir) {
  const safeInitial = initialDir && fs.existsSync(initialDir)
    ? initialDir.replace(/'/g, "''")
    : '';
  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-32000, -32000)
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.ShowInTaskbar = $false
$owner.Show()
$owner.Activate()
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = '选择 Markdown 文档 - Lumina MD'
$dlg.Filter = 'Markdown 文件 (*.md;*.markdown;*.mdown;*.mkd)|*.md;*.markdown;*.mdown;*.mkd|文本文件 (*.txt)|*.txt|所有文件 (*.*)|*.*'
$dlg.Multiselect = $false
${safeInitial ? `$dlg.InitialDirectory = '${safeInitial}'` : ''}
$result = $dlg.ShowDialog($owner)
$owner.Close()
$owner.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dlg.FileName
}
`;
  const selected = await runPowerShellDialog(script);
  return selected || null;
}

async function pickWindowsFolder(initialDir) {
  const safeInitial = initialDir && fs.existsSync(initialDir)
    ? initialDir.replace(/'/g, "''")
    : '';
  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-32000, -32000)
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.ShowInTaskbar = $false
$owner.Show()
$owner.Activate()
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '选择包含 Markdown 文档的文件夹 - Lumina MD'
$dlg.ShowNewFolderButton = $false
${safeInitial ? `$dlg.SelectedPath = '${safeInitial}'` : ''}
$result = $dlg.ShowDialog($owner)
$owner.Close()
$owner.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dlg.SelectedPath
}
`;
  const selected = await runPowerShellDialog(script);
  return selected || null;
}

// --- Live File Watchers (SSE) ---
function handleWatchSSE(req, res, targetPath) {
  if (!targetPath || !fs.existsSync(targetPath)) {
    res.writeHead(404);
    res.end();
    return;
  }

  const absTarget = path.resolve(targetPath);
  const dir = path.dirname(absTarget);
  const fileName = path.basename(absTarget).toLowerCase();

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive'
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ path: absTarget })}\n\n`);

  let lastMtime = 0;
  try {
    lastMtime = fs.statSync(absTarget).mtimeMs;
  } catch { /* ignore */ }

  let debounceTimer = null;
  let watcher = null;

  const notifyChange = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      try {
        const stat = fs.statSync(absTarget);
        if (stat.mtimeMs !== lastMtime) {
          lastMtime = stat.mtimeMs;
          res.write(`event: change\ndata: ${JSON.stringify({ path: absTarget, mtimeMs: stat.mtimeMs })}\n\n`);
        }
      } catch {
        // file might be mid-atomic-replace; ignore transiently
      }
    }, 140);
  };

  try {
    watcher = fs.watch(dir, { persistent: false }, (_eventType, changedName) => {
      if (!changedName || changedName.toLowerCase() === fileName) {
        notifyChange();
      }
    });
    watcher.on('error', () => { /* ignore watcher errors */ });
  } catch {
    // Fallback if dir cannot be watched
  }

  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearTimeout(debounceTimer);
    clearInterval(keepAlive);
    if (watcher) {
      try { watcher.close(); } catch { /* ignore */ }
    }
  });
}

// --- HTTP Request Router ---
async function handleRequest(req, res) {
  const parsedUrl = new URL(req.url, 'http://127.0.0.1');
  const pathname = parsedUrl.pathname;

  // Health check
  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, app: 'lumina-md', version: '1.0.0', demoPath: DEMO_FILE });
  }

  // Read Markdown file
  if (pathname === '/api/file' && req.method === 'GET') {
    const requested = parsedUrl.searchParams.get('path');
    const targetPath = requested ? path.resolve(requested) : DEMO_FILE;

    try {
      const stat = fs.statSync(targetPath);
      if (!stat.isFile()) {
        return sendJson(res, 400, { error: '指定路径不是文件' });
      }
      const content = fs.readFileSync(targetPath, 'utf8');
      recordRecent(targetPath);
      return sendJson(res, 200, {
        path: targetPath,
        name: path.basename(targetPath),
        dir: path.dirname(targetPath),
        isDemo: targetPath.toLowerCase() === DEMO_FILE.toLowerCase(),
        content,
        mtimeMs: stat.mtimeMs,
        size: stat.size
      });
    } catch (err) {
      return sendJson(res, 404, { error: `无法读取文件: ${err.message}` });
    }
  }

  // Save Markdown file
  if (pathname === '/api/file' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req));
      if (!body.path || typeof body.content !== 'string') {
        return sendJson(res, 400, { error: '参数无效' });
      }
      const targetPath = path.resolve(body.path);
      const ext = path.extname(targetPath).toLowerCase();
      if (!ALLOWED_TEXT_EXTS.has(ext)) {
        return sendJson(res, 403, { error: '仅允许保存 Markdown 或纯文本文件' });
      }
      fs.writeFileSync(targetPath, body.content, 'utf8');
      const stat = fs.statSync(targetPath);
      return sendJson(res, 200, { ok: true, path: targetPath, mtimeMs: stat.mtimeMs });
    } catch (err) {
      return sendJson(res, 500, { error: `保存失败: ${err.message}` });
    }
  }

  // Scan folder tree
  if (pathname === '/api/tree' && req.method === 'GET') {
    const dir = parsedUrl.searchParams.get('dir');
    if (!dir) return sendJson(res, 400, { error: '缺少 dir 参数' });
    const absDir = path.resolve(dir);
    if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
      return sendJson(res, 404, { error: '文件夹不存在' });
    }
    return sendJson(res, 200, scanMarkdownTree(absDir));
  }

  // Recent files
  if (pathname === '/api/recent' && req.method === 'GET') {
    return sendJson(res, 200, { items: loadRecent() });
  }
  if (pathname === '/api/recent' && req.method === 'DELETE') {
    const targetPath = parsedUrl.searchParams.get('path');
    return sendJson(res, 200, { items: removeRecent(targetPath) });
  }

  // Pick file dialog
  if (pathname === '/api/pick-file' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const selected = await pickWindowsFile(body.initialDir);
      return sendJson(res, 200, { path: selected });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // Pick folder dialog
  if (pathname === '/api/pick-folder' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const selected = await pickWindowsFolder(body.initialDir);
      return sendJson(res, 200, { path: selected });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // Reveal in Windows Explorer
  if (pathname === '/api/reveal' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req));
      if (!body.path || !fs.existsSync(body.path)) {
        return sendJson(res, 404, { error: '文件不存在' });
      }
      const abs = path.resolve(body.path);
      spawn('explorer.exe', [`/select,${abs}`], { detached: true, stdio: 'ignore' }).unref();
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // File watch SSE
  if (pathname === '/api/watch' && req.method === 'GET') {
    const targetPath = parsedUrl.searchParams.get('path');
    return handleWatchSSE(req, res, targetPath);
  }

  // Local image/media assets referenced from Markdown
  if (pathname === '/api/asset' && req.method === 'GET') {
    const baseDir = parsedUrl.searchParams.get('base');
    let src = parsedUrl.searchParams.get('src');
    if (!baseDir || !src) {
      res.writeHead(400);
      res.end('Missing base or src');
      return;
    }
    try {
      src = decodeURIComponent(src);
    } catch { /* keep raw if malformed */ }
    src = src.split('#')[0].split('?')[0];
    if (src.startsWith('file:///')) {
      src = src.replace(/^file:\/\/\//i, '');
    }
    const target = path.isAbsolute(src) ? path.resolve(src) : path.resolve(baseDir, src);
    return serveStaticFile(res, target, 'no-cache');
  }

  // Vendor bundles (100% offline!)
  if (pathname.startsWith('/vendor/katex/')) {
    const rel = pathname.slice('/vendor/katex/'.length);
    const target = safeJoin(path.join(NODE_MODULES, 'katex', 'dist'), rel);
    if (!target) { res.writeHead(403); res.end(); return; }
    return serveStaticFile(res, target, 'public, max-age=86400');
  }
  if (pathname === '/vendor/markdown-it/markdown-it.min.js') {
    return serveStaticFile(res, path.join(NODE_MODULES, 'markdown-it', 'dist', 'markdown-it.min.js'), 'public, max-age=86400');
  }
  if (pathname.startsWith('/vendor/highlight/')) {
    const rel = pathname.slice('/vendor/highlight/'.length);
    const target = safeJoin(path.join(NODE_MODULES, '@highlightjs', 'cdn-assets'), rel);
    if (!target) { res.writeHead(403); res.end(); return; }
    return serveStaticFile(res, target, 'public, max-age=86400');
  }
  if (pathname === '/vendor/mermaid/mermaid.min.js') {
    return serveStaticFile(res, path.join(NODE_MODULES, 'mermaid', 'dist', 'mermaid.min.js'), 'public, max-age=86400');
  }

  // Public frontend files
  let publicRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const publicTarget = safeJoin(PUBLIC_DIR, publicRel);
  if (!publicTarget) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  return serveStaticFile(res, publicTarget, 'no-cache');
}

// --- Window launcher (Edge App Mode / Chrome App Mode / Default Browser) ---
function findChromiumExecutable() {
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function openReaderWindow(url, useRegularBrowser = false) {
  if (!useRegularBrowser) {
    const exe = findChromiumExecutable();
    if (exe) {
      spawn(exe, [`--app=${url}`, '--window-size=1280,860'], {
        detached: true,
        stdio: 'ignore'
      }).unref();
      return;
    }
  }
  spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  }).unref();
}

function buildTargetUrl(port, targetArg) {
  const base = `http://127.0.0.1:${port}/`;
  if (!targetArg) return base;
  const resolved = path.resolve(targetArg);
  if (fs.existsSync(resolved)) {
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      return `${base}?dir=${encodeURIComponent(resolved)}`;
    }
    return `${base}?file=${encodeURIComponent(resolved)}`;
  }
  return `${base}?file=${encodeURIComponent(resolved)}`;
}

function checkExistingServer() {
  return new Promise((resolve) => {
    try {
      if (!fs.existsSync(RUNTIME_FILE)) return resolve(null);
      const info = JSON.parse(fs.readFileSync(RUNTIME_FILE, 'utf8'));
      if (!info || !info.port) return resolve(null);
      const req = http.get(
        { hostname: '127.0.0.1', port: info.port, path: '/api/health', timeout: 400 },
        (res) => {
          let data = '';
          res.on('data', (c) => { data += c; });
          res.on('end', () => {
            try {
              const json = JSON.parse(data);
              resolve(json && json.app === 'lumina-md' ? info.port : null);
            } catch {
              resolve(null);
            }
          });
        }
      );
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    } catch {
      resolve(null);
    }
  });
}

async function main() {
  const args = process.argv.slice(2);
  let shouldOpen = false;
  let useRegularBrowser = false;
  let preferredPort = parseInt(process.env.PORT || '4173', 10);
  let targetArg = null;

  for (const arg of args) {
    if (arg === '--open') shouldOpen = true;
    else if (arg === '--browser') { shouldOpen = true; useRegularBrowser = true; }
    else if (arg.startsWith('--port=')) preferredPort = parseInt(arg.slice(7), 10) || 4173;
    else if (!arg.startsWith('--') && !targetArg) targetArg = arg;
  }

  // Reuse already-running background server if present
  const existingPort = await checkExistingServer();
  if (existingPort) {
    const url = buildTargetUrl(existingPort, targetArg);
    console.log(`Lumina MD already running at ${url}`);
    if (shouldOpen) {
      openReaderWindow(url, useRegularBrowser);
    }
    return;
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal Server Error' });
      }
    });
  });

  const listenOn = (port) => {
    server.listen(port, '127.0.0.1', () => {
      const actualPort = server.address().port;
      try {
        fs.writeFileSync(RUNTIME_FILE, JSON.stringify({ port: actualPort, pid: process.pid }), 'utf8');
      } catch { /* ignore */ }
      const url = buildTargetUrl(actualPort, targetArg);
      console.log(`Lumina MD server listening at ${url}`);
      if (shouldOpen) {
        openReaderWindow(url, useRegularBrowser);
      }
    });
  };

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
      preferredPort = 0;
      listenOn(0);
    } else {
      console.error('Server error:', err);
      process.exit(1);
    }
  });

  const cleanup = () => {
    try {
      if (fs.existsSync(RUNTIME_FILE)) {
        const info = JSON.parse(fs.readFileSync(RUNTIME_FILE, 'utf8'));
        if (info.pid === process.pid) fs.unlinkSync(RUNTIME_FILE);
      }
    } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  listenOn(preferredPort);
}

main();
