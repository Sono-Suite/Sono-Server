import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const browserPath = process.env.SONO_BROWSER ?? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = Number(process.env.SONO_DROPDOWN_TEST_PORT ?? 3000);
assert.ok(existsSync(browserPath), `Edge browser executable not found: ${browserPath}`);

const origin = `http://127.0.0.1:${port}`;
const targetUrl = `${origin}/renderer?dropdown-test=1`;
const health = await fetch(`${origin}/health`).catch(() => undefined);
assert.ok(health?.ok, `Production frontend is reachable at ${origin}`);
console.log(`Using production frontend at ${origin}`);
const profile = mkdtempSync(join(tmpdir(), 'sono-dropdown-edge-'));
const browser = spawn(browserPath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--remote-allow-origins=*',
  `--user-data-dir=${profile}`, targetUrl,
], {
  stdio: 'ignore', windowsHide: true,
  env: { ...process.env, TEMP: profile, TMP: profile, LOCALAPPDATA: profile },
});

let socket;
let id = 0;
const pending = new Map();
try {
  const activePort = join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 120 && !existsSync(activePort); attempt++) await delay(250);
  assert.ok(existsSync(activePort), 'Edge exposes a DevTools endpoint');
  const debugPort = readFileSync(activePort, 'utf8').split('\n')[0];
  let page;
  for (let attempt = 0; attempt < 120 && !page; attempt++) {
    const targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((response) => response.json());
    page = targets.find((target) => target.type === 'page' && target.url.startsWith(`${origin}/renderer`));
    if (!page) await delay(250);
  }
  assert.ok(page, 'Edge opened the production renderer route');
  console.log('Connected to the production renderer page');

  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolveOpen, reject) => { socket.onopen = resolveOpen; socket.onerror = reject; });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  };
  const send = (method, params = {}) => new Promise((resolveSend, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve: resolveSend, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  const evaluate = async (expression) => {
    const value = await Promise.race([
      send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }),
      delay(5000).then(() => { throw new Error(`CDP Runtime.evaluate timed out: ${expression.slice(0, 100)}`); }),
    ]);
    if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
    return value.result.value;
  };
  const waitFor = async (expression, message) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const value = await evaluate(expression);
      if (value) return value;
      await delay(100);
    }
    const diagnostic = await evaluate(`JSON.stringify({url:location.href,title:document.title,body:document.body.innerText.slice(0,500)})`);
    assert.fail(`${message}; page=${diagnostic}`);
  };
  const rectOf = async (selector) => evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) return null; const rect = element.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; })()`);
  const click = async (selector) => {
    const point = await rectOf(selector);
    assert.ok(point, `Element exists for click: ${selector}`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };
  const key = async (value, code, windowsVirtualKeyCode) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: value, code, windowsVirtualKeyCode });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code, windowsVirtualKeyCode });
  };
  const chord = async (modifier, modifierCode, modifierVk, value, code, vk) => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: modifier, code: modifierCode, windowsVirtualKeyCode: modifierVk, modifiers: 2 });
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: value, code, windowsVirtualKeyCode: vk, modifiers: 2 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code, windowsVirtualKeyCode: vk, modifiers: 2 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: modifier, code: modifierCode, windowsVirtualKeyCode: modifierVk });
  };
  const insertText = (text) => send('Input.insertText', { text });
  const detailsState = () => evaluate(`(() => { const detail = [...document.querySelectorAll('details')].find((item) => item.querySelector('summary')?.textContent.trim() === 'Export options'); const input = [...document.querySelectorAll('label')].find((item) => item.textContent.includes('End (seconds)'))?.querySelector('input'); return detail && input ? { open: detail.open, focused: document.activeElement === input, value: input.value, trustedInput: window.__dropdownTrustedInput ?? false } : null; })()`);
  const summarySelector = 'details summary';
  const endSelector = 'input[type="number"][step="0.001"]';

  await send('Runtime.enable');
  await send('Page.enable');

  await waitFor(`document.body.innerText.includes('Export options')`, 'Renderer UI loaded its export options panel');
  console.log('Renderer panel loaded');
  assert.ok(await evaluate(`document.querySelectorAll('details > summary').length >= 5`), 'Renderer presents the native disclosure panels; no shared dropdown component is required');

  await evaluate(`(() => { const input = [...document.querySelectorAll('label')].find((item) => item.textContent.includes('End (seconds)'))?.querySelector('input'); if (!input) return false; input.addEventListener('input', (event) => { window.__dropdownTrustedInput = event.isTrusted; }); return true; })()`);
  const exportSummary = `(() => [...document.querySelectorAll('details > summary')].find((item) => item.textContent.trim() === 'Export options'))()`;
  const exportInput = `(() => [...document.querySelectorAll('label')].find((item) => item.textContent.includes('End (seconds)'))?.querySelector('input'))()`;
  const exportSummaryRect = `(() => { const e=${exportSummary}(); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`;
  const exportInputRect = `(() => { const e=${exportInput}(); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`;
  const clickExpression = async (expression) => {
    const point = await evaluate(expression);
    assert.ok(point, 'Target is visible');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };

  // Desktop: trusted mouse opens; trusted keyboard edits the numeric field while preserving focus and disclosure.
  await clickExpression(exportSummaryRect);
  assert.equal((await detailsState()).open, true, 'Mouse opens Export options');
  await clickExpression(exportInputRect);
  await chord('Control', 'ControlLeft', 17, 'a', 'KeyA', 65);
  await key('Backspace', 'Backspace', 8);
  let state = await detailsState();
  assert.equal(state.open, true, 'Clearing End does not close Export options');
  assert.equal(state.focused, true, 'End retains focus while being cleared');
  await insertText('6');
  console.log('Desktop clear-and-retype completed');
  state = await detailsState();
  assert.equal(state.value, '6', 'End accepts the replacement text');
  assert.equal(state.open, true, 'Typing End does not close Export options');
  assert.equal(state.focused, true, 'End retains focus after typing');
  assert.equal(state.trustedInput, true, 'The browser dispatched trusted input events');

  // Selection and tab movement are ordinary controls inside the same disclosure.
  const containerSelector = `(() => [...document.querySelectorAll('label')].find((item) => item.textContent.includes('Container'))?.querySelector('select'))()`;
  const selectPoint = await evaluate(`(() => { const r=${containerSelector}().getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...selectPoint, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...selectPoint, button: 'left', clickCount: 1 });
  await key('ArrowDown', 'ArrowDown', 40);
  await key('Enter', 'Enter', 13);
  console.log('Desktop select and keyboard disclosure interactions completed');
  assert.equal(await evaluate(`${containerSelector}().value`), 'mp4', 'Native select accepts keyboard selection');
  assert.equal((await detailsState()).open, true, 'Selecting an option keeps the detail panel open');
  await evaluate(`${exportInput}().focus()`);
  await key('Tab', 'Tab', 9);
  assert.equal(await evaluate(`document.activeElement.closest('details')?.querySelector('summary')?.textContent.trim()`), 'Export options', 'Tab moves focus through controls inside the open panel');
  assert.equal((await detailsState()).open, true, 'Tab focus transition preserves the panel');

  // Keyboard disclosure behavior and explicit dismissal remain available.
  await evaluate(`${exportSummary}().focus()`);
  await key(' ', 'Space', 32);
  assert.equal((await detailsState()).open, false, 'Space intentionally closes the disclosure');
  await key('Enter', 'Enter', 13);
  assert.equal((await detailsState()).open, true, 'Enter intentionally opens the disclosure');
  await clickExpression(exportSummaryRect);
  assert.equal((await detailsState()).open, false, 'Mouse can intentionally dismiss the disclosure');
  const seek = await evaluate(`(() => { const e=document.querySelector('[aria-label="Seek to frame"]'); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...seek, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...seek, button: 'left', clickCount: 1 });
  await key('ArrowRight', 'ArrowRight', 39);
  assert.equal((await detailsState()).open, false, 'Unrelated idle edits do not reopen a manually dismissed panel');

  // Touch emulation: summary and numeric editing use browser input dispatch, not DOM click()/value assignment.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await send('Page.reload', { ignoreCache: true });
  await waitFor(`document.body.innerText.includes('Export options')`, 'Renderer UI reloaded in touch emulation');
  console.log('Touch emulation route loaded');
  const touch = async (expression) => {
    const point = await evaluate(expression);
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 1, radiusX: 2, radiusY: 2, force: 1 }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await touch(exportSummaryRect);
  assert.equal((await detailsState()).open, true, 'Touch opens Export options');
  await touch(exportInputRect);
  await chord('Control', 'ControlLeft', 17, 'a', 'KeyA', 65);
  await key('Backspace', 'Backspace', 8);
  await insertText('6');
  state = await detailsState();
  assert.equal(state.value, '6', 'Touch-focused End accepts replacement text');
  assert.equal(state.open, true, 'Touch editing keeps Export options open');
  assert.equal(state.focused, true, 'Touch-focused End retains focus after typing');
  await touch(exportSummaryRect);
  assert.equal((await detailsState()).open, false, 'Touch can intentionally dismiss Export options');

  console.log('PASS browser dropdown checks: desktop and touch input, clear-and-retype, selection, focus, keyboard, intentional dismissal.');
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    const closeId = ++id;
    socket.send(JSON.stringify({ id: closeId, method: 'Browser.close', params: {} }));
  }
  socket?.close();
  browser.kill();
  for (let attempt = 0; attempt < 30; attempt++) {
    try { rmSync(profile, { recursive: true, force: true }); break; }
    catch (error) { if (attempt === 29) throw error; await delay(250); }
  }
}
