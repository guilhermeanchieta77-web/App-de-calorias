// Tira prints do app no tamanho de celular, nos temas claro e escuro, com dados de exemplo.
// Uso: node tests/prints.js [pasta-de-saída]   (padrão: ./prints)
// Gera: <tema>-<aba>.png (tela inteira rolada) e um relatório de problemas automáticos no terminal.
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.resolve(process.argv[2] || "prints");
const APP = "file://" + path.resolve(__dirname, "..", "index.html");
const TABS = ["hoje", "treinos", "corpo", "fotos", "analises"];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const problems = [];
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: theme });
    const page = await ctx.newPage();
    page.on("pageerror", e => problems.push(`[${theme}] erro JS: ${e.message}`));
    await page.goto(APP);
    await page.waitForTimeout(300);
    await page.evaluate(t => { appData = normalizeData(getDemoData()); saveData(); applyTheme(t); }, theme);
    for (const tab of TABS) {
      await page.evaluate(t => switchTab(t), tab);
      await page.waitForTimeout(250);
      const file = path.join(OUT, `${theme}-${tab}.png`);
      await page.screenshot({ path: file, fullPage: true });
      // Checagens automáticas: rolagem horizontal e texto que vaza do contêiner
      const issues = await page.evaluate(() => {
        const out = [];
        const doc = document.documentElement;
        if (doc.scrollWidth > doc.clientWidth + 1) out.push(`rolagem horizontal (${doc.scrollWidth}px > ${doc.clientWidth}px)`);
        document.querySelectorAll(".view-section.active *").forEach(el => {
          const r = el.getBoundingClientRect();
          if (r.width && (r.right > window.innerWidth + 1 || r.left < -1) && getComputedStyle(el).position !== "fixed") {
            const tag = el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : el.tagName.toLowerCase();
            out.push(`elemento sai da tela: ${tag} (${Math.round(r.left)}–${Math.round(r.right)}px)`);
          }
        });
        return [...new Set(out)].slice(0, 8);
      });
      issues.forEach(i => problems.push(`[${theme}/${tab}] ${i}`));
      console.log(`ok ${path.relative(process.cwd(), file)}`);
    }
    await ctx.close();
  }
  await browser.close();
  console.log(problems.length ? `\nProblemas encontrados:\n- ${problems.join("\n- ")}` : "\nNenhum problema automático encontrado.");
})().catch(e => { console.error(e); process.exit(1); });
