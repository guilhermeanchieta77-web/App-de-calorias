/**
 * Xietaz Fit: sincronização com Google Planilhas.
 *
 * Cole este arquivo em Extensões > Apps Script de uma planilha nova e publique
 * como App da Web (veja planilha/LEIA-ME.md). O app guarda aqui uma cópia
 * completa dos dados (aba oculta "_dados") e as abas Pesagens, Treinos, Séries,
 * Cardio, Avaliações e Hábitos são reescritas a cada sincronização só para
 * consulta: o que for editado nelas NÃO volta para o app.
 *
 * @OnlyCurrentDoc
 */

// Troque pela mesma senha que você vai digitar no app (mínimo 12 caracteres).
const TOKEN = "TROQUE-ESTA-SENHA";

const DATA_SHEET = "_dados";
const CHUNK = 40000; // uma célula aceita até 50 mil caracteres

function doGet() {
  return out_({ ok: true, app: "xietaz-fit-sync", msg: "Script funcionando. A sincronização é feita pelo app." });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: "pedido-invalido" }); }
  if (TOKEN.length < 12 || TOKEN === "TROQUE-ESTA-SENHA") return out_({ ok: false, error: "senha-padrao" });
  if (!req || req.token !== TOKEN) return out_({ ok: false, error: "token" });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "ocupado" });
  try {
    const props = PropertiesService.getScriptProperties();
    const rev = Number(props.getProperty("REV") || 0);
    const sheetUrl = SpreadsheetApp.getActiveSpreadsheet().getUrl();

    if (req.action === "get") return out_({ ok: true, rev: rev, data: readData_(), sheetUrl: sheetUrl });

    if (req.action === "put") {
      // Se outro celular gravou depois da leitura, o app lê de novo, junta e tenta outra vez
      if (Number(req.baseRev) !== rev) return out_({ ok: false, error: "conflito", rev: rev });
      if (!req.data || typeof req.data !== "object" || Array.isArray(req.data)) return out_({ ok: false, error: "dados" });
      writeData_(req.data);
      props.setProperty("REV", String(rev + 1));
      let mirror = "ok";
      try { mirror_(req.data); } catch (err) { mirror = String(err && err.message || err); }
      return out_({ ok: true, rev: rev + 1, mirror: mirror, sheetUrl: sheetUrl });
    }
    return out_({ ok: false, error: "acao" });
  } finally {
    lock.releaseLock();
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Cópia completa (JSON em pedaços na aba oculta "_dados") ---------- */
function dataSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(DATA_SHEET);
  if (!sh) {
    sh = ss.insertSheet(DATA_SHEET);
    sh.getRange("A:A").setNumberFormat("@");
    sh.hideSheet();
  }
  return sh;
}

function readData_() {
  const sh = dataSheet_();
  const n = sh.getLastRow();
  if (!n) return null;
  // Cada pedaço começa com "j" para a planilha nunca tratá-lo como número ou fórmula
  const json = sh.getRange(1, 1, n, 1).getValues().map(function (r) { return String(r[0]).slice(1); }).join("");
  if (!json) return null;
  return JSON.parse(json);
}

function writeData_(data) {
  const json = JSON.stringify(data);
  const rows = [];
  for (let i = 0; i < json.length; i += CHUNK) rows.push(["j" + json.slice(i, i + CHUNK)]);
  const sh = dataSheet_();
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 1).setNumberFormat("@").setValues(rows);
}

/* ---------- Abas para consulta ---------- */
function mirror_(d) {
  const num = function (v) { return v === null || v === undefined || v === "" || isNaN(Number(v)) ? "" : Number(v); };
  // Texto que começa com = + - @ viraria fórmula: o apóstrofo força texto
  const txt = function (v) { const s = v === null || v === undefined ? "" : String(v); return /^[=+\-@]/.test(s) ? "'" + s : s; };
  const byDateDesc = function (a, b) { return String(b.date || "").localeCompare(String(a.date || "")); };
  const list = function (k) { return Array.isArray(d[k]) ? d[k].slice().sort(byDateDesc) : []; };

  writeTab_("Pesagens", ["Data", "Peso (kg)", "Gordura (%)", "Massa muscular (kg)", "Origem"],
    list("weightLog").map(function (w) { return [txt(w.date), num(w.weight), num(w.bodyFat), num(w.muscle), txt(w.source)]; }));

  const hist = list("workoutHistory");
  writeTab_("Treinos", ["Data", "Ficha", "Duração (min)", "Volume (kg)", "Exercícios", "Séries"],
    hist.map(function (h) {
      const ex = Array.isArray(h.exercises) ? h.exercises : [];
      const sets = ex.reduce(function (s, e) { return s + (Array.isArray(e.sets) ? e.sets.length : Number(e.setsDone) || 0); }, 0);
      return [txt(h.date), txt(h.workoutName), num(h.durationMin), num(h.totalVolume), ex.length, sets];
    }));

  const series = [];
  hist.forEach(function (h) {
    (Array.isArray(h.exercises) ? h.exercises : []).forEach(function (e) {
      const sets = Array.isArray(e.sets) && e.sets.length ? e.sets
        : [{ type: "N", weight: e.weight, reps: e.reps, rir: e.rir }];
      sets.forEach(function (s, i) {
        series.push([txt(h.date), txt(h.workoutName), txt(e.name), txt(e.muscle), i + 1, txt(s.type), num(s.weight), num(s.reps), num(s.rir)]);
      });
    });
  });
  writeTab_("Séries", ["Data", "Ficha", "Exercício", "Grupo", "Série", "Tipo", "Carga (kg)", "Reps", "RIR"], series);

  writeTab_("Cardio", ["Data", "Tipo", "Duração (min)", "Distância (km)", "kcal", "FC média", "FC máx", "Origem"],
    list("cardio").map(function (c) { return [txt(c.date), txt(c.type), num(c.durationMin), num(c.distanceKm), num(c.kcal), num(c.avgHr), num(c.maxHr), txt(c.source)]; }));

  writeTab_("Avaliações", ["Data", "Peso (kg)", "Altura (cm)", "Pescoço", "Cintura", "Quadril", "Peito", "Braço D", "Braço E", "Coxa D", "Coxa E", "Panturrilha", "Gordura informada (%)"],
    list("measurements").map(function (m) { return [txt(m.date), num(m.weight), num(m.height), num(m.neck), num(m.waist), num(m.hip), num(m.chest), num(m.armR), num(m.armL), num(m.thighR), num(m.thighL), num(m.calf), num(m.bfManual)]; }));

  const habits = d.habitsByDate && typeof d.habitsByDate === "object" ? d.habitsByDate : {};
  writeTab_("Hábitos", ["Data", "Água (L)", "Proteína (g)", "Calorias (kcal)", "Sono (h)"],
    Object.keys(habits).sort().reverse().map(function (k) { const h = habits[k] || {}; return [k, num(h.water), num(h.protein), num(h.calories), num(h.sleep)]; }));
}

function writeTab_(name, header, rows) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.setFrozenRows(1);
  }
  sh.clearContents();
  sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight("bold");
  if (rows.length) sh.getRange(2, 1, rows.length, header.length).setValues(rows);
}
