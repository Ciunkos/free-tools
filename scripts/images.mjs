/* images.mjs: icons (SVG + PNG) and OG cards (1200×630 JPG) for the hub and every live tool, rendered with Playwright's
   Chromium from inline HTML. Run after changing names or designs: npm run images. Output is committed. */
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { TOOLS, LIVE, HUB_NAME, LANGS, iconSvg } from '../src/meta.mjs';
import { PAIRS } from '../tools/converter/pairs.mjs';
import { fmtName } from '../tools/converter/formats.mjs';
import { qrcode } from '../tools/send-files/vendor/qr.js';

/* A real QR code (to the tool's page) for the send-files card, so it scans. */
const QR = (() => { const q = qrcode(0, 'M'); q.addData('https://ciunkos.com/free-tools/send-files'); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); })();

mkdirSync('public/free-tools/icons', { recursive: true });
mkdirSync('public/free-tools/og', { recursive: true });

const HUB_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#111316"/><rect x="12" y="12" width="18" height="18" rx="5" fill="#fff"/><rect x="34" y="12" width="18" height="18" rx="5" fill="#d7f34b"/><rect x="12" y="34" width="18" height="18" rx="5" fill="#8fb0ff"/><rect x="34" y="34" width="18" height="18" rx="5" fill="#fff" opacity=".55"/></svg>`;
const ICONS = { hub: HUB_ICON, ...Object.fromEntries(LIVE.map((id) => [id, iconSvg(id, 64)])) };
for (const [id, svg] of Object.entries(ICONS)) writeFileSync(`public/free-tools/icons/${id}.svg`, svg + '\n');

