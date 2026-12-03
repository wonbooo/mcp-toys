import './style.css';
import { invoke } from '@tauri-apps/api/core';

type Rect = { x: number; y: number; w: number; h: number };

type Diag = {
  win_x: number;
  win_y: number;
  win_w: number;
  win_h: number;
  inner_w: number;
  inner_h: number;
  scale: number;
  view_dpr: number;
  cursor_x: number;
  cursor_y: number;
  ignoring: boolean;
  follow: boolean;
};

type MonitorInfo = {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  work_x: number;
  work_y: number;
  work_w: number;
  work_h: number;
  scale: number;
  primary: boolean;
};

type ScreenRect = { x: number; y: number; w: number; h: number };

type Geometry = {
  origin_x: number;
  origin_y: number;
  dpr: number;
  os_scale: number;
  inner_w: number;
  inner_h: number;
  rects: ScreenRect[];
};

type AlphaProbe = {
  w: number;
  h: number;
  corner: number[];
  body: number[];
  edgeMax: number;
  ok: boolean;
};

const isTauri = '__TAURI_INTERNALS__' in window;

/** 在普通浏览器里打开时静默失败，方便只调 UI；Tauri 里走真实命令。 */
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) return undefined as T;
  return invoke<T>(cmd, args);
}

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

function set(id: string, text: string, tone?: 'ok' | 'bad'): void {
  const el = $(id);
  el.textContent = text;
  el.classList.remove('ok', 'bad');
  if (tone) el.classList.add(tone);
}

const pet = $<HTMLVideoElement>('pet');
const stage = $('stage');
const panel = $('panel');
const hit = $('hit');
const logEl = $<HTMLPreElement>('log');

function log(line: string): void {
  const stamp = new Date().toTimeString().slice(0, 8);
  const lines = logEl.textContent ? logEl.textContent.split('\n') : [];
  logEl.textContent = [`[${stamp}] ${line}`, ...lines].slice(0, 5).join('\n');
}

async function probe(tag: string, data: Record<string, unknown>): Promise<void> {
  const line = JSON.stringify({ tag, ...data, ts: Date.now() });
  try {
    await call('report_probe', { line });
  } catch {
    /* 浏览器预览：没有命令 */
  }
  console.log('[probe]', line);
}

function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** 交互区 = 宠物命中区 + 诊断面板；其余像素由 Rust 侧设成穿透。 */
async function syncRects(): Promise<void> {
  const rects = [rectOf(hit), rectOf(panel)];
  await call('set_interactive_rects', { rects });
}

/** WebView 自己报的 DPR：命中换算以它为准，OS 的 scale 只在跨屏时参考。 */
async function syncViewMetrics(): Promise<void> {
  await call('set_view_metrics', { dpr: window.devicePixelRatio || 1 });
}

async function syncLayout(): Promise<void> {
  await syncViewMetrics();
  await syncRects();
}

let monitors: MonitorInfo[] = [];

async function refreshMonitors(): Promise<void> {
  monitors = (await call<MonitorInfo[]>('list_monitors')) ?? [];
  if (monitors.length > 0) {
    set(
      'd-monitors',
      `${monitors.length} 屏 · ${monitors.map((m) => m.scale.toFixed(2)).join(' / ')}`,
    );
  }
}

let fps = 0;
let frames = 0;
let lastFpsAt = performance.now();

function raf(now: number): void {
  frames += 1;
  if (now - lastFpsAt >= 500) {
    fps = (frames * 1000) / (now - lastFpsAt);
    frames = 0;
    lastFpsAt = now;
    set('d-fps', fps.toFixed(1));
  }
  requestAnimationFrame(raf);
}
requestAnimationFrame(raf);

const videoApi = pet as unknown as {
  requestVideoFrameCallback?: (cb: (now: number) => void) => number;
};

if (videoApi.requestVideoFrameCallback) {
  let vframes = 0;
  let vlast = performance.now();
  const cb = (now: number): void => {
    vframes += 1;
    if (now - vlast >= 1000) {
      const vfps = (vframes * 1000) / (now - vlast);
      vframes = 0;
      vlast = now;
      set('d-vfps', vfps.toFixed(1));
    }
    videoApi.requestVideoFrameCallback?.(cb);
  };
  videoApi.requestVideoFrameCallback(cb);
}

function waitVideoFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (videoApi.requestVideoFrameCallback) videoApi.requestVideoFrameCallback(() => resolve());
    else window.setTimeout(resolve, 200);
  });
}

