const { app } = require('electron');
app.disableHardwareAcceleration();
app.whenReady().then(() => {
  let uio;
  try {
    uio = require('uiohook-napi');
    console.log('HOOK_LOAD_OK', Object.keys(uio).slice(0, 5));
    const h = uio.uIOhook;
    let n = 0;
    h.on('mousemove', () => { n++; if (n === 1) console.log('MOUSEMOVE_OK'); });
    h.on('keydown', (e) => console.log('KEYDOWN_OK', e.keycode));
    h.start();
    console.log('HOOK_STARTED');
  } catch (e) {
    console.log('HOOK_FAIL', e && e.message);
  }
  setTimeout(() => { console.log('EXIT'); app.exit(0); }, 9000);
});
