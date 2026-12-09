// 本地一键发布 · 轻量服务
// 作用：托管 ../index.html（同一个应用，改成同源访问）+ 接收前端准备好的发布任务 + 拉起浏览器自动化
//
// 用法：
//   cd publish && npm i && npm run install:browser && npm start
//   浏览器打开 http://127.0.0.1:7788
//
// 只监听本机，不对外提供服务；除 playwright 外无第三方依赖。

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(HERE, '..');
const OUTBOX = path.join(HERE, 'outbox');
const PROFILE = path.join(HERE, '.profile');
const PORT = Number(process.env.PORT || 7788);
const HOST = '127.0.0.1';
const MAX_JSON = 24 * 1024 * 1024;      // 封面图 base64
const MAX_VIDEO = 800 * 1024 * 1024;    // 视频二进制

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'
};

let lastTask = { time: 0, platform: '', dir: '' };

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('请求体超过上限');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

// 前端先把视频原始字节传上来，落盘，自动化再用 setInputFiles 选中它
async function handleVideo(req, res, query) {
  const name = path.basename(query.get('name') || 'video.mp4');
  const dir = path.join(OUTBOX, 'upload-tmp');
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  const buf = await readBody(req, MAX_VIDEO).catch(e => null);
  if (!buf) return json(res, 413, { ok: false, error: '视频太大或上传中断' });
  await fsp.writeFile(file, buf);
  lastTask.video = file;
  json(res, 200, { ok: true, path: file, size: buf.length });
}

async function handleJob(req, res) {
  let job;
  try { job = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8')); }
  catch (e) { return json(res, 400, { ok: false, error: '任务不是合法 JSON：' + e.message }); }

  if (!job.platform) return json(res, 400, { ok: false, error: '缺少 platform' });
  const dir = path.join(OUTBOX, `${stamp()}-${job.platform}`);
  await fsp.mkdir(dir, { recursive: true });

  const images = [];
  for (const img of job.images || []) {
    const name = path.basename(img.name || 'cover.png');
    const file = path.join(dir, name);
    await fsp.writeFile(file, Buffer.from(String(img.b64 || ''), 'base64'));
    images.push(file);
  }

  const task = {
    platform: job.platform,
    title: job.title || '',
    desc: job.desc || '',
    tags: Array.isArray(job.tags) ? job.tags : [],
    images,
    cover: images[0] || null,          // 前端已按平台比例出好，这里就是该平台的封面
    video: lastTask.video && fs.existsSync(lastTask.video) ? lastTask.video : null
  };
  const jobFile = path.join(dir, 'job.json');
  await fsp.writeFile(jobFile, JSON.stringify(task, null, 2));

  lastTask = { time: Date.now(), platform: task.platform, dir };

  // 拉起自动化，日志直接打到当前控制台，方便排查
  const child = spawn(process.execPath, [path.join(HERE, 'publish.mjs'), jobFile], {
    cwd: HERE, stdio: 'inherit', detached: true
  });
  child.unref();

  json(res, 200, {
    ok: true, dir,
    hint: '浏览器马上会弹出来；第一次要扫码登录，登录后会自动填内容，最后一步你自己点发布'
  });
}

function serveStatic(req, res) {
  const rel = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(WEB_ROOT, rel === '/' ? 'index.html' : rel.replace(/^\/+/, ''));
  if (!file.startsWith(WEB_ROOT)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(buf);
  });
}

http.createServer(async (req, res) => {
  const u = new URL(req.url || '/', 'http://' + HOST);
  try {
    if (u.pathname === '/api/video' && req.method === 'POST') return await handleVideo(req, res, u.searchParams);
    if (u.pathname === '/api/job' && req.method === 'POST') return await handleJob(req, res);
    if (u.pathname === '/api/ping') return json(res, 200, { ok: true, name: 'cover-studio-publish' });
    if (u.pathname.startsWith('/api/')) return json(res, 404, { ok: false, error: '没有这个接口' });
    serveStatic(req, res);
  } catch (e) {
    json(res, 500, { ok: false, error: String(e.message || e) });
  }
}).listen(PORT, HOST, () => {
  console.log(`封面工作台（本地版）http://${HOST}:${PORT}`);
  console.log(`发布任务输出目录：${OUTBOX}`);
  console.log('提示：第一次发布会弹浏览器让你扫码，登录态存在 .profile 目录，下次不用再扫。');
});