/**
 * 把当前视频帧画到 canvas 上读 alpha。
 * 这是对 WebView2 视频解码 alpha 的直接验证，和窗口透明是两件事：
 * 角上 α≈0 / 身体 α≈255 才说明 VP9-alpha 被正确解码。
 */
async function alphaProbe(): Promise<AlphaProbe | null> {
  if (pet.readyState < 2 || pet.videoWidth === 0) return null;
  try {
    const c = document.createElement('canvas');
    c.width = pet.videoWidth;
    c.height = pet.videoHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(pet, 0, 0);
    const px = (x: number, y: number): number[] => Array.from(ctx.getImageData(x, y, 1, 1).data);
    const corner = px(1, 1);
    const body = px(Math.floor(c.width / 2), Math.floor(c.height * 0.55));
    const samples = [
      corner,
      px(c.width - 2, 1),
      px(1, c.height - 2),
      px(c.width - 2, c.height - 2),
      px(Math.floor(c.width / 2), 1),
      px(Math.floor(c.width / 2), c.height - 2),
      px(1, Math.floor(c.height / 2)),
      px(c.width - 2, Math.floor(c.height / 2)),
    ];
    const edgeMax = Math.max(...samples.map((s) => s[3] ?? 255));
    const ok = (corner[3] ?? 255) < 8 && (body[3] ?? 0) > 200;
    return { w: c.width, h: c.height, corner, body, edgeMax, ok };
  } catch (error) {
    console.warn('[probe] canvas alpha 读取失败', error);
    return null;
  }
}

async function bootProbe(): Promise<void> {
  await new Promise((r) => window.setTimeout(r, 1200));
  await waitVideoFrame();
  const alpha = await alphaProbe();
  if (alpha) {
    set(
      'd-alpha',
      alpha.ok
        ? `OK · 角 α=${alpha.corner[3]} 身体 α=${alpha.body[3]}`
        : `可疑 · 角 α=${alpha.corner[3]} 身体 α=${alpha.body[3]}`,
      alpha.ok ? 'ok' : 'bad',
    );
  } else {
    set('d-alpha', '视频未就绪 / 无法读像素', 'bad');
  }
  await refreshMonitors();
  await probe('boot', {
    tauri: isTauri,
    ua: navigator.userAgent,
    dpr: window.devicePixelRatio,
    screen: [screen.width, screen.height],
    inner: [window.innerWidth, window.innerHeight],
    monitors,
    video: {
      w: pet.videoWidth,
      h: pet.videoHeight,
      duration: pet.duration,
      readyState: pet.readyState,
    },
    alpha,
  });
}

let lastIgnore: boolean | null = null;
let lastDpr = window.devicePixelRatio || 1;
let follow = false;
let homeOrigin: [number, number] | null = null;

function renderFollow(): void {
  $('btn-follow').textContent = follow ? '停止跟随' : '跟随光标';
}

async function getDiag(): Promise<Diag | undefined> {
  try {
    return await call<Diag>('get_diag');
  } catch {
    return undefined;
  }
}

window.setInterval(async () => {
  const d = await getDiag();
  if (!d) return;
  set('d-win', `${d.win_x},${d.win_y} · ${d.win_w}×${d.win_h} @${d.scale.toFixed(2)}`);
  set('d-cursor', `${d.cursor_x},${d.cursor_y}`);
  set('d-ignore', d.ignoring ? '穿透中' : '可交互', d.ignoring ? undefined : 'ok');
  set('d-dpr', `${(window.devicePixelRatio || 1).toFixed(2)} view / ${d.scale.toFixed(2)} os`);
  const dprNow = window.devicePixelRatio || 1;
  if (Math.abs(dprNow - lastDpr) > 0.001) {
    lastDpr = dprNow;
    void syncLayout().then(() =>
      probe('dpr-change', {
        dpr: dprNow,
        inner: [window.innerWidth, window.innerHeight],
        view_dpr: d.view_dpr,
      }),
    );
  }
  if (d.follow !== follow) {
    follow = d.follow;
    renderFollow();
  }
  if (lastIgnore === null || lastIgnore !== d.ignoring) {
    lastIgnore = d.ignoring;
    void probe('ignore', {
      ignoring: d.ignoring,
      cursor: [d.cursor_x, d.cursor_y],
      win: [d.win_x, d.win_y, d.win_w, d.win_h],
      scale: d.scale,
    });
  }
}, 500);

$('btn-checker').addEventListener('click', () => {
  document.body.classList.toggle('checker');
  void probe('ui', { checker: document.body.classList.contains('checker') });
});

$('btn-hit').addEventListener('click', () => {
  document.body.classList.toggle('hide-hit');
  void probe('ui', { hideHit: document.body.classList.contains('hide-hit') });
});