const face = 'data:image/webp;base64,' + readFileSync('public/free-tools/przemo-160.webp').toString('base64');
const COPY = {
  hub: { en: ['Free tools', 'Small, fast, private tools for everyday jobs. Each one solves a problem I had myself.'], pl: ['Darmowe narzędzia', 'Małe, szybkie, prywatne narzędzia do codziennych spraw. Każde rozwiązuje mój własny problem.'] },
  'white-screen': { en: ['White screen', 'A totally white page, full screen in one click. See every speck while you clean.'], pl: ['Biały ekran', 'Cały ekran na biało jednym kliknięciem. Zobacz każdy pyłek, gdy czyścisz ekran.'] },
  'jwt-decoder': { en: ['JWT decoder', 'Read and verify a token without sending it anywhere.'], pl: ['Dekoder JWT', 'Odczytaj i sprawdź token, nie wysyłając go nigdzie.'] },
  'character-counter': { en: ['Character counter', 'Characters, words and limits as you type.'], pl: ['Licznik znaków', 'Znaki ze spacjami i bez, słowa i limity na bieżąco.'] },
  converter: { en: ['File converter', 'MOV to GIF, MP4 to MP3, HEIC to JPG and more. Nothing is uploaded.'], pl: ['Konwerter plików', 'MOV na GIF, MP4 na MP3, HEIC na JPG i więcej. Bez wysyłania plików.'] },
  base64: { en: ['Base64', 'Encode and decode both ways as you type. Text and files.'], pl: ['Base64', 'Koduj i dekoduj w obie strony na bieżąco. Tekst i pliki.'] },
  'markdown-editor': { en: ['Markdown editor', 'Live preview, saves to a real file, copies into Gmail and Slack.'], pl: ['Edytor Markdown', 'Podgląd na żywo, zapis do pliku, kopiowanie do Gmaila i Slacka.'] },
  'send-files': { en: ['Send files', 'Files and folders straight to another device. No upload, no limit.'], pl: ['Prześlij pliki', 'Pliki i foldery prosto na inne urządzenie. Bez serwera i limitu.'] }
};
const art = {
  'white-screen': `<div class="mon"><div class="scr"><span class="dust d1"></span><span class="dust d2"></span><span class="dust d3"></span><span class="swipe"></span></div><div class="neck"></div><div class="foot"></div></div>`,
  hub: `<div class="tiles">${['white-screen', 'jwt-decoder', 'character-counter', 'base64'].map((id) => `<i>${iconSvg(id, 180)}</i>`).join('')}</div>`,
  'jwt-decoder': `<div class="card mono"><b style="color:#ff6b9a">eyJhbGciOiJSUzI1NiIsImtpZCI6IjEifQ</b>.<b style="color:#b197fc">eyJzdWIiOiJ1c2VyXzhmM2EyYyIsImV4cCI6MTc5NTUxMDAwMH0</b>.<b style="color:#38d9c0">kX9…Q2w</b><div class="ok">✓ Signature verified · RS256</div></div>`,
  'character-counter': `<div class="card"><div class="big">1 800</div><div class="lbl">characters</div><div class="bars"><i style="width:64%"></i><i style="width:92%;background:#ca8a04"></i><i style="width:100%;background:#dc2626"></i></div></div>`,
  converter: `<div class="chips"><b>MOV</b><i>→</i><b class="to">GIF</b><b>HEIC</b><i>→</i><b class="to">JPG</b><b>MP4</b><i>→</i><b class="to">MP3</b></div>`,
  base64: `<div class="card two"><div>Zażółć 🦊</div><div class="arr">→</div><div class="mono">WmHFvMOzxYLEhyDwn6aK</div></div>`,
  'markdown-editor': `<div class="card" style="width:520px;padding:0;overflow:hidden;display:grid;grid-template-columns:1fr 1fr;font-size:21px;background:#fff;color:#1c1e21;border:0;box-shadow:0 0 120px rgba(255,255,255,.18)"><div style="padding:30px 24px;border-right:1px solid #ececea;font-family:'SF Mono',Menlo,monospace;font-size:18px;line-height:1.75;color:#6b7078"><b style="color:#1d4ed8"># Notes</b><br>- [x] Call<br>- [ ] <b style="color:#1c1e21">**Send**</b><br><br>&gt; Ship it</div><div style="padding:26px 24px;line-height:1.55"><div style="font:800 34px -apple-system,sans-serif;letter-spacing:-.02em;margin-bottom:12px">Notes</div><div style="color:#6b7078">☑ Call</div><div>☐ <b>Send</b></div><div style="margin-top:14px;border-left:3px solid #e3e3de;padding-left:12px;color:#3b3f45">Ship it</div></div></div>`,
  'send-files': `<div style="display:flex;align-items:center;gap:26px"><div class="card" style="width:190px;height:330px;padding:18px;border-radius:34px;background:#fff;color:#1c1e21;border:0;box-shadow:0 0 120px rgba(255,255,255,.18);display:flex;flex-direction:column;gap:12px"><div style="height:110px;border-radius:16px;background:linear-gradient(135deg,#a5b4fc,#4f46e5)"></div><div style="font:700 19px -apple-system,sans-serif">Screenshot.png</div><div style="height:10px;border-radius:99px;background:#eceaf8"><div style="width:72%;height:100%;border-radius:99px;background:#4f46e5"></div></div><div style="color:#6b7078;font:600 15px -apple-system,sans-serif">24 MB/s</div></div><div style="font:800 54px -apple-system,sans-serif;color:#fff">→</div><div class="card" style="width:250px;padding:22px;border-radius:22px;background:#fff;color:#1c1e21;border:0;box-shadow:0 0 120px rgba(255,255,255,.18)"><div style="width:206px;height:206px">${QR}</div></div></div>`
};
const og = (id, lang) => `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;background:#111316;color:#fff;font-family:-apple-system,"SF Pro Display","Segoe UI",Roboto,sans-serif;display:grid;grid-template-columns:600px 600px;overflow:hidden}
.l{padding:72px 0 64px 72px;display:flex;flex-direction:column}.k{font-size:24px;color:#9b9a94;letter-spacing:.02em}.k b{color:#d7f34b;font-weight:700}
h1{font-size:96px;line-height:1;letter-spacing:-.035em;margin:28px 0 24px;font-weight:800}p{font-size:31px;line-height:1.35;color:#cfcdc7;max-width:500px}
.by{margin-top:auto;display:flex;align-items:center;gap:16px;font-size:24px;color:#cfcdc7}.by img{width:56px;height:56px;border-radius:50%}
.r{display:grid;place-items:center;position:relative}
.mon{display:flex;flex-direction:column;align-items:center}.scr{width:470px;height:300px;background:#fff;border:14px solid #24272c;border-radius:18px;position:relative;box-shadow:0 0 120px rgba(255,255,255,.28)}
.dust{position:absolute;border-radius:50%;background:rgba(0,0,0,.28)}.d1{width:6px;height:6px;left:90px;top:70px}.d2{width:4px;height:4px;left:300px;top:180px}.d3{width:5px;height:5px;left:360px;top:60px}
.swipe{position:absolute;left:150px;top:110px;width:180px;height:70px;border-radius:50%;background:radial-gradient(closest-side,rgba(150,160,180,.18),transparent);transform:rotate(-12deg)}
.neck{width:60px;height:56px;background:#24272c}.foot{width:220px;height:14px;border-radius:8px;background:#24272c}
.tiles{display:grid;grid-template-columns:180px 180px;gap:24px}.tiles i{display:block;width:180px;height:180px}.tiles svg{display:block;border-radius:40px}.card{width:470px;padding:32px;border-radius:24px;background:#1b1e22;border:1px solid #2c3036;font-size:26px;line-height:1.45;color:#ecebe7}.mono{font-family:'SF Mono',Menlo,monospace;word-break:break-all}.card.mono{font-size:24px}.ok{margin-top:22px;font:700 24px -apple-system,sans-serif;color:#4ade80}.big{font:800 120px/1 -apple-system,sans-serif;letter-spacing:-.04em}.lbl{color:#9b9a94;font-size:28px;margin:8px 0 26px}.bars i{display:block;height:14px;border-radius:9px;background:#15803d;margin-top:14px}.chips{display:grid;grid-template-columns:auto auto auto;gap:22px 18px;align-items:center}.chips b{font:800 54px -apple-system,sans-serif;padding:14px 26px;border-radius:22px;background:#1b1e22;border:1px solid #2c3036;text-align:center}.chips b.to{background:#0e7490;border-color:#0e7490}.chips i{font-style:normal;font-size:44px;color:#9b9a94}.two{display:flex;flex-direction:column;gap:14px;font-size:34px}.two .arr{color:#9b9a94}.two .mono{color:#ff9f6b;font-size:30px}
</style></head><body><div class="l"><div class="k">ciunkos.com / <b>${lang === 'pl' ? 'darmowe narzędzia' : 'free tools'}</b></div><h1>${COPY[id][lang][0]}</h1><p>${COPY[id][lang][1]}</p><div class="by"><img src="${face}">Przemysław Zalewski</div></div><div class="r">${lang === 'pl' ? art[id].replace('>characters<', '>znaków<').replace('Signature verified', 'Podpis zgodny').replace(/Notes/g, 'Notatki').replace(/Call/g, 'Telefon').replace(/Send/g, 'Wyślij').replace(/Ship it/g, 'Do dzieła') : art[id]}</div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [id, svg] of Object.entries(ICONS)) for (const size of id === 'hub' ? [180] : [180, 192, 512]) {
  /* Full-bleed square: iOS and Android round the corners themselves. */
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block}</style>${svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`).replace(/ rx="\d+"/, ' rx="0"')}`);
  await page.screenshot({ path: `public/free-tools/icons/${id}-${size}.png` });
}
await page.setViewportSize({ width: 1200, height: 630 });
for (const p of PAIRS) {
  const id = `pair-${p.from}-${p.to}`;
  for (const lang of LANGS) {
    const f = fmtName(p.from, lang), t = fmtName(p.to, lang);
    COPY[id] = { [lang]: [lang === 'pl' ? `${f} na ${t}` : `${f} to ${t}`, lang === 'pl' ? 'Konwersja w Twojej przeglądarce. Nic nie jest wysyłane.' : 'Converted in your browser. Nothing is uploaded.'] };
    art[id] = `<div class="chips" style="grid-template-columns:auto auto auto"><b>${f}</b><i>→</i><b class="to">${t}</b></div>`;
    await page.setContent(og(id, lang));
    await page.screenshot({ path: `public/free-tools/og/${id}-${lang}.jpg`, type: 'jpeg', quality: 86 });
  }
}
for (const id of ['hub', ...LIVE]) for (const lang of LANGS) {
  await page.setContent(og(id, lang));
  await page.screenshot({ path: `public/free-tools/og/${id}-${lang}.jpg`, type: 'jpeg', quality: 88 });
}
await browser.close();
console.log('icons and OG cards written for', ['hub', ...LIVE].join(', '), TOOLS && HUB_NAME ? '' : '');
