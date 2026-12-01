'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');

const LOG_FILE = 'D:\\ClackClackWork\\app.log';
function logLine(s) {
  try {
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${s}\n`);
  } catch (_) {}
}
process.on('uncaughtException', (e) => logLine('[main-error] ' + (e && e.stack || e)));

const ROOT = path.join(__dirname, '..');
const STAGE_HEIGHT = 540;

let win = null;
let tray = null;
let hook = null;
let hookReady = false;

const cfg = {
  sound: true,
  keyLabels: false,
  paused: false,
  autoStart: false,
  pet: 'dress',
  lane: 0.5,
  scale: 1,
};

const PETS = [
  { id: 'dress', name: '粉裙灭霸（洛丽塔比耶）' },
  { id: 'lying', name: '躺平灭霸（白 T 侧躺）' },
];

/* ---------------- 键盘码 -> 显示名 ---------------- */

const PRETTY = {
  Space: '空格', Enter: '回车', NumpadEnter: '回车', Backspace: '退格', Tab: 'Tab',
  Escape: 'Esc', CapsLock: 'Caps', Shift: 'Shift', ShiftLeft: 'Shift', ShiftRight: 'Shift',
  Ctrl: 'Ctrl', CtrlLeft: 'Ctrl', CtrlRight: 'Ctrl', Alt: 'Alt', AltLeft: 'Alt', AltRight: 'Alt',
  Meta: 'Win', MetaLeft: 'Win', MetaRight: 'Win', ArrowUp: '↑', ArrowDown: '↓',
  ArrowLeft: '←', ArrowRight: '→', Comma: '，', Period: '。', Slash: '/', Backslash: '\\',
  Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=',
  Backquote: '`', Delete: 'Del', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  Insert: 'Ins', NumpadAdd: '+', NumpadSubtract: '-', NumpadMultiply: '*', NumpadDivide: '/',
  NumpadDecimal: '.', KeypadEnter: '回车',
};

const CODE2NAME = {};

function initHook() {
  try {
    const uio = require('uiohook-napi');
    const keys = uio.UiohookKey || {};
    for (const [name, code] of Object.entries(keys)) {
      if (typeof code !== 'number') continue;
      if (CODE2NAME[code] === undefined) CODE2NAME[code] = PRETTY[name] || name;
    }
    hook = uio.uIOhook;
    hook.start();
    hookReady = true;
    logLine('[hook] started ok');

    hook.on('keydown', (e) => {
      if (!win || cfg.paused) return;
      const name = CODE2NAME[e.keycode];
      if (!name) return;
      if (!global.__keyLogged) { global.__keyLogged = true; logLine('[hook] first key ' + name); }
      win.webContents.send('input:key', {
        label: name,
        ctrl: !!e.ctrlKey,
        alt: !!e.altKey,
        shift: !!e.shiftKey,
        meta: !!e.metaKey,
      });
    });

    let lastMove = 0;
    hook.on('mousemove', (e) => {
      if (!win || cfg.paused) return;
      const now = Date.now();
      if (now - lastMove < 50) return;
      lastMove = now;
      if (!global.__moveLogged) { global.__moveLogged = true; logLine('[hook] first move ' + e.x + ',' + e.y); }
      win.webContents.send('input:mouse', { x: e.x, y: e.y });
    });

    hook.on('mousedown', (e) => {
      if (!win || cfg.paused) return;
      win.webContents.send('input:click', { button: e.button });
    });
  } catch (err) {
    logLine('[hook] 启动失败: ' + (err && err.stack || err));
    console.error('[hook] 全局键鼠监听启动失败：', err && err.message);
  }
}

/* ---------------- 窗口 ---------------- */

// 舞台高度跟着角色大小走：放大时窗口一起长高，不然头顶会被窗口裁掉
let stageHeight = STAGE_HEIGHT;
function maxStageHeight() {
  // 用缩放因子换算成 DIP，避免不同 DPI 下算出离谱的高度
  const d = screen.getPrimaryDisplay();
  const dipH = d.workArea.height;
  return Math.max(400, Math.min(1400, dipH));
}

function placeWindow() {
  if (!win) return;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  win.setBounds({
    x: area.x,
    y: area.y + area.height - stageHeight,
    width: area.width,
    height: stageHeight,
  });
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;

  win = new BrowserWindow({
    x: area.x,
    y: area.y + area.height - maxStageHeight(),
    width: area.width,
    height: maxStageHeight(),
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    acceptFirstMouse: true,
    roundedCorners: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    console.log(`[renderer] ${message} (${source}:${line})`);
    if (level >= 2) logLine(`[renderer] ${message} (${source}:${line})`);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.log('[renderer-gone]', JSON.stringify(details));
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.showInactive();
    win.webContents.send('cfg:init', cfg);
    win.webContents.send('stage:max', maxStageHeight());

    // 调试/演示：--demo=<petId> 启动后自动触发一次换班
    const demoArg = process.argv.find((a) => a.startsWith('--demo='));
    if (demoArg) {
      const target = demoArg.split('=')[1] || 'dress';
      const delay = Number((process.argv.find((a) => a.startsWith('--demo-delay=')) || '=2600').split('=')[1]) || 2600;
      setTimeout(() => {
        if (PETS.some((p) => p.id === target)) {
          cfg.pet = target;
          send('cmd:handover', { pet: target });
        }
      }, delay);
    }

    // 调试：--probe 定时打印渲染层键鼠/元素状态
    if (process.argv.includes('--probe')) {
      setInterval(async () => {
        try {
          const r = await win.webContents.executeJavaScript(
            'JSON.stringify({moves:window.__dbgMoves||0,last:window.__dbgLast||"",hover:!!window.__dbgHover,el:window.__dbgHitEl||"",petW:document.getElementById("pet").offsetWidth,petX:document.getElementById("pet").style.transform,disp:getComputedStyle(document.getElementById("pet")).display,keys:document.querySelectorAll(".keycap").length})'
          );
          logLine('[probe] ' + r);
        } catch (err) { logLine('[probe] err ' + (err && err.message)); }
      }, 2000);
    }

    // 调试：--demo-scale=<倍数> 启动后自动缩放到指定倍数
    const scaleArg = process.argv.find((a) => a.startsWith('--demo-scale='));
    if (scaleArg) {
      const k = Number(scaleArg.split('=')[1]) || 1;
      setTimeout(() => {
        win.webContents.executeJavaScript('window.__scale && window.__scale(' + k + '); "ok"').catch(() => {});
      }, 2500);
    }

    // 调试：--demo-menu 启动后自动弹一次页内右键菜单
    if (process.argv.includes('--demo-menu')) {
      setTimeout(() => {
        win.webContents.executeJavaScript(
          'document.getElementById("pet").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:window.innerWidth/2,clientY:window.innerHeight-160}));"ok"'
        ).catch(() => {});
      }, 2600);
    }

    // 调试：--demo-pat / --demo-poke 自动触发一次交互
    const inter = process.argv.find((a) => a === '--demo-pat' || a === '--demo-poke');
    if (inter) {
      setTimeout(() => {
        const js = inter === '--demo-pat' ? 'window.__pat && window.__pat()' : 'window.__poke && window.__poke()';
        win.webContents.executeJavaScript(js + ';"ok"').catch(() => {});
      }, 2800);
    }

    // 调试：--shots=<目录> 定时把窗口内容截图保存
    const shotArg = process.argv.find((a) => a.startsWith('--shots='));
    if (shotArg) {
      const dir = shotArg.split('=')[1];
      try { require('fs').mkdirSync(dir, { recursive: true }); } catch (_) {}
      let n = 0;
      const t = setInterval(async () => {
        n++;
        try {
          const img = await win.webContents.capturePage();
          require('fs').writeFileSync(path.join(dir, `s${String(n).padStart(3, '0')}.png`), img.toPNG());
        } catch (err) {
          console.log('[shot] fail', err && err.message);
        }
        if (n >= 26) clearInterval(t);
      }, 450);
    }
  });
  win.on('closed', () => { win = null; });
}

/* ---------------- 托盘 ---------------- */

function trayIcon() {
  const p = path.join(ROOT, 'assets', 'pets', 'cat.png');
  const img = nativeImage.createFromPath(p);
  if (img.isEmpty()) return nativeImage.createEmpty();
  return img.resize({ width: 32, height: 32, quality: 'best' });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function applyCfg(patch) {
  Object.assign(cfg, patch);
  send('cfg:update', cfg);
  buildMenu();
}

function menuTemplate() {
  const petSubmenu = PETS.map((p) => ({
    label: p.name,
    type: 'radio',
    checked: cfg.pet === p.id,
    click: () => {
      cfg.pet = p.id;
      send('cmd:handover', { pet: p.id });
      buildMenu();
    },
  }));

  petSubmenu.push(
    { type: 'separator' },
    {
      label: '随机换一个',
      click: () => {
        const others = PETS.filter((p) => p.id !== cfg.pet);
        const target = others[Math.floor(Math.random() * others.length)] || PETS[0];
        cfg.pet = target.id;
        send('cmd:handover', { pet: target.id });
        buildMenu();
      },
    }
  );

  return [
    { label: '换班（浣熊助阵）', submenu: petSubmenu },
    { type: 'separator' },
    {
      label: '声音',
      type: 'checkbox',
      checked: cfg.sound,
      click: (item) => applyCfg({ sound: item.checked }),
    },
    {
      label: '显示键位提示',
      type: 'checkbox',
      checked: cfg.keyLabels,
      click: (item) => applyCfg({ keyLabels: item.checked }),
    },
    {
      label: '暂停键鼠同步',
      type: 'checkbox',
      checked: cfg.paused,
      click: (item) => applyCfg({ paused: item.checked }),
    },
    { type: 'separator' },
    {
      label: '站位',
      submenu: [
        { label: '靠左', type: 'radio', checked: Math.abs(cfg.lane - 0.24) < 0.05, click: () => { cfg.lane = 0.24; send('cmd:lane', 0.24); buildMenu(); } },
        { label: '居中', type: 'radio', checked: Math.abs(cfg.lane - 0.5) < 0.05, click: () => { cfg.lane = 0.5; send('cmd:lane', 0.5); buildMenu(); } },
        { label: '靠右', type: 'radio', checked: Math.abs(cfg.lane - 0.76) < 0.05, click: () => { cfg.lane = 0.76; send('cmd:lane', 0.76); buildMenu(); } },
      ],
    },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: cfg.autoStart,
      click: (item) => {
        cfg.autoStart = item.checked;
        app.setLoginItemSettings({ openAtLogin: item.checked, path: process.execPath, args: [] });
      },
    },
    { type: 'separator' },
    { label: '退出', click: () => { app.isQuitting = true; app.quit(); } },
  ];
}

function buildMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}