$('btn-quit').addEventListener('click', () => {
  void call('quit_app');
});

$('btn-dpi').addEventListener('click', () => {
  void runDpiSelfTest();
});

$('btn-sim150').addEventListener('click', () => {
  void simulateDpi(1.5);
});

$('btn-restore').addEventListener('click', () => {
  void restoreDpi();
});

$('btn-small').addEventListener('click', () => {
  void setSmallWindow();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'F2') {
    e.preventDefault();
    void runMoveTest(4);
  } else if (e.key === 'F3') {
    e.preventDefault();
    void runDpiSelfTest();
  } else if (e.key === 'F4') {
    e.preventDefault();
    void setSmallWindow();
  } else if (e.key === 'F6') {
    e.preventDefault();
    void simulateDpi(1.5);
  } else if (e.key === 'F7') {
    e.preventDefault();
    void restoreDpi();
  }
});

$('btn-reset').addEventListener('click', () => {
  void resetWindow();
});

$('btn-follow').addEventListener('click', () => {
  void toggleFollow();
});

$('btn-move').addEventListener('click', () => {
  void runMoveTest();
});

let clicks = 0;
hit.addEventListener('click', () => {
  clicks += 1;
  set('d-clicks', String(clicks));
  log(`宠物被点击 ${clicks} 次`);
  void probe('click', {
    clicks,
    dpr: window.devicePixelRatio,
    inner: [window.innerWidth, window.innerHeight],
  });
});

async function toggleFollow(): Promise<void> {
  follow = !follow;
  renderFollow();
  await call('set_follow', { enabled: follow });
  log(follow ? '跟随光标：开（移到面板上会停）' : '跟随光标：关');
  void probe('follow', { enabled: follow });
}

async function resetWindow(): Promise<void> {
  if (!homeOrigin) homeOrigin = (await call<[number, number]>('get_window_origin')) ?? null;
  if (!homeOrigin) return;
  const dpr = window.devicePixelRatio || 1;
  await call('set_window_pos_css', { x: homeOrigin[0] / dpr, y: homeOrigin[1] / dpr });
  log('回到原位');
}

async function runDpiSelfTest(): Promise<void> {
  await refreshMonitors();
  const geo = await call<Geometry>('get_geometry');
  const d = await getDiag();
  log(
    `DPI 自检：${monitors.length} 屏，dpr ${(window.devicePixelRatio || 1).toFixed(2)}，` +
      `viewDpr ${geo?.dpr ?? '?'}，osScale ${geo?.os_scale ?? '?'}`,
  );
  void probe('dpi-self-test', {
    monitors,
    geo,
    diag: d,
    dpr: window.devicePixelRatio,
    inner: [window.innerWidth, window.innerHeight],
    screen: [screen.width, screen.height],
  });
}

/**
 * 用 WebView2 zoom + 窗口物理尺寸模拟“换到 150% 屏”：
 * 窗口变成 760×640 的 1.5 倍，zoom 1.5，CSS 视口仍是 760×640；
 * 命中换算用 view dpr，所以宠物/面板矩形应整体放大 1.5 倍且仍可点。
 */
async function simulateDpi(scale: number): Promise<void> {
  if (moving) return;
  const w = Math.round(760 * scale);
  const h = Math.round(640 * scale);
  await call('set_window_pos_physical', { x: 100, y: 50 });
  await call('set_window_size_physical', { w, h });
  await call('set_webview_zoom', { scale });
  await new Promise((r) => window.setTimeout(r, 450));
  await syncLayout();
  const geo = await call<Geometry>('get_geometry');
  const d = await getDiag();
  log(
    `模拟 ${Math.round(scale * 100)}%：窗口 ${w}×${h}，zoom ${scale}，` +
      `dpr ${(window.devicePixelRatio || 1).toFixed(2)}`,
  );
  void probe('sim-dpi', {
    scale,
    outer: [w, h],
    dpr: window.devicePixelRatio,
    inner: [window.innerWidth, window.innerHeight],
    geo,
    diag: d,
  });
}

async function restoreDpi(): Promise<void> {
  const home = homeOrigin ?? [580, 196];
  await call('set_webview_zoom', { scale: 1 });
  await call('set_window_size_physical', { w: 760, h: 640 });
  await call('set_window_pos_physical', { x: home[0], y: home[1] });
  await new Promise((r) => window.setTimeout(r, 450));
  await syncLayout();
  const geo = await call<Geometry>('get_geometry');
  log('还原 100%');
  void probe('restore-dpi', {
    dpr: window.devicePixelRatio,
    inner: [window.innerWidth, window.innerHeight],
    geo,
  });
}

