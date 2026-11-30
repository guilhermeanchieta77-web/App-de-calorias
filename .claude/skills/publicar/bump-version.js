#!/usr/bin/env node
// Sobe a versão do app em todos os lugares de uma vez:
//   sw.js       const CACHE = "musgo-fit-vN"   (o prefixo musgo-fit fica: é só o nome do cache)
//   index.html  Versão do app: <strong>N</strong>
//   README.md   menção a musgo-fit-vN
// Uso: node .claude/skills/publicar/bump-version.js [raiz-do-repositório]
const fs = require("fs");
const path = require("path");
const root = path.resolve(process.argv[2] || path.join(__dirname, "..", "..", ".."));
const f = n => path.join(root, n);

const sw = fs.readFileSync(f("sw.js"), "utf8");
const m = /const CACHE = "musgo-fit-v(\d+)"/.exec(sw);
if (!m) { console.error("Não achei const CACHE = \"musgo-fit-vN\" no sw.js"); process.exit(1); }
const cur = Number(m[1]), next = cur + 1;

const html = fs.readFileSync(f("index.html"), "utf8");
const labelRe = /(Versão do app: <strong>)(\d+)(<\/strong>)/;
const lm = labelRe.exec(html);
if (!lm) { console.error("Não achei o rótulo \"Versão do app: <strong>N</strong>\" no index.html"); process.exit(1); }
if (Number(lm[2]) !== cur) console.warn(`Aviso: rótulo estava em ${lm[2]} e o sw.js em ${cur}; os dois vão para ${next}.`);

fs.writeFileSync(f("sw.js"), sw.replace(m[0], `const CACHE = "musgo-fit-v${next}"`));
fs.writeFileSync(f("index.html"), html.replace(labelRe, `$1${next}$3`));
if (fs.existsSync(f("README.md"))) {
  const rd = fs.readFileSync(f("README.md"), "utf8");
  fs.writeFileSync(f("README.md"), rd.replace(/musgo-fit-v\d+/g, `musgo-fit-v${next}`));
}
console.log(`Versão ${cur} -> ${next}`);
