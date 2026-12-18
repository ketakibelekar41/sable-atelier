import { chromium } from 'playwright';

const browser = await chromium.launch();           // headless by default
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

await page.goto('http://127.0.0.1:5173/?debug&q=low');
await page.waitForFunction('window.__ready', null, { timeout: 120000 });

// jump to a scroll position and set a custom camera
await page.evaluate(() => {
  window.__p = 0.722;                                           // story progress 0..1
  window.__cam = { pos: [5.3, 1.65, 0], tgt: [7, 1.5, -3.3], fov: 70 };
});
await page.waitForTimeout(2500);                                // let it render

await page.screenshot({ path: 'shot.png' });
await browser.close();