async function setSmallWindow(): Promise<void> {
  await call('set_window_size_logical', { w: 500, h: 420 });
  await new Promise((r) => window.setTimeout(r, 350));
  await syncLayout();
  log('窗口 500×420（逻辑）');
  void probe('window-size', {
    dpr: window.devicePixelRatio,
    inner: [window.innerWidth, window.innerHeight],
  });
}

let moving = false;

/**
 * 10 秒正弦路径，每帧从 JS 调 Rust 移动窗口。
 * 统计三件事：IPC 往返、Rust set_position 耗时、rAF 间隔。
 */
async function runMoveTest(seconds = 10): Promise<void> {
  if (moving) return;
  if (follow) {
    follow = false;
    renderFollow();
    await call('set_follow', { enabled: false });
  }
  const currentOrigin = (await call<[number, number]>('get_window_origin')) ?? homeOrigin;
  if (!currentOrigin) {
    log('拿不到窗口位置');
    return;
  }
  homeOrigin = currentOrigin;
  moving = true;
  const dpr = window.devicePixelRatio || 1;
  const ox = currentOrigin[0] / dpr;
  const oy = currentOrigin[1] / dpr;
  await call('set_window_pos_css', { x: ox, y: oy });

  const t0 = performance.now();
  let n = 0;
  let rttSum = 0;
  let rttMax = 0;
  let last = t0;
  const dts: number[] = [];
  const rustUs: number[] = [];

  await new Promise<void>((resolve) => {
    const step = async (now: number): Promise<void> => {
      const t = (now - t0) / 1000;
      const dt = now - last;
      last = now;
      if (t > 0.3) dts.push(dt);
      const x = ox + Math.sin(t * 2.2) * 160;
      const y = oy + Math.cos(t * 1.7) * 80;
      const before = performance.now();
      try {
        const us = await call<number>('set_window_pos_css', { x, y });
        const rtt = performance.now() - before;
        n += 1;
        rttSum += rtt;
        rttMax = Math.max(rttMax, rtt);
        if (typeof us === 'number') rustUs.push(us);
      } catch (error) {
        log('移动失败：' + String(error));
      }
      if (t < seconds) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });

  await call('set_window_pos_css', { x: ox, y: oy });
  moving = false;

  dts.sort((a, b) => a - b);
  rustUs.sort((a, b) => a - b);
  const pct = (arr: number[], q: number): number => arr[Math.min(arr.length - 1, Math.floor(arr.length * q))] ?? 0;
  const stats = {
    frames: n,
    seconds,
    dpr: window.devicePixelRatio,
    rttAvgMs: n ? rttSum / n : 0,
    rttMaxMs: rttMax,
    rafDtP95Ms: pct(dts, 0.95),
    rafDtMaxMs: dts[dts.length - 1] ?? 0,
    rustSetPosP95Us: pct(rustUs, 0.95),
    rustSetPosMaxUs: rustUs[rustUs.length - 1] ?? 0,
    pageFps: fps,
  };
  log(
    `IPC 移动：${n} 帧，RTT 均 ${stats.rttAvgMs.toFixed(2)}ms / 峰 ${stats.rttMaxMs.toFixed(1)}ms，` +
      `rAF p95 ${stats.rafDtP95Ms.toFixed(1)}ms，页面 ${stats.pageFps.toFixed(1)}fps`,
  );
  void probe('ipc-move', stats);
}

async function init(): Promise<void> {
  set('d-ua', navigator.userAgent);
  renderFollow();
  await syncLayout();
  requestAnimationFrame(() => void syncLayout());
  window.setTimeout(() => void syncLayout(), 500);
  void refreshMonitors();
  try {
    homeOrigin = await call<[number, number]>('get_window_origin');
  } catch {
    homeOrigin = null;
  }
  void bootProbe();
}

window.addEventListener('resize', () => void syncLayout());
new ResizeObserver(() => void syncLayout()).observe(document.body);
void init();

// 周期诊断：每 5s 记一次 dpr / 窗口 / 几何。
// 真实改系统缩放时，probe.log 里能看到 100% → 150% → 100% 的完整时间线。
if (isTauri) {
  window.setInterval(async () => {
    const d = await getDiag();
    const geo = await call<Geometry>('get_geometry');
    if (!d || !geo) return;
    void probe('periodic', {
      dpr: window.devicePixelRatio,
      inner: [window.innerWidth, window.innerHeight],
      diag: d,
      geo,
    });
  }, 5000);
}

