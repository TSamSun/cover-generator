// 浏览器自动化：把已经准备好的材料填进平台，最后一步留给用户点「发布」
// 由 server.mjs 拉起：node publish.mjs <job.json>
//
// 设计原则：
// 1) 有界面运行（headed），用户能看着它操作；
// 2) 登录态存在 .profile，第一次扫码后长期复用；
// 3) 只做「填」，不做「提交」，发布按钮永远由用户自己点；
// 4) 选择器全部多路兜底，找不到就截图 + 打印，方便事后调。

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROFILE = path.join(HERE, '.profile');
const LOGIN_WAIT = 10 * 60 * 1000; // 首次扫码给 10 分钟

const jobFile = process.argv[2];
if (!jobFile) { console.error('缺少 job.json 路径'); process.exit(1); }
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
const shotDir = path.dirname(jobFile);

const log = (...a) => console.log('[发布]', ...a);

async function shot(page, name) {
  try {
    const f = path.join(shotDir, `shot-${name}.png`);
    await page.screenshot({ path: f, fullPage: false });
    log('截图：', f);
  } catch {}
}

// 多路选择器：返回第一个可见的元素
async function firstVisible(page, selectors, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const sel of selectors) {
      const loc = page.locator(sel).first();
      try {
        if (await loc.count() && await loc.isVisible()) return loc;
      } catch {}
    }
    await page.waitForTimeout(400);
  }
  return null;
}

async function fillAny(page, selectors, text, label) {
  const el = await firstVisible(page, selectors, 12000);
  if (!el) { log(`没找到${label}输入框，跳过`); return false; }
  try {
    await el.click({ timeout: 3000 }).catch(() => {});
    await el.fill(text);
    log(`已填${label}（${text.length} 字）`);
    return true;
  } catch (e) {
    log(`${label}填写失败：`, e.message);
    return false;
  }
}

// 往富文本里写长文：先 fill，失败就逐字输入
async function typeInto(page, selectors, text, label) {
  const el = await firstVisible(page, selectors, 12000);
  if (!el) { log(`没找到${label}编辑区，跳过`); return false; }
  try {
    await el.click({ timeout: 3000 }).catch(() => {});
    await el.fill('');
    await page.keyboard.insertText(text);
    log(`已填${label}（${text.length} 字）`);
    return true;
  } catch {
    try {
      await el.click({ timeout: 3000 }).catch(() => {});
      await page.keyboard.type(text, { delay: 8 });
      log(`已逐字输入${label}`);
      return true;
    } catch (e) {
      log(`${label}填写失败：`, e.message);
      return false;
    }
  }
}

async function waitLogin(page, readySelectors, name) {
  log(`等待${name}页面就绪（需要登录会弹二维码，请扫码）…`);
  const start = Date.now();
  while (Date.now() - start < LOGIN_WAIT) {
    const ok = await firstVisible(page, readySelectors, 1500);
    if (ok) { log('页面已就绪'); return true; }
    await page.waitForTimeout(1200);
  }
  log('等待超时，请检查浏览器窗口');
  return false;
}

async function attachFiles(page, filePaths) {
  // 平台的上传控件都是隐藏的 input[type=file]，直接塞文件最稳
  const inputs = page.locator('input[type=file]');
  const n = await inputs.count();
  log(`页面上有 ${n} 个文件输入框`);
  for (let i = 0; i < n; i++) {
    try {
      await inputs.nth(i).setInputFiles(filePaths);
      log('文件已投递到第 ' + (i + 1) + ' 个输入框');
      return true;
    } catch (e) { /* 换下一个 */ }
  }
  log('没有可用的上传输入框');
  return false;
}

// 视频上传后尝试把平台对应的封面塞进去；找不到入口就提示手动
async function trySetCover(page, cover) {
  if (!cover) return false;
  for (const label of ['编辑封面', '更换封面', '设置封面', '选择封面']) {
    const btn = await firstVisible(page, [`text=${label}`], 2500);
    if (!btn) continue;
    await btn.click().catch(() => {});
    log(`打开了「${label}」`);
    await page.waitForTimeout(1500);
    if (await attachFiles(page, [cover])) {
      await page.waitForTimeout(2500);
      for (const ok of ['确认', '确定', '完成', '保存']) {
        const b = await firstVisible(page, [`text=${ok}`], 1500);
        if (b) { await b.click().catch(() => {}); break; }
      }
      log('封面已设置');
      return true;
    }
    log(`「${label}」里没有上传入口`);
  }
  log('没能自动设置封面，请在浏览器里手动选一下（图已经放在任务目录里）');
  return false;
}

