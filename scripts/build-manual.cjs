// Gera public/manual-operador.pdf a partir de docs/manual/manual.html (Chromium/Playwright).
// Uso: node scripts/build-manual.cjs
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const root = path.resolve(__dirname, '..');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`file://${path.join(root, 'docs/manual/manual.html')}`, { waitUntil: 'networkidle' });
  await page.pdf({
    path: path.join(root, 'public/manual-operador.pdf'),
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: '<div style="width:100%;font-size:8px;color:#999;padding:0 15mm;display:flex;justify-content:space-between;font-family:Inter,sans-serif"><span>Manual do Operador · Vinicius Cavalcante Visagismo</span><span><span class="pageNumber"></span>/<span class="totalPages"></span></span></div>',
  });
  await browser.close();
  console.log('PDF gerado em public/manual-operador.pdf');
})();
