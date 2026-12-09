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

  console.log("Tela do treino (tela cheia, descanso e lista)");
  const fx = await p.evaluate(() => {
    appData = normalizeData(getDemoData()); saveData();
    switchTab("treinos");
    startWorkoutSession(appData.workouts[0].id, true);
    const r = {};
    const vis = id => !document.getElementById(id).classList.contains("hidden");
    r.telaCheia = vis("active-workout-view") && getComputedStyle(document.querySelector(".app-main")).display === "none";
    r.umExercicio = document.querySelectorAll("#active-exercises .fx-name").length === 1 && document.querySelector("#active-exercises .fx-name").textContent === activeSession.exercises[0].name;
    panelMark();                                      // conclui a série 1
    r.naoAbreSozinho = !vis("fx-rest") && !!document.querySelector("#set-panel .fx-strip");
    r.botao = document.querySelector("#set-panel .sp-mark").textContent.includes("Concluir série 2");
    document.querySelector("#set-panel .fx-strip").click();   // toca na faixa
    r.abriu = vis("fx-rest") && /\d:\d\d/.test(document.querySelector("#fx-rest [data-rest-time]").textContent);
    r.proxima = document.getElementById("fx-rest-body").textContent.includes("Série 2 de");
    const antes = restRemaining; adjustRestTimer(30);
    r.mais30 = restRemaining === antes + 30 && restTotal >= restRemaining;
    correctSet(0, 0);                                 // "Corrigir" a série feita
    r.corrigir = !vis("fx-rest") && JSON.stringify(getCursor()) === '{"ei":0,"si":0}' && document.querySelector("#set-panel").textContent.includes("Desmarcar");
    panelStep("reps", 1);
    r.editouFeita = activeSession.exercises[0].sets[0].done && activeSession.exercises[0].sets[0].reps === activeSession.exercises[0].sets[1].reps + 1;
    resumeOpenSet();
    r.voltou = JSON.stringify(getCursor()) === '{"ei":0,"si":1}';
    // sessão salva guarda a duração cheia do descanso
    r.salvaTotal = JSON.parse(localStorage.getItem("musgo_fit_active_session")).rest.total === restTotal;
    openRestLayer(); stopRestTimer();
    r.pularFecha = !vis("fx-rest") && !document.querySelector("#set-panel .fx-strip");
    // lista do treino
    openListLayer();
    r.lista = vis("fx-list") && document.querySelectorAll("#fx-list-body .fx-ex").length === activeSession.exercises.length;
    pickExercise(1);
    r.escolheu = !vis("fx-list") && getCursor().ei === 1;
    // fora da tela do treino: faixa flutuante leva de volta ao descanso
    startRestTimer(60);
    switchTab("hoje");
    r.sai = !vis("active-workout-view") && vis("rest-float") && getComputedStyle(document.getElementById("rest-float")).display !== "none";
    openRestFromAnywhere();
    r.volta = currentTab === "treinos" && vis("active-workout-view") && vis("fx-rest");
    stopRestTimer(); activeSession = null; persistActiveSession(); switchTab("hoje");
    r.fechouTudo = !vis("active-workout-view") && !vis("fx-rest") && !vis("fx-list");
    return r;
  });
  check("treino abre em tela cheia, um exercício por vez", fx.telaCheia && fx.umExercicio, JSON.stringify(fx));
  check("concluir série inicia o descanso sem abrir o timer; botão vai para a série 2", fx.naoAbreSozinho && fx.botao, JSON.stringify(fx));
  check("tocar na faixa abre o timer grande com a próxima série", fx.abriu && fx.proxima && fx.mais30, JSON.stringify(fx));
  check("Corrigir abre a série feita para editar e volta para a próxima", fx.corrigir && fx.editouFeita && fx.voltou, JSON.stringify(fx));
  check("pular descanso fecha o timer; sessão salva a duração do descanso", fx.pularFecha && fx.salvaTotal, JSON.stringify(fx));
  check("lista mostra todos os exercícios e troca o atual", fx.lista && fx.escolheu, JSON.stringify(fx));
  check("fora do treino a faixa flutuante volta ao descanso", fx.sai && fx.volta && fx.fechouTudo, JSON.stringify(fx));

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
    r.painel = document.getElementById("active-workout-view").textContent.includes("Ajuste pela série anterior");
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

  console.log("Sincronização com Google Planilhas");
  {
    // Servidor falso com as mesmas regras do planilha/Codigo.gs (senha, rev, conflito)
    const URL_S = "https://script.google.com/macros/s/TESTE/exec";
    const TOKEN = "senha-de-teste-123";
    const srv = { rev: 0, data: null, puts: 0, forceConflict: 0 };
    const handler = async route => {
      const req = JSON.parse(route.request().postData() || "{}");
      let body;
      if (req.token !== TOKEN) body = { ok: false, error: "token" };
      else if (req.action === "get") body = { ok: true, rev: srv.rev, data: srv.data, sheetUrl: "https://docs.google.com/spreadsheets/d/x/edit" };
      else if (req.action === "put") {
        if (srv.forceConflict > 0) { srv.forceConflict--; srv.rev++; }
        if (req.baseRev !== srv.rev) body = { ok: false, error: "conflito", rev: srv.rev };
        else { srv.data = JSON.parse(JSON.stringify(req.data)); srv.rev++; srv.puts++; body = { ok: true, rev: srv.rev }; }
      }
      await route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) });
    };
    const A = await newPage(), B = await newPage();
    await A.route("https://script.google.com/**", handler);
    await B.route("https://script.google.com/**", handler);
    const setup = (pg, extra) => pg.evaluate(([u, t, extra]) => {
      appData = normalizeData(getEmptyData());
      const now = Date.now();
      if (extra === "A") {
        appData.measurements.push({ id: "m_s1", date: "2026-11-20", weight: 100, height: 180, updatedAt: now });
        appData.workoutHistory.push({ id: "h_s1", date: "2026-11-21", workoutName: "A", durationMin: 50, exercises: [{ name: "Supino", muscle: "Peito", sets: [{ type: "N", weight: 80, reps: 8, rir: 2 }] }], updatedAt: now });
      } else appData.weightLog.push({ id: "wl_s1", date: "2026-11-22", weight: 99.5, source: "manual", updatedAt: now });
      cloudQuiet = true; saveData(); cloudQuiet = false;
      localStorage.setItem("musgo_fit_cloud_sync", JSON.stringify({ url: u, token: t }));
    }, [URL_S, TOKEN, extra]);
    await A.waitForTimeout(1500); // passa a sincronização de abertura (ainda sem planilha conectada)
    await setup(A, "A"); await setup(B, "B");

    const okA1 = await A.evaluate(() => cloudSync("manual"));
    check("primeiro celular envia tudo para a planilha", okA1 && srv.data && srv.data.measurements.length === 1 && srv.data.workoutHistory.length === 1 && !("lastBackupAt" in srv.data), JSON.stringify({ okA1, rev: srv.rev }));
    const b = await B.evaluate(async () => { const ok = await cloudSync("manual"); return { ok, m: appData.measurements.length, h: appData.workoutHistory.length, wl: appData.weightLog.length, sheet: cloudConfig().sheetUrl, lastMerge: !!appData.lastMergeAt }; });
    check("segundo celular recebe os dados do primeiro e envia os seus", b.ok && b.m === 1 && b.h === 1 && b.wl === 1 && srv.data.weightLog.length === 1, JSON.stringify(b));
    check("guarda o link da planilha e marca a sincronização", b.sheet && b.lastMerge, JSON.stringify(b));
    const a2 = await A.evaluate(async () => { await cloudSync("auto"); return appData.weightLog.length; });
    check("primeiro celular recebe a pesagem do segundo", a2 === 1);

    const puts = srv.puts;
    await A.evaluate(() => cloudSync("auto"));
    check("sem alteração, não regrava a planilha", srv.puts === puts, `${puts} → ${srv.puts}`);

    // Exclusão no A não ressuscita no B
    await A.evaluate(async () => { appData.measurements = []; markDeleted("m:m_s1"); cloudQuiet = true; saveData(); cloudQuiet = false; await cloudSync("auto"); });
    const bm = await B.evaluate(async () => { await cloudSync("auto"); return appData.measurements.length; });
    check("exclusão chega ao outro celular e não volta", bm === 0 && srv.data.measurements.length === 0, String(bm));

    // Conflito: o outro celular grava entre a leitura e a gravação → lê de novo e tenta outra vez
    srv.forceConflict = 1;
    const conf = await B.evaluate(async () => { appData.weightLog.push({ id: "wl_s2", date: "2026-11-23", weight: 99.2, source: "manual", updatedAt: Date.now() }); cloudQuiet = true; saveData(); cloudQuiet = false; return cloudSync("auto"); });
    check("conflito de gravação: tenta de novo e completa", conf && srv.data.weightLog.length === 2, JSON.stringify({ conf, n: srv.data.weightLog.length }));

    // Alteração agenda envio automático
    const sched = await A.evaluate(() => { appData.goals.water = 4; markModified("goals"); saveData(); const s = !!cloudTimer; clearTimeout(cloudTimer); cloudTimer = null; return s; });
    check("salvar uma alteração agenda a sincronização", sched);

    // Senha errada: avisa e não altera os dados
    const bad = await A.evaluate(async () => {
      const c = cloudConfig(); localStorage.setItem("musgo_fit_cloud_sync", JSON.stringify({ ...c, token: "outra-senha-qualquer" }));
      const before = JSON.stringify(appData); const ok = await cloudSync("manual");
      const r = { ok, same: JSON.stringify(appData) === before, err: cloudConfig().lastError, panel: document.getElementById("cloud-panel").textContent.includes("senha não confere") };
      localStorage.setItem("musgo_fit_cloud_sync", JSON.stringify(c)); renderCloudPanel();
      return r;
    });
    check("senha errada: avisa no card e não mexe nos dados", !bad.ok && bad.same && bad.err === "token" && bad.panel, JSON.stringify(bad));

    // Com treino aberto não sincroniza
    const sess = await A.evaluate(async () => { activeSession = { exercises: [] }; const r = await cloudSync("auto"); activeSession = null; return r; });
    check("com treino aberto não sincroniza", sess === false);

    // Carregar exemplo é bloqueado com a planilha conectada
    const demo = await A.evaluate(() => { confirmRestoreDemo(); return document.getElementById("sheet-confirm").classList.contains("hidden") && appData.workoutHistory.length === 1; });
    check("carregar exemplo bloqueado com a planilha conectada", demo);

    // Formulário: endereço inválido não salva; desconectar limpa
    const form = await A.evaluate(() => {
      localStorage.removeItem("musgo_fit_cloud_sync"); renderCloudPanel();
      document.getElementById("cloud-url").value = "https://exemplo.com/x"; document.getElementById("cloud-token").value = "senha-de-teste-123";
      cloudConnect();
      return !cloudConfig() && !!document.getElementById("cloud-url");
    });
    check("endereço que não é do Apps Script é recusado", form);
    const conn = await A.evaluate(async (u) => {
      document.getElementById("cloud-url").value = u; document.getElementById("cloud-token").value = "senha-de-teste-123";
      await cloudConnect();
      return { on: !!cloudConfig(), open: !!document.querySelector("#cloud-panel a[href^='https://docs.google.com/']") };
    }, URL_S);
    check("conectar pelo formulário sincroniza e mostra 'Abrir planilha'", conn.on && conn.open, JSON.stringify(conn));
    await A.evaluate(() => switchTab("analises"));
    await A.close(); await B.close();
  }

  console.log("Script da planilha (Codigo.gs)");
  {
    // Roda o Apps Script no Node com uma planilha falsa
    const vm = require("vm");
    const sheets = {}, props = {};
    const mkSheet = name => {
      const sh = { name, cells: [], hidden: false };
      const rng = (r, c, nr, nc) => ({
        setNumberFormat() { return this; }, setFontWeight() { return this; },
        setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { (sh.cells[r - 1 + i] ||= [])[c - 1 + j] = x; })); return this; },
        getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => (sh.cells[r - 1 + i] || [])[c - 1 + j] ?? "")); }
      });
      Object.assign(sh, {
        getRange: (a, b, c, d) => typeof a === "string" ? rng(1, 1, 0, 1) : rng(a, b, c, d),
        getLastRow: () => sh.cells.length, clearContents() { sh.cells = []; }, hideSheet() { sh.hidden = true; }, setFrozenRows() {}
      });
      return sh;
    };
    const ctx = {
      SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mkSheet(n)), getUrl: () => "https://docs.google.com/spreadsheets/d/x/edit" }) },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      ContentService: { MimeType: { JSON: "json" }, createTextOutput: s => ({ s, setMimeType() { return this; } }) }
    };
    vm.createContext(ctx);
    const code = fs.readFileSync(path.join(__dirname, "..", "planilha", "Codigo.gs"), "utf8");
    vm.runInContext(code.replace('const TOKEN = "TROQUE-ESTA-SENHA";', 'const TOKEN = "senha-de-teste-123";'), ctx);
    const call = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).s);
    const T = "senha-de-teste-123";
    // Dados grandes (mais de um pedaço de 40 mil caracteres), com textos que pareceriam fórmula ou número
    const big = { workoutHistory: [], weightLog: [], habitsByDate: { "2026-11-20": { water: 3, protein: 150, calories: 2200, sleep: 7 } }, measurements: [{ id: "m1", date: "2026-11-20", weight: 100, waist: 90 }], cardio: [] };
    for (let i = 0; i < 400; i++) big.workoutHistory.push({ id: "h" + i, date: "2026-10-" + String(1 + i % 28).padStart(2, "0"), workoutName: i % 2 ? "=SOMA(1)" : "Treino A", exercises: [{ name: "+Supino", muscle: "Peito", sets: [{ type: "N", weight: 80, reps: 8, rir: 2 }, { type: "N", weight: 80, reps: 7, rir: 1 }] }] });
    big.weightLog.push({ id: "w1", date: "2026-11-20", weight: 99.5, source: "manual" });
    const g0 = call({ token: T, action: "get" });
    const p1 = call({ token: T, action: "put", baseRev: 0, data: big });
    const g1 = call({ token: T, action: "get" });
    const p2 = call({ token: T, action: "put", baseRev: 0, data: big });
    const wrong = call({ token: "errada", action: "get" });
    check("script: planilha vazia devolve sem dados", g0.ok && g0.rev === 0 && g0.data === null, JSON.stringify(g0));
    check("script: grava e lê de volta igual (em vários pedaços)", p1.ok && p1.rev === 1 && JSON.stringify(g1.data) === JSON.stringify(big) && sheets._dados.cells.length > 1 && sheets._dados.hidden, JSON.stringify({ p1, rows: sheets._dados.cells.length }));
    check("script: recusa gravação sobre versão antiga e senha errada", !p2.ok && p2.error === "conflito" && !wrong.ok && wrong.error === "token");
    check("script: abas de consulta preenchidas", p1.mirror === "ok" && sheets["Treinos"].cells.length === 401 && sheets["Séries"].cells.length === 801 && sheets["Pesagens"].cells[1][1] === 99.5 && sheets["Hábitos"].cells[1][2] === 150 && sheets["Avaliações"].cells[1][4] === 90, p1.mirror);
    check("script: texto que parece fórmula fica como texto", sheets["Séries"].cells.slice(1).every(r => r[2] === "'+Supino") && sheets["Treinos"].cells.some(r => r[1] === "'=SOMA(1)"));
    const ctx2 = { ...ctx }; vm.createContext(ctx2); vm.runInContext(code, ctx2);
    const padrao = JSON.parse(ctx2.doPost({ postData: { contents: JSON.stringify({ token: "TROQUE-ESTA-SENHA", action: "get" }) } }).s);
    check("script: com a senha padrão não funciona", !padrao.ok && padrao.error === "senha-padrao");
  }

  console.log("Lançar treino passado e cardio manual");
  {
    const q = await newPage();
    await q.evaluate(() => { appData = normalizeData(getDemoData()); saveData(); switchTab("analises"); });
    const w0 = await q.evaluate(() => appData.workouts[0]);
    const n0 = await q.evaluate(() => appData.workoutHistory.length);
    await q.evaluate(() => openPastWorkout());
    check("folha de lançar treino abre com as séries preenchidas", await q.evaluate(() => !document.getElementById("sheet-past").classList.contains("hidden") && pastDraft.exercises.length > 0 && pastDraft.exercises.every(e => e.sets.length > 0)));
    const date = await q.evaluate(() => daysAgoISO(3));
    await q.evaluate(([id, d]) => {
      document.getElementById("pw-workout").value = id; pwPickWorkout(id);
      document.getElementById("pw-date").value = d;
      document.getElementById("pw-dur").value = "55";
      pwToggleSkip(1);                       // não fez o 2º exercício
      pwSet(0, 0, "weight", "62,5"); pwSet(0, 0, "reps", "8");
      pwSet(0, 1, "reps", "");               // série vazia não conta
    }, [w0.id, date]);
    // Pela interface: o botão Salvar treino
    await q.click("#sheet-past .sheet-footer .btn-primary");
    await q.waitForTimeout(100);
    const r = await q.evaluate(([n0]) => {
      const h = appData.workoutHistory[appData.workoutHistory.length - 1];
      return { n: appData.workoutHistory.length - n0, h, closed: document.getElementById("sheet-past").classList.contains("hidden"), vol: sessionVolume(h) };
    }, [n0]);
    const ex0 = r.h.exercises[0];
    check("treino passado entra no histórico com a data escolhida", r.n === 1 && r.closed && r.h.date === date && r.h.durationMin === 55 && r.h.manual === true && r.h.workoutId === w0.id && r.h.updatedAt > 0, JSON.stringify({ n: r.n, date: r.h.date }));
    check("treino passado: exercício pulado e série vazia não contam", r.h.exercises.length === w0.exercises.length - 1 && !r.h.exercises.some(e => e.name === w0.exercises[1].name) && ex0.sets[0].weight === 62.5 && ex0.sets[0].reps === 8 && ex0.sets.every(s => s.reps > 0) && r.h.totalVolume === r.vol, JSON.stringify(ex0));
    // Futuro é recusado; mesmo treino no mesmo dia pede confirmação
    const fut = await q.evaluate(() => { const n = appData.workoutHistory.length; openPastWorkout(); document.getElementById("pw-date").value = addDaysISO(todayISO(), 1); document.getElementById("pw-dur").value = "40"; savePastWorkout(); return appData.workoutHistory.length - n; });
    const dup = await q.evaluate(([id, d]) => { const n = appData.workoutHistory.length; openPastWorkout(); document.getElementById("pw-workout").value = id; pwPickWorkout(id); document.getElementById("pw-date").value = d; document.getElementById("pw-dur").value = "40"; savePastWorkout(); const asked = !document.getElementById("sheet-confirm").classList.contains("hidden"); closeSheet("sheet-confirm"); closeSheet("sheet-past"); return { added: appData.workoutHistory.length - n, asked }; }, [w0.id, date]);
    check("treino passado: data futura recusada e repetido pede confirmação", fut === 0 && dup.added === 0 && dup.asked, JSON.stringify({ fut, dup }));
    // Editar a sessão: muda data e carga, mantém o id e atualiza updatedAt
    const ed = await q.evaluate(([id]) => {
      const before = appData.workoutHistory.find(h => h.id === id).updatedAt;
      openPastWorkout(id);
      const d = daysAgoISO(5);
      document.getElementById("pw-date").value = d;
      pwSet(0, 0, "weight", "65");
      savePastWorkout();
      const h = appData.workoutHistory.find(x => x.id === id);
      return { ok: h.date === d && h.exercises[0].sets[0].weight === 65 && h.updatedAt >= before, count: appData.workoutHistory.filter(x => x.id === id).length, editBtn: document.getElementById("history-accordion").innerHTML.includes(`openPastWorkout('${id}')`) };
    }, [r.h.id]);
    check("editar sessão do histórico atualiza sem duplicar", ed.ok && ed.count === 1 && ed.editBtn, JSON.stringify(ed));
    // A edição vence na mesclagem com o aparelho que tem a versão antiga
    const mg = await q.evaluate(([id]) => {
      const local = JSON.parse(JSON.stringify(appData));
      const old = JSON.parse(JSON.stringify(appData)); const h = old.workoutHistory.find(x => x.id === id); h.date = "2000-01-01"; h.updatedAt = 1;
      const m = mergeAppData(old, local).data.workoutHistory.filter(x => x.id === id);
      return m.length === 1 && m[0].date !== "2000-01-01";
    }, [r.h.id]);
    check("sessão editada vence na mesclagem", mg);

    // Cardio manual
    const c0 = await q.evaluate(() => (appData.cardio || []).length);
    await q.evaluate(() => {
      openCardioSheet();
      document.getElementById("cf-type").value = "corrida";
      document.getElementById("cf-date").value = daysAgoISO(2);
      document.getElementById("cf-dur").value = "32";
      document.getElementById("cf-dist").value = "5,4";
      document.getElementById("cf-hr").value = "150";
    });
    await q.click("#sheet-cardio .sheet-footer .btn-primary");
    await q.waitForTimeout(100);
    const c = await q.evaluate(() => { const x = appData.cardio[appData.cardio.length - 1]; return { x, html: document.getElementById("cardio-panel").innerHTML, closed: document.getElementById("sheet-cardio").classList.contains("hidden") }; });
    const cAdded = await q.evaluate(() => appData.cardio.length);
    check("cardio manual é salvo e aparece na lista", cAdded === c0 + 1 && c.closed && c.x.type === "corrida" && c.x.durationMin === 32 && c.x.distanceKm === 5.4 && c.x.avgHr === 150 && c.x.source === "manual" && c.x.updatedAt > 0 && c.html.includes("5,40 km"), JSON.stringify(c.x));
    const cBad = await q.evaluate(() => { const n = appData.cardio.length; openCardioSheet(); saveManualCardio(); closeSheet("sheet-cardio"); return appData.cardio.length - n; });
    check("cardio manual sem duração é recusado", cBad === 0);
    await q.context().close();
  }

  check("sem erros de JavaScript", errors.length === 0, errors.join(" | "));

  await browser.close();
  console.log(`\n${passed} ok, ${failed} falha(s)`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
