// Testes do Xietaz Fit: abre o app no Chromium (Playwright) e confere as funções principais.
// Uso: npm install && npx playwright install chromium && npm test
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const APP = "file://" + path.resolve(__dirname, "..", "index.html");
const FIX = path.join(__dirname, "fixtures");
let failed = 0, passed = 0;
function check(name, ok, extra = "") {
  if (ok) { passed++; console.log("  ok  " + name); }
  else { failed++; console.log("  FALHOU  " + name + (extra ? " → " + extra : "")); }
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto(APP);
    await page.waitForTimeout(300);
    return page;
  };

  console.log("Carregamento e abas");
  const p = await newPage();
  check("app carrega sem erro de script", await p.evaluate(() => typeof appData === "object" && typeof normalizeData === "function"));
  await p.evaluate(() => { appData = normalizeData(getDemoData()); saveData(); });
  for (const tab of ["hoje", "treinos", "corpo", "fotos", "analises"]) {
    await p.evaluate(t => switchTab(t), tab);
    await p.waitForTimeout(80);
  }
  check("todas as abas renderizam sem erro", errors.length === 0, errors.join(" | "));

  console.log("Mesclagem entre aparelhos");
  const merge = await p.evaluate(() => {
    const t = Date.now();
    const A = normalizeData(getEmptyData()), B = normalizeData(getEmptyData());
    A.measurements.push({ id: "m_a1", date: "2026-11-20", weight: 101, height: 180, updatedAt: t - 5000 });
    A.measurements.push({ id: "m_a2", date: "2026-11-22", weight: 100.8, height: 180, updatedAt: t - 4000 });
    A.habitsByDate["2026-11-21"] = { water: 2, protein: 100, updatedAt: t - 3000 };
    B.workoutHistory.push({ id: "h_b1", date: "2026-11-29", workoutName: "B", exercises: [], updatedAt: t });
    B.habitsByDate["2026-11-21"] = { water: 3, protein: 150, updatedAt: t };
    B.weightLog.push({ id: "wl_b1", date: "2026-11-28", weight: 100.4, source: "manual", updatedAt: t });
    let b2 = mergeAppData(B, A).data;                  // B recebe A
    A.measurements = A.measurements.filter(m => m.id !== "m_a2"); A.deleted["m:m_a2"] = t + 1;  // A apaga m_a2
    let a2 = mergeAppData(A, b2).data;                 // A recebe B (que ainda tem m_a2)
    const again = mergeAppData(a2, b2).added;
    return { aMeas: a2.measurements.map(m => m.id).sort().join(","), aHist: a2.workoutHistory.length, water: a2.habitsByDate["2026-11-21"].water, wl: a2.weightLog.length, again: again.treinos + again.medidas + again.pesagens };
  });
  check("exclusão não ressuscita na mesclagem", merge.aMeas === "m_a1", merge.aMeas);
  check("dados do outro aparelho chegam", merge.aHist === 1 && merge.wl === 1);
  check("hábito mais recente vence", merge.water === 3);
  check("mesclar de novo não duplica", merge.again === 0);

  console.log("Relatórios");
  for (const d of [7, 30, 90, 365]) {
    const txt = await p.evaluate(d => { appData = normalizeData(getDemoData()); const r = buildReport(d); return reportText(r) + reportHTML(r); }, d);
    check(`relatório ${d} dias sem NaN/undefined/-0`, !/NaN|undefined|Infinity|-0,0|-0%/.test(txt));
  }
  const pdf = await p.evaluate(() => {
    appData = normalizeData(getDemoData());
    return [7, 30, 90, 365].map(d => {
      const bytes = reportPDF(buildReport(d));
      let str = ""; for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
      const xref = Number((/startxref\n(\d+)/.exec(str) || [])[1]);
      return { ok: str.startsWith("%PDF-1.4") && str.endsWith("%%EOF") && str.slice(xref, xref + 4) === "xref", pages: (str.match(/\/Type \/Page /g) || []).length, bad: /NaN|undefined|Infinity/.test(str) };
    });
  });
  check("PDF gerado no app é válido (7, 30, 90 e 365 dias)", pdf.every(x => x.ok && x.pages >= 1 && !x.bad), JSON.stringify(pdf));
  const empty = await p.evaluate(() => { appData = normalizeData(getEmptyData()); const r = buildReport(30); return reportText(r) + reportHTML(r); });
  check("relatório vazio sem NaN/undefined", !/NaN|undefined|Infinity/.test(empty));

  console.log("Tendências e estagnação");
  const trends = await p.evaluate(() => {
    appData = normalizeData(getEmptyData());
    const mk = (name, muscle, w) => ({ name, muscle, setsDone: 3, weight: w, reps: 8, rir: 1, sets: [0, 1, 2].map(() => ({ type: "N", weight: w, reps: 8, rir: 1 })) });
    for (let i = 0; i < 12; i++) appData.workoutHistory.push({ id: "h_t" + i, date: daysAgoISO(44 - i * 4), workoutName: "T", exercises: [
      mk("Supino T", "Peito", 70 + i * 1.5),
      mk("Agachamento T", "Pernas", i < 4 ? 90 + i * 2.5 : 97.5),
      mk("Remada T", "Costas", i < 8 ? 60 + i : 66 - (i - 8) * 3)
    ] });
    return ["Supino T", "Agachamento T", "Remada T"].map(n => exerciseTrend(n).status).join(",");
  });
  check("classifica evoluindo, estagnado e em queda", trends === "evoluindo,estagnado,queda", trends);
  const subs = await p.evaluate(() => substitutesFor("Agachamento Livre", "Pernas").map(s => s.name));
  check("sugere trocas do mesmo grupo", subs.length >= 3 && !subs.includes("Agachamento Livre") && subs.includes("Hack Machine"), subs.join(", "));

  console.log("Volume e recuperação");
  const vr = await p.evaluate(() => {
    appData = normalizeData(getEmptyData());
    appData.workoutHistory.push({ id: "h_" + (Date.now() - 3600000), date: todayISO(), workoutName: "P", exercises: [
      { name: "Supino Reto Barra", muscle: "Peito", setsDone: 4, sets: [0, 1, 2, 3].map(() => ({ type: "N", weight: 80, reps: 8, rir: 1 })) }] });
    const va = volumeAnalysis();
    const rec1 = muscleRecovery().Peito.pct;
    appData.sorenessByDate[todayISO()] = { groups: { "Pernas": 3 }, updatedAt: Date.now() };
    const legs = muscleRecovery().Pernas.pct;
    return { peito: va.find(x => x.group === "Peito").sets, tri: va.find(x => x.group === "Tríceps").sets, rec1, legs };
  });
  check("supino conta 4 séries de peito e 2 de tríceps", vr.peito === 4 && vr.tri === 2, JSON.stringify(vr));
  check("peito fatigado logo após o treino", vr.rec1 < 85, String(vr.rec1));
  check("dor forte limita a recuperação", vr.legs <= 35, String(vr.legs));

  console.log("Peso diário e calorias");
  const wt = await p.evaluate(() => {
    appData = normalizeData(getEmptyData());
    appData.goals.targetWeight = 92; appData.goals.calories = 2600;
    // Perdendo só ~0,2 kg/semana por 3 semanas
    for (let i = 20; i >= 0; i--) appData.weightLog.push({ id: "wl" + i, date: daysAgoISO(i), weight: 100 + i * 0.03, source: "manual" });
    const slow = weightTrend();
    appData.weightLog = [];
    for (let i = 20; i >= 0; i--) appData.weightLog.push({ id: "wl" + i, date: daysAgoISO(i), weight: 100 + i * 0.11, source: "manual" });
    const ok = weightTrend();
    return { slowLabel: slow.label, newCal: slow.newCal, okLabel: ok.label };
  });
  check("perda lenta por 2 semanas sugere tirar calorias", wt.slowLabel === "Abaixo do ritmo" && wt.newCal === 2425, JSON.stringify(wt));
  check("perda de ~0,8 kg/sem fica no ritmo", wt.okLabel === "No ritmo", wt.okLabel);

  console.log("Importação do Samsung Health");
  const files = fs.readdirSync(FIX).filter(f => f.endsWith(".csv")).map(f => fs.readFileSync(path.join(FIX, f), "utf8"));
  const imp = await p.evaluate(texts => {
    appData = normalizeData(getEmptyData());
    const parsed = texts.map(parseSamsungCSV);
    const r1 = importSamsungRecords(parsed);
    const r2 = importSamsungRecords(texts.map(parseSamsungCSV));
    const run = appData.cardio.filter(c => c.type === "corrida").sort((a, b) => a.startMs - b.startMs);
    return { r1, r2, runs: run.length, km: run[0].distanceKm, min: run[0].durationMin, hr: run[0].avgHr, late: run[1].date, walk: appData.cardio.filter(c => c.type === "caminhada").length,
      other: appData.cardio.filter(c => c.type === "outro").length, weights: appData.weightLog.map(w => w.weight + "/" + w.bodyFat).join(","), pace: fmtPace(cardioPace(run[0])) };
  }, files);
  check("importa 2 corridas, 1 caminhada e 1 outro", imp.runs === 2 && imp.walk === 1 && imp.other === 1, JSON.stringify(imp));
  check("converte distância, duração e FC", imp.km === 5.1 && imp.min === 30 && imp.hr === 152 && imp.pace === "5:53/km", JSON.stringify(imp));
  check("usa o fuso do arquivo (01:30 UTC−3 = dia anterior)", imp.late === "2026-11-20", imp.late);
  check("importa peso e % de gordura, ignora linha vazia", imp.weights === "100.6/25.9,101.1/27.5", imp.weights);
  check("importar de novo não duplica", imp.r2.cardio === 0 && imp.r2.weight === 0 && imp.r2.dup === 6, JSON.stringify(imp.r2));

  console.log("Telas novas");
  await p.evaluate(() => { appData = normalizeData(getDemoData()); saveData(); switchTab("corpo"); switchTab("hoje"); switchTab("analises"); openSwapSheet("Supino Reto Barra", "Peito"); });
  check("folha de troca abre com sugestões", await p.evaluate(() => document.querySelectorAll("#swap-body button").length > 0));
  console.log("Sons do treino");
  await p.evaluate(() => {
    appData = normalizeData(getDemoData()); saveData();
    window.__tones = []; window.__ctxCalls = 0;
    const origTone = playTone, origCtx = getAudioCtx;
    window.playTone = k => { __tones.push(k); origTone(k); };
    window.getAudioCtx = () => { __ctxCalls++; return origCtx(); };
    safeStorageSet("musgo_fit_sound", "on");
    startWorkoutSession(appData.workouts[0].id, true);
    toggleActiveSet(0, 0);
    restEndAt = Date.now() + 3200; // descanso curto para ouvir a contagem e o fim
  });
  await p.waitForTimeout(3800);
  const snd = await p.evaluate(() => ({ tones: __tones.slice(), ctx: __ctxCalls }));
  check("marcar série toca o tique", snd.tones[0] === "set", JSON.stringify(snd.tones));
  check("contagem 3-2-1 e fim do descanso", snd.tones.filter(t => t === "count").length === 3 && snd.tones.includes("rest"), JSON.stringify(snd.tones));
  const off = await p.evaluate(() => {
    toggleSound();
    const before = __ctxCalls;
    toggleActiveSet(0, 1);
    const btn = document.querySelector("[data-sound-btn]").textContent;
    const r = { silent: __ctxCalls === before, stored: localStorage.getItem("musgo_fit_sound"), btn };
    toggleSound();
    stopRestTimer();
    return r;
  });
  check("botão desliga os sons e guarda a escolha", off.silent && off.stored === "off" && off.btn === "🔇", JSON.stringify(off));
  check("finalizar treino toca a fanfarra", await p.evaluate(() => { __tones = []; finishWorkoutSession(); return __tones.includes("finish"); }));

  console.log("Painel da série (treino ativo)");
  const pnl = await p.evaluate(() => {
    appData = normalizeData(getDemoData()); saveData();
    switchTab("treinos");
    startWorkoutSession(appData.workouts[0].id, true);
    const r = {};
    r.inicio = JSON.stringify(getCursor());
    r.semAbas = document.body.classList.contains("in-session") && !document.getElementById("set-panel").classList.contains("hidden");
    const ex0 = activeSession.exercises[0], step = loadStep(ex0), w0 = ex0.sets[1].weight;
    panelStep("weight", step);                      // muda a carga da série 1
    r.acompanha = ex0.sets.every(s => s.weight === w0 + step);
    panelRir(1);
    panelMark();                                    // marca a série 1
    r.marcou = ex0.sets[0].done && ex0.sets[0].rir === 1 && ex0.sets[0].weight === w0 + step;
    r.avancou = JSON.stringify(getCursor());
    selectSet(0, 0); panelMark();                   // desmarca a série 1 pela lista
    r.desmarcou = !ex0.sets[0].done;
    activeSession.exercises.forEach((e, ei) => e.sets.forEach((s, si) => { if (!s.done) { activeSession.cursor = { ei, si }; panelMark(); } }));
    r.fim = document.getElementById("set-panel").textContent.includes("Finalizar treino");
    switchTab("hoje");
    r.voltaAbas = !document.body.classList.contains("in-session") && document.getElementById("set-panel").classList.contains("hidden");
    stopRestTimer(); activeSession = null; persistActiveSession();
    return r;
  });
  check("painel começa na série 1 e esconde as abas", pnl.inicio === '{"ei":0,"si":0}' && pnl.semAbas, JSON.stringify(pnl));
  check("+kg leva as próximas séries junto", pnl.acompanha, JSON.stringify(pnl));
  check("marcar grava carga e RIR e pula para a próxima", pnl.marcou && pnl.avancou === '{"ei":0,"si":1}', JSON.stringify(pnl));
  check("tocar na série feita permite desmarcar", pnl.desmarcou, JSON.stringify(pnl));
  check("tudo feito: painel mostra Finalizar; fora do treino as abas voltam", pnl.fim && pnl.voltaAbas, JSON.stringify(pnl));

  console.log("Alarme do descanso no APK (ponte simulada)");
  const nat = await p.evaluate(() => {
    const st = { endAt: 0, fired: false, seq: 0 }, calls = [];
    window.XietazAndroid = {
      scheduleRest: (endAt, label, sound) => { calls.push(["agendar", label, sound]); st.endAt = endAt; st.fired = false; return st.seq; },
      cancelRest: () => { calls.push(["cancelar"]); st.endAt = 0; return st.seq; },
      restState: () => JSON.stringify(st)
    };
    appData = normalizeData(getDemoData()); saveData();
    switchTab("treinos");
    startWorkoutSession(appData.workouts[0].id, true);
    const tones = []; const origTone = playTone; window.playTone = k => { tones.push(k); };
    panelMark();                                         // marca a série 1: descanso começa
    const r = { agendou: calls.some(c => c[0] === "agendar"), rotulo: calls.filter(c => c[0] === "agendar").pop()?.[1] || "" };
    // +30s apertado na notificação
    const antes = restEndAt; st.endAt = restEndAt + 30000; st.seq++; tickRestTimer();
    r.mais30 = restEndAt === antes + 30000;
    // o Android já tocou o alarme com o app fora da tela: ao voltar, não toca de novo
    st.fired = true; st.seq++; tickRestTimer();
    r.paradoSemSom = !restEndAt && !tones.includes("rest");
    // Pular pelo app avisa o Android
    startRestTimer(60); calls.length = 0; stopRestTimer();
    r.cancelou = calls.some(c => c[0] === "cancelar");
    window.playTone = origTone; delete window.XietazAndroid;
    activeSession = null; persistActiveSession(); switchTab("hoje");
    return r;
  });
  check("marcar série agenda o alarme com a próxima série no texto", nat.agendou && nat.rotulo.includes("série 2/"), JSON.stringify(nat));
  check("+30s da notificação chega ao app", nat.mais30, JSON.stringify(nat));
  check("alarme já tocado no Android não toca de novo no app", nat.paradoSemSom, JSON.stringify(nat));
  check("pular no app cancela o alarme do Android", nat.cancelou, JSON.stringify(nat));

  console.log("Tela acesa e ajuste série a série");
  const tela = await p.evaluate(async () => {
    const calls = [];
    window.XietazAndroid = { keepScreenOn: on => calls.push(on) };
    appData = normalizeData(getDemoData()); saveData();
    switchTab("treinos");
    startWorkoutSession(appData.workouts[0].id, true);
    const ligou = calls[calls.length - 1] === true;
    activeSession = null; persistActiveSession();
    const desligou = calls[calls.length - 1] === false;
    delete window.XietazAndroid; switchTab("hoje");
    return { ligou, desligou };
  });
  check("tela fica acesa durante o treino (APK)", tela.ligou, JSON.stringify(tela));
  check("tela volta ao normal ao sair do treino (APK)", tela.desligou, JSON.stringify(tela));

  const adj = await p.evaluate(() => {
    appData = normalizeData(getDemoData()); appData.goals.effortScale = "rir"; saveData();
    switchTab("treinos");
    startWorkoutSession(appData.workouts[0].id, true);
    activeSession.mode = "normal";
    const ei = activeSession.exercises.findIndex(e => !isTimed(e) && e.sets.length >= 2 && (Number(e.weight) || 0) > 0);
    const ex = activeSession.exercises[ei];
    ex.repRange = "8-12"; ex.targetRir = 2; ex.step = 2.5;
    const set = (w, r, rir) => { Object.assign(ex.sets[0], { type: "N", weight: w, reps: r, rir, done: true }); Object.assign(ex.sets[1], { type: "N", weight: w, reps: 8, done: false }); };
    const r = {};
    r.semAnterior = intraSetSuggestion(ex, 0) === null;
    set(60, 8, 2);  r.noAlvo = intraSetSuggestion(ex, 1);      // no alvo: mantém a carga
    set(60, 12, 5); r.facil = intraSetSuggestion(ex, 1);       // sobrou muito: sobe
    set(60, 6, 0);  r.pesado = intraSetSuggestion(ex, 1);      // falha abaixo da faixa: desce
    set(60, 8, null); r.semRir = intraSetSuggestion(ex, 1);    // sem RIR e na faixa: nada a sugerir
    set(60, 12, 5);
    activeSession.cursor = { ei, si: 1 }; renderActiveWorkout();
    r.painel = document.getElementById("set-panel").textContent.includes("Ajuste pela série anterior");
    applyIntraSuggestion();
    r.aplicou = ex.sets[1].weight === r.facil.weight;
    activeSession.mode = "deload"; r.deload = intraSetSuggestion(ex, 1) === null;
    activeSession = null; persistActiveSession(); switchTab("hoje");
    return r;
  });
  check("sem série anterior não há ajuste", adj.semAnterior, JSON.stringify(adj));
  check("série no alvo mantém a carga", adj.noAlvo && adj.noAlvo.weight === 60, JSON.stringify(adj.noAlvo));
  check("série fácil sobe no máximo 2 saltos", adj.facil && adj.facil.weight > 60 && adj.facil.weight <= 65, JSON.stringify(adj.facil));
  check("série pesada demais reduz a carga", adj.pesado && adj.pesado.weight < 60, JSON.stringify(adj.pesado));
  check("sem RIR marcado e na faixa não sugere", adj.semRir === null, JSON.stringify(adj.semRir));
  check("painel mostra o ajuste e o botão aplica", adj.painel && adj.aplicou, JSON.stringify(adj));
  check("deload não ajusta série a série", adj.deload, JSON.stringify(adj));

  console.log("Backup automático");
  const ab = await p.evaluate(() => {
    const files = [];
    let fail = false;
    window.XietazAndroid = { autoBackup: (name, json) => { if (fail) return "erro"; files.push({ name, data: JSON.parse(json) }); return "ok"; } };
    localStorage.removeItem("musgo_fit_auto_backup");
    appData = normalizeData(getDemoData()); appData.lastBackupAt = null; saveData();
    const r = {};
    r.abertura1 = runAutoBackup("abertura");                 // nunca feito: salva
    r.abertura2 = runAutoBackup("abertura");                 // feito agora: não repete
    switchTab("treinos");
    startWorkoutSession(appData.workouts[0].id, true);
    panelMark();
    finishWorkoutSession();
    closeSheet("sheet-celebration");
    r.arquivos = files.length;
    r.nome = files[files.length - 1].name;
    r.temTreino = files[files.length - 1].data.workoutHistory.length === appData.workoutHistory.length;
    r.semFotos = !("progressPhotos" in files[files.length - 1].data);
    r.marcouData = !!appData.lastBackupAt;
    r.semLembrete = !document.getElementById("celebration-body").innerHTML.includes("celebration-backup");
    r.status = document.getElementById("auto-backup-status").textContent.includes("Backup automático");
    // falha no Android: não finge que fez backup
    fail = true; const antes = appData.lastBackupAt;
    localStorage.removeItem("musgo_fit_auto_backup");
    r.falhaOk = runAutoBackup("abertura") === false && appData.lastBackupAt === antes;
    delete window.XietazAndroid;
    // sem o APK (iPhone): lembrete de um toque na tela de treino finalizado
    appData.lastBackupAt = new Date(Date.now() - 10 * 86400000).toISOString();
    startWorkoutSession(appData.workouts[0].id, true);
    panelMark();
    finishWorkoutSession();
    r.lembreteIphone = !!document.getElementById("celebration-backup");
    r.semAutoIphone = runAutoBackup("treino") === false;
    closeSheet("sheet-celebration"); switchTab("hoje");
    return r;
  });
  check("APK: backup ao abrir se nunca foi feito, sem repetir logo em seguida", ab.abertura1 && !ab.abertura2, JSON.stringify(ab));
  check("APK: finalizar treino grava o backup do dia com o treino novo", ab.arquivos === 2 && /^xietaz-fit-auto-\d{4}-\d\d-\d\d\.json$/.test(ab.nome) && ab.temTreino, JSON.stringify(ab));
  check("APK: backup automático sem fotos e marca a data do backup", ab.semFotos && ab.marcouData, JSON.stringify(ab));
  check("APK: sem lembrete manual e com status no card de backup", ab.semLembrete && ab.status, JSON.stringify(ab));
  check("APK: falha ao gravar não conta como backup", ab.falhaOk, JSON.stringify(ab));
  check("iPhone: lembrete de backup ao finalizar treino após 7 dias", ab.lembreteIphone && ab.semAutoIphone, JSON.stringify(ab));

  check("sem erros de JavaScript", errors.length === 0, errors.join(" | "));

  await browser.close();
  console.log(`\n${passed} ok, ${failed} falha(s)`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