function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('Clack Clack 灭霸版 · 右键换班');
  tray.on('double-click', () => {
    const others = PETS.filter((p) => p.id !== cfg.pet);
    const target = others[Math.floor(Math.random() * others.length)] || PETS[0];
    cfg.pet = target.id;
    send('cmd:handover', { pet: target.id });
    buildMenu();
  });
  buildMenu();
}

/* ---------------- IPC ---------------- */

ipcMain.on('hover-pet', (_e, over) => {
  if (!win || win.isDestroyed()) return;
  if (global.__hover !== over) {
    global.__hover = over;
    logLine('[hover] ' + over);
  }
});

// 用系统光标坐标 + 角色矩形做命中判定（不依赖窗口内部的鼠标事件，避免来回抖动）
let petRect = { x: 0, y: 0, w: 0, h: 0 };
let interactive = null;

ipcMain.on('pet:rect', (_e, r) => {
  if (!r) return;
  petRect = r;
});

function hitTestLoop() {
  if (!win || win.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const pad = 6;
  const hit =
    petRect.w > 0 &&
    p.x >= petRect.x - pad &&
    p.x <= petRect.x + petRect.w + pad &&
    p.y >= petRect.y - pad &&
    p.y <= petRect.y + petRect.h + pad;

  if (hit !== interactive) {
    interactive = hit;
    win.setIgnoreMouseEvents(!hit, { forward: true });
    logLine('[hit] ' + (hit ? 'enter' : 'leave') + ` cursor=${p.x},${p.y} rect=${petRect.x},${petRect.y},${petRect.w}x${petRect.h}`);
  }
}

ipcMain.on('pet:clicked', () => {
  const others = PETS.filter((p) => p.id !== cfg.pet);
  const target = others[Math.floor(Math.random() * others.length)] || PETS[0];
  cfg.pet = target.id;
  send('cmd:handover', { pet: target.id });
  buildMenu();
});

ipcMain.on('pet:contextmenu', () => {
  if (!win || win.isDestroyed()) return;
  logLine('[menu] popup requested');
  try {
    const menu = Menu.buildFromTemplate(menuTemplate());
    menu.popup({ window: win });
  } catch (err) {
    logLine('[menu] error ' + (err && err.message));
  }
});

ipcMain.on('pet:pick', (_e, pet) => {
  if (typeof pet === 'string' && PETS.some((p) => p.id === pet)) {
    cfg.pet = pet;
    buildMenu();
  }
});

ipcMain.on('cfg:patch', (_e, patch) => {
  if (patch && typeof patch === 'object') applyCfg(patch);
});

// 舞台高度固定为可用高度：反复改窗口会造成重绘黑屏和裁切，统一用满高度更稳
ipcMain.on('pet:stage', () => {
  if (stageHeight !== maxStageHeight()) {
    stageHeight = maxStageHeight();
    placeWindow();
  }
});

ipcMain.on('pet:lane', (_e, lane) => {
  if (typeof lane === 'number' && isFinite(lane)) {
    cfg.lane = lane;
    buildMenu();
  }
});

ipcMain.on('app:quit', () => { app.isQuitting = true; app.quit(); });

/* ---------------- 生命周期 ---------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { placeWindow(); win.showInactive(); } });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.bai.clackclackmieba');
    createWindow();
    createTray();
    initHook();
    setInterval(hitTestLoop, 55);
    screen.on('display-metrics-changed', placeWindow);
    screen.on('display-added', placeWindow);
    screen.on('display-removed', placeWindow);
  });

  app.on('window-all-closed', (e) => {
    if (!app.isQuitting) e.preventDefault();
  });

  app.on('before-quit', () => {
    try { if (hookReady && hook) hook.stop(); } catch (_) {}
  });
}
