/**
 * 小团子文职背诵 - 零依赖轻量级版本更新与题库热更新服务端
 * 启动命令: npm run server  (默认端口 3456)
 *
 * 提供功能:
 * 1. GET  /api/version          -> 客户端检测最新 App 版本 & 题库版本
 * 2. GET  /version.json         -> 静态兼容路径
 * 3. GET  /knowledge-bank.json  -> 最新知识点资料库（Android & iOS 免重装热更新）
 * 4. GET  /releases/<file>.apk  -> Android 最新 APK 安装包下载
 * 5. GET  /admin                -> 浏览器可视化发版后台（改版本号/更新日志一键发布，手机立即弹窗！）
 * 6. POST /api/admin/publish    -> 更新版本清单并可选新增知识点
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const RELEASES_DIR = path.join(PUBLIC_DIR, 'releases');
const VERSION_FILE = path.join(PUBLIC_DIR, 'version.json');
const BANK_FILE = path.join(PUBLIC_DIR, 'knowledge-bank.json');
const PORT = Number(process.env.PORT || 3456);

fs.mkdirSync(RELEASES_DIR, { recursive: true });

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function writeJson(filePath, obj) {
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf-8');
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data, null, 2));
}

function renderAdminHtml(manifest, bank) {
  const apkFiles = fs.existsSync(RELEASES_DIR)
    ? fs.readdirSync(RELEASES_DIR).filter((f) => f.endsWith('.apk'))
    : [];

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>小团子背诵 · 服务端发版控制台</title>
  <style>
    body { margin: 0; font-family: "PingFang SC", "Microsoft YaHei", sans-serif; background: #FFF9F2; color: #433226; padding: 24px 16px; }
    .wrap { max-width: 680px; margin: 0 auto; }
    .card { background: #fff; border: 1.5px solid #F1E3D5; border-radius: 22px; padding: 20px; margin-bottom: 16px; box-shadow: 0 6px 20px rgba(139,94,60,0.07); }
    h1 { margin: 0 0 6px; font-size: 22px; }
    p.sub { margin: 0; color: #836C5B; font-size: 13px; }
    label { display: block; font-size: 13px; font-weight: 700; margin: 12px 0 6px; }
    input, textarea { width: 100%; box-sizing: border-box; border: 1.5px solid #F1E3D5; border-radius: 12px; padding: 10px 12px; font-size: 14px; background: #FFF9F2; color: #433226; }
    input:focus, textarea:focus { outline: none; border-color: #F2667D; background: #fff; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .btn { background: #F2667D; color: #fff; border: none; border-radius: 14px; padding: 12px 20px; font-size: 14px; font-weight: 800; cursor: pointer; box-shadow: 0 4px 0 #D94B63; }
    .btn:active { transform: translateY(2px); box-shadow: 0 2px 0 #D94B63; }
    .btn-soft { background: #FFF6E8; color: #C8761A; border: 1.5px solid #F7DFB8; box-shadow: none; }
    .badge { display: inline-block; background: #FFF0F3; color: #D94B63; padding: 4px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; }
    .ok { margin-top: 12px; padding: 10px 14px; border-radius: 12px; background: #E9FBF2; color: #1D7F57; font-size: 13px; font-weight: 700; display: none; }
    code { background: #FFF3E8; padding: 2px 6px; border-radius: 6px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <span class="badge">服务端发版控制台 · 零公众号零备案门槛</span>
      <h1 style="margin-top:8px;">小团子文职背诵 · 版本推送后台</h1>
      <p class="sub">修改版本号或题库版本并点击“发布新版本”，手机客户端启动 / 轮询 / 手动检查更新时将立刻弹出顶部更新横幅！</p>
      <p class="sub" style="margin-top:8px;">当前题库共 <strong>${bank.totalCount}</strong> 条考点 · 已托管 APK：<code>${apkFiles.join(', ') || '尚未放入 APK'}</code></p>
    </div>

    <div class="card">
      <form id="publishForm">
        <div class="grid">
          <div>
            <label>App 显示版本号 (appVersion)</label>
            <input name="appVersion" value="${manifest.appVersion}" required />
          </div>
          <div>
            <label>App 构建号 (versionCode，大于 100 即触发 App 更新弹窗)</label>
            <input type="number" name="versionCode" value="${manifest.versionCode}" required />
          </div>
        </div>

        <div class="grid">
          <div>
            <label>题库数据版本号 (dataVersion，改动即触发免重装热更新)</label>
            <input name="dataVersion" value="${manifest.dataVersion}" required />
          </div>
          <div>
            <label>更新标题 (releaseTitle)</label>
            <input name="releaseTitle" value="${manifest.releaseTitle}" required />
          </div>
        </div>

        <label>更新说明（每行一条，展示在手机顶部更新弹窗中）</label>
        <textarea name="releaseNotes" rows="3">${(manifest.releaseNotes || []).join('\n')}</textarea>

        <div class="grid">
          <div>
            <label>Android APK 下载路径</label>
            <input name="androidDownloadUrl" value="${manifest.androidDownloadUrl}" />
          </div>
          <div>
            <label>iOS 更新跳转链接 (TestFlight / App Store)</label>
            <input name="iosDownloadUrl" value="${manifest.iosDownloadUrl}" />
          </div>
        </div>

        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" name="forceUpdate" style="width:auto;" ${manifest.forceUpdate ? 'checked' : ''} />
          强制更新（隐藏顶部弹窗的“稍后再说”按钮）
        </label>

        <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap;">
          <button type="submit" class="btn">立即发布新版本</button>
          <button type="button" class="btn btn-soft" onclick="bumpDemo()">一键模拟发布 v1.0.1（验收顶部弹窗）</button>
          <button type="button" class="btn btn-soft" onclick="resetV1()">恢复为 v1.0.0</button>
        </div>
        <div id="msg" class="ok"></div>
      </form>
    </div>
  </div>
  <script>
    const form = document.getElementById('publishForm');
    const msg = document.getElementById('msg');
    async function submitPayload(payload) {
      const res = await fetch('/api/admin/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      msg.style.display = 'block';
      msg.textContent = '发布成功！当前线上版本：App v' + data.manifest.appVersion + ' (Build ' + data.manifest.versionCode + ') / 题库 v' + data.manifest.dataVersion;
    }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      await submitPayload({
        appVersion: fd.get('appVersion'),
        versionCode: Number(fd.get('versionCode')),
        dataVersion: fd.get('dataVersion'),
        releaseTitle: fd.get('releaseTitle'),
        releaseNotes: String(fd.get('releaseNotes') || '').split('\\n').map(s => s.trim()).filter(Boolean),
        androidDownloadUrl: fd.get('androidDownloadUrl'),
        iosDownloadUrl: fd.get('iosDownloadUrl'),
        forceUpdate: fd.get('forceUpdate') === 'on',
      });
    });
    window.bumpDemo = async () => {
      form.appVersion.value = '1.0.1';
      form.versionCode.value = 101;
      form.dataVersion.value = '2026.12.05.2';
      form.releaseTitle.value = '新增考前易错词优化与题库热更新';
      form.releaseNotes.value = '新增高频易混词干扰项优化\\n支持手机端一键热更新最新知识点\\n优化艾宾浩斯遗忘曲线提醒体验';
      form.dispatchEvent(new Event('submit'));
    };
    window.resetV1 = async () => {
      form.appVersion.value = '1.0.0';
      form.versionCode.value = 100;
      form.dataVersion.value = '2026.12.05.1';
      form.releaseTitle.value = '小团子背诵初始正式版';
      form.dispatchEvent(new Event('submit'));
    };
  </script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  if (!req.url) return sendJson(res, 400, { error: 'Bad request' });
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;

  if ((pathname === '/api/version' || pathname === '/version.json') && req.method === 'GET') {
    try {
      const manifest = readJson(VERSION_FILE);
      return sendJson(res, 200, manifest);
    } catch (e) {
      return sendJson(res, 500, { error: String(e) });
    }
  }

  if (pathname === '/knowledge-bank.json' && req.method === 'GET') {
    try {
      const bank = readJson(BANK_FILE);
      return sendJson(res, 200, bank);
    } catch (e) {
      return sendJson(res, 500, { error: String(e) });
    }
  }

  if (pathname.startsWith('/releases/') && req.method === 'GET') {
    const fileName = path.basename(pathname);
    const fullPath = path.join(RELEASES_DIR, fileName);
    if (!fs.existsSync(fullPath)) {
      return sendJson(res, 404, { error: `安装包不存在：${fileName}` });
    }
    const stat = fs.statSync(fullPath);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': stat.size,
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(fullPath).pipe(res);
    return;
  }

  if ((pathname === '/' || pathname === '/admin') && req.method === 'GET') {
    const manifest = readJson(VERSION_FILE);
    const bank = readJson(BANK_FILE);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(renderAdminHtml(manifest, bank));
  }

  if (pathname === '/api/admin/publish' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf-8');
    });
    req.on('end', () => {
      try {
        const input = JSON.parse(body || '{}');
        const prev = readJson(VERSION_FILE);
        const nextManifest = {
          ...prev,
          appVersion: String(input.appVersion || prev.appVersion),
          versionCode: Number(input.versionCode ?? prev.versionCode),
          dataVersion: String(input.dataVersion || prev.dataVersion),
          releaseTitle: String(input.releaseTitle || prev.releaseTitle),
          releaseNotes: Array.isArray(input.releaseNotes) ? input.releaseNotes : prev.releaseNotes,
          forceUpdate: Boolean(input.forceUpdate),
          androidDownloadUrl: String(input.androidDownloadUrl || prev.androidDownloadUrl),
          iosDownloadUrl: String(input.iosDownloadUrl || prev.iosDownloadUrl),
          updatedAt: new Date().toISOString(),
        };
        writeJson(VERSION_FILE, nextManifest);

        // 同步更新题库文件中的 dataVersion，确保手机热更新后版本号一致
        const bank = readJson(BANK_FILE);
        bank.dataVersion = nextManifest.dataVersion;
        bank.updatedAt = nextManifest.updatedAt;
        writeJson(BANK_FILE, bank);

        return sendJson(res, 200, { ok: true, manifest: nextManifest });
      } catch (e) {
        return sendJson(res, 400, { error: String(e) });
      }
    });
    return;
  }

  return sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n=================================================');
  console.log(' 小团子文职背诵 · 版本更新服务端已启动');
  console.log(` 本机后台控制台: http://127.0.0.1:${PORT}/admin`);
  const ips = getLanIps();
  if (ips.length > 0) {
    console.log(' 手机局域网连接地址（填到 App“关于”页）:');
    for (const ip of ips) {
      console.log(`   -> http://${ip}:${PORT}`);
    }
  }
  console.log('=================================================\n');
});
