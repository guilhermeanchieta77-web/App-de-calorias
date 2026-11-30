#!/usr/bin/env node
// Hook PostToolUse: depois de editar index.html (ou um .js do app), confere a sintaxe do JavaScript.
// Se houver erro, sai com código 2 e mostra a linha correspondente no arquivo editado.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

let input = "";
process.stdin.on("data", c => (input += c));
process.stdin.on("end", () => {
  let file;
  try { file = JSON.parse(input).tool_input.file_path; } catch { process.exit(0); }
  if (!file || !/(index\.html|\.js)$/.test(file) || /node_modules|tests[\/\\]fixtures/.test(file) || !fs.existsSync(file)) process.exit(0);

  const src = fs.readFileSync(file, "utf8");
  let code = src, lineOffset = 0;
  if (file.endsWith(".html")) {
    // Maior <script> sem src: é o código do app
    let best = null;
    for (const m of src.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      if (!best || m[1].length > best[1].length) best = m;
    }
    if (!best) process.exit(0);
    code = best[1];
    const start = best.index + best[0].indexOf(">") + 1;
    lineOffset = src.slice(0, start).split("\n").length - 1;
  }
  const tmp = path.join(os.tmpdir(), `xietaz-check-${process.pid}.js`);
  fs.writeFileSync(tmp, code);
  const r = spawnSync(process.execPath, ["--check", tmp], { encoding: "utf8" });
  fs.unlinkSync(tmp);
  if (r.status === 0) process.exit(0);

  const out = (r.stderr || r.stdout || "").replace(new RegExp(tmp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ":(\\d+)", "g"),
    (_, n) => `${path.basename(file)}:${Number(n) + lineOffset}`);
  process.stderr.write(`Erro de sintaxe no JavaScript de ${path.basename(file)}. O app não carrega assim; corrija antes de continuar.\n${out.split("\n").slice(0, 8).join("\n")}\n`);
  process.exit(2);
});
