#!/usr/bin/env node
// Hook PreToolUse: bloqueia edições que removam ou renomeiem as chaves de armazenamento do app.
// Trocar essas chaves faz os celulares "perderem" os dados (eles continuam salvos com o nome antigo).
const fs = require("fs");
const KEYS = ["musgo_fit_pro_v3", "musgo_fit_active_session", "musgo_fit_theme", "MusgoFitDB"];

let input = "";
process.stdin.on("data", c => (input += c));
process.stdin.on("end", () => {
  let ti;
  try { ti = JSON.parse(input).tool_input || {}; } catch { process.exit(0); }
  const file = ti.file_path || "";
  if (!/index\.html$/.test(file)) process.exit(0);
  const count = (s, k) => (String(s || "").split(k).length - 1);
  const pairs = [];
  if (ti.old_string !== undefined) pairs.push([ti.old_string, ti.new_string]);
  if (Array.isArray(ti.edits)) ti.edits.forEach(e => pairs.push([e.old_string, e.new_string]));
  if (ti.content !== undefined && fs.existsSync(file)) pairs.push([fs.readFileSync(file, "utf8"), ti.content]);
  const lost = KEYS.filter(k => pairs.some(([a, b]) => count(b, k) < count(a, k)));
  if (!lost.length) process.exit(0);
  process.stderr.write(
    `Edição bloqueada: ela remove ou renomeia a chave de armazenamento ${lost.join(", ")}.\n` +
    `Essas chaves guardam os dados nos celulares; mudar o nome faz o app abrir vazio. ` +
    `Mantenha o texto exato da chave. Se a mudança for intencional (com migração dos dados), peça ao dono para fazê-la manualmente.\n`
  );
  process.exit(2);
});