function tagsText(tags) {
  return (tags || []).map(t => '#' + String(t).replace(/^#/, '')).join(' ');
}

async function doXhs(page) {
  await page.goto('https://creator.xiaohongshu.com/publish/publish?source=official', { waitUntil: 'domcontentloaded' });
  const ready = ['input[type=file]', 'text=上传视频', 'text=发布笔记'];
  await waitLogin(page, ready, '小红书创作服务平台');

  // 选「上传视频」还是「图文」
  if (job.video) {
    const tab = await firstVisible(page, ['text=上传视频', 'text=视频'], 4000);
    if (tab) { await tab.click().catch(() => {}); log('切到上传视频'); }
    if (!(await attachFiles(page, [job.video]))) { await shot(page, 'xhs-upload'); return; }
    log('视频已选择，等待上传与解析…');
    await page.waitForTimeout(12000);
    const ok = await firstVisible(page, ['text=重新上传', 'text=上传成功', 'text=封面'], 90000);
    log(ok ? '上传流程已进入下一步' : '没识别到上传完成标记，继续尝试填内容');
    await trySetCover(page, job.cover);
  } else if (job.images.length) {
    const tab = await firstVisible(page, ['text=上传图文', 'text=图文'], 4000);
    if (tab) { await tab.click().catch(() => {}); log('切到上传图文'); }
    if (!(await attachFiles(page, job.images))) { await shot(page, 'xhs-images'); return; }
    await page.waitForTimeout(5000);
    log('图文首图用的就是本平台比例的封面');
  }

  await fillAny(page, [
    'input[placeholder*="标题"]',
    'input[placeholder*="填写标题"]',
    '.d-text input',
    'input[type=text]'
  ], job.title.slice(0, 20), '标题');

  const body = job.desc + (job.tags && job.tags.length ? '\n\n' + tagsText(job.tags) : '');
  await typeInto(page, [
    'div[contenteditable="true"]',
    '.ql-editor',
    'textarea[placeholder*="正文"]',
    'textarea[placeholder*="描述"]'
  ], body, '正文');

  await shot(page, 'xhs-filled');
  log('小红书内容已填好。请在浏览器里检查，然后自己点「发布」。');
}

async function doWechat(page) {
  await page.goto('https://channels.weixin.qq.com/platform/post/create', { waitUntil: 'domcontentloaded' });
  const ready = ['text=发表动态', 'text=上传视频', 'input[type=file]'];
  await waitLogin(page, ready, '微信视频号助手');

  if (job.video) {
    if (!(await attachFiles(page, [job.video]))) { await shot(page, 'wxc-upload'); return; }
    log('视频已选择，等待上传…');
    await page.waitForTimeout(15000);
    await trySetCover(page, job.cover);
  } else if (job.images.length) {
    log('视频号以视频为主，这次没有视频，只填文案');
  }

  await fillAny(page, [
    'input[placeholder*="标题"]',
    'input[placeholder*="概括视频主要内容"]',
    'input[maxlength="6"]'
  ], job.title.slice(0, 16), '短标题');

  const body = job.desc + (job.tags && job.tags.length ? '\n\n' + tagsText(job.tags) : '');
  await typeInto(page, [
    'div[contenteditable="true"]',
    '.input-editor',
    'textarea[placeholder*="描述"]'
  ], body, '描述');

  await shot(page, 'wxc-filled');
  log('视频号内容已填好。请在浏览器里检查，然后自己点「发表」。');
}

const CHROME_ARGS = ['--start-maximized', '--disable-blink-features=AutomationControlled'];

async function main() {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch {
    console.error('没装 playwright：在 publish 目录执行  npm i  然后  npm run install:browser');
    process.exit(1);
  }

  await fsp.mkdir(PROFILE, { recursive: true });
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    headless: process.env.HEADLESS === '1',
    viewport: null,
    args: CHROME_ARGS,
    acceptDownloads: true
  });
  const page = ctx.pages()[0] || await ctx.newPage();

  log('平台：' + job.platform + '｜标题：' + job.title);
  try {
    if (job.platform === 'xhs') await doXhs(page);
    else if (job.platform === 'wxc') await doWechat(page);
    else log('不认识的平台：' + job.platform);
  } catch (e) {
    log('出错：', e.message);
    await shot(page, 'error');
  }

  log('浏览器会保持打开，你确认发布完直接关掉窗口即可。');
  // 一直挂住，避免脚本退出把浏览器一起带走
  await new Promise(() => {});
}

main().catch(e => { console.error(e); process.exit(1); });
