# Xietaz Fit

App pessoal de treino, composição corporal e hábitos. PWA em JavaScript puro, sem framework e sem bibliotecas externas, que funciona offline. Publicado no GitHub Pages a partir da branch `main`: https://guilhermeanchieta77-web.github.io/App-de-calorias/

O dono usa o app em dois celulares (um iPhone e um Android Samsung), instalado na tela inicial.

## Arquivos

- `index.html`: o app inteiro (HTML, CSS e JS em um `<script>` só, ~7 mil linhas).
- `sw.js`: service worker; guarda o app para uso offline.
- `manifest.webmanifest`, `icons/`: instalação na tela inicial.
- `tests/run.js`: testes com Playwright (Chromium). `tests/fixtures/`: CSVs no formato do Samsung Health.
- `.github/workflows/testes.yml`: roda os testes a cada envio.
- `.claude/hooks/check-syntax.js`: hook que confere a sintaxe do JS após cada edição.
- `.claude/hooks/protect-storage-keys.js`: hook que bloqueia edições que renomeiem as chaves de armazenamento.
- `.claude/skills/publicar`: skill `/publicar` (sobe versão, testa, envia e confere a Action).
- `.claude/skills/novo-dado`: checklist para dados novos funcionarem na mesclagem.
- `.claude/agents/revisor-mobile.md`: subagente que revisa o visual em 390px, claro e escuro.
- `tests/prints.js`: tira prints de todas as abas (claro e escuro) e aponta rolagem horizontal.
- `planilha/Codigo.gs` + `planilha/LEIA-ME.md`: Apps Script da sincronização com Google Planilhas e o passo a passo para o dono publicar.

## APK Android (pasta `android/`)

APK autossuficiente: o `index.html` e os ícones vão dentro do APK (assets/www) e rodam num WebView, sem abrir o site e sem internet.

- `android/app/build.gradle` copia o app web da raiz e injeta `android-bridge.js` logo após o `<meta charset>`. O versionCode do APK vem do número em `sw.js` (`musgo-fit-vN`).
- `android/app/src/main/bridge/android-bridge.js`: faz `navigator.share`, downloads `<a download>`, `window.print`, copiar texto, cor das barras e o botão voltar funcionarem no Android, e avisa o Android que o app abriu (`bootOk`).
- `MainActivity.java` serve os arquivos em `https://appassets.androidplatform.net/www/index.html`. NUNCA mudar esse endereço, o `applicationId` (`com.xietazfit.app`) nem a chave de assinatura: os dados do APK ficam presos a eles.
- Os dados do APK são separados dos do Chrome/site. Para passar de um para o outro: Compartilhar backup → Restaurar JSON (ou Mesclar JSON).
- Chave: `android/xietazfit.keystore` + `android/keystore.properties` (fora do Git; o dono guarda uma cópia). Sem ela não dá para atualizar o APK instalado.
- Gerar: `cd android && ./gradlew assembleRelease` (precisa do SDK do Android em `local.properties`; o SDK vem de dl.google.com). Saída: `android/app/build/outputs/apk/release/app-release.apk`.

### Atualização sozinha (`WebUpdater.java`)

- Com internet (a cada 30 min, ao abrir o app), compara o `sw.js` do GitHub Pages com a versão em uso. Se houver versão nova, baixa o `index.html` para `files/web/current/` e passa a servi-lo no MESMO endereço interno (os dados não mudam).
- Só aceita o arquivo se: tiver mais de 100 KB, terminar em `</html>`, contiver `musgo_fit_pro_v3` e o rótulo "Versão do app: <strong>N</strong>" bater com o N do `sw.js`. Por isso o rótulo e o `sw.js` precisam andar juntos.
- A versão baixada entra ao voltar ao app fora de um treino (ou na próxima abertura). Se ela não chamar `bootOk` em 15 s, é marcada como ruim e o app volta para a versão do APK.
- `android-bridge.js` vem sempre do APK. Mudanças na parte Android (Java, ponte, permissões) ainda exigem APK novo; mudanças só no `index.html` chegam sozinhas depois de publicadas na `main`.
- O `WebUpdater` é Java puro: dá para testar no computador com `javac` e um servidor local.

### Tela acesa no treino

- Com um treino aberto, `syncWakeLock` (chamada em `persistActiveSession`) mantém a tela ligada: no APK via `XietazAndroid.keepScreenOn(bool)` (o WebView não tem a Wake Lock API); no navegador/iPhone via `navigator.wakeLock`, pedida de novo ao voltar ao app.
- O APK antigo não tem `keepScreenOn`: nele o app tenta a Wake Lock API, que o WebView não oferece. Funciona só depois de instalar o APK novo.

### Tela do treino (`renderActiveWorkout`)

- Com treino aberto na aba Treinos, `#active-workout-view` cobre a tela inteira (cabeçalho, abas e `.app-main` somem via `body.in-session`). Mostra um exercício por vez; a base (`#set-panel`, `renderSetPanel`) tem a faixa do descanso, o próximo exercício, "Lista" e o botão "Concluir série".
- Concluir uma série inicia o descanso, mas o timer grande (`#fx-rest`, `renderRestLayer`) só abre quando o dono toca na faixa. Ao acabar ou pular o descanso, ele fecha sozinho. "Corrigir" abre a última série feita para editar (`correctSet`); "Ir para a próxima" volta (`resumeOpenSet`).
- `#fx-rest` e `#fx-list` (lista do treino, finalizar, cancelar, lombar travada) usam a classe `sheet-backdrop`, para o botão voltar do Android fechá-las como as outras folhas (a ponte do APK só conhece `.sheet-backdrop`).
- Fora da tela do treino, a faixa flutuante `#rest-float` continua; tocar no tempo volta ao descanso (`openRestFromAnywhere`).

### Backup automático

- APK: `runAutoBackup` chama `XietazAndroid.autoBackup(nome, json)`, que grava em Downloads/Xietaz Fit (`xietaz-fit-auto-AAAA-MM-DD.json`, sem fotos), regrava o arquivo do dia e mantém os 7 mais recentes. Roda ao finalizar cada treino e ao abrir o app se o último tiver 3+ dias. Android 9 ou anterior não suporta.
- A data do último backup automático fica na chave `musgo_fit_auto_backup` (só deste aparelho, fora do `appData`); também atualiza `appData.lastBackupAt`.
- Fora do APK (iPhone, navegador) não dá para gravar sem toque: a tela de treino concluído mostra "Fazer backup" se o último backup tiver 7+ dias (`backupNudgeHTML`).

### Alarme do descanso (`RestAlarm.java`, `RestReceiver.java`)

- O app chama `XietazAndroid.scheduleRest(fimMs, texto, som)` / `cancelRest()` (em `syncNativeRest`) e lê `restState()` a cada tique (`pullNativeRest`).
- O Android agenda um despertador (`setAlarmClock`). Com o app fora da tela: notificação com contagem e botões +30s / Pular; no fim, toca `res/raw/descanso.wav` no volume de ALARME, vibra e avisa. Com o app aberto, quem toca é o JS (não toca duas vezes).
- Permissões: notificações, alarme exato (`USE_EXACT_ALARM`) e bateria sem restrição. O app pede na primeira vez; depois, em Análises > Backup & Dados > "Configurar permissões".

## Regras que não podem ser quebradas

- NUNCA renomear as chaves de armazenamento: `musgo_fit_pro_v3` (STORAGE_KEY), `musgo_fit_active_session` (ACTIVE_KEY), `musgo_fit_theme` e o banco de fotos `MusgoFitDB` (PHOTO_DB_NAME). Elas têm o nome antigo do app de propósito; trocar faz os celulares "perderem" todos os dados.
- No iPhone, remover o ícone da tela inicial APAGA os dados do app. Nunca sugerir isso sem antes compartilhar o backup (Análises > Backup & Dados > Compartilhar) e depois Restaurar JSON.
- Não usar bibliotecas externas nem CDN: o app precisa abrir sem internet.

## Dados e sincronização entre celulares

Os dados ficam em `appData` (localStorage) e as fotos no IndexedDB. Não há servidor: os celulares se sincronizam por arquivo (Compartilhar → Mesclar JSON), via `mergeAppData`.

Ao criar um campo novo em `appData`:

1. Dar um valor padrão em `getEmptyData` e/ou `normalizeData`.
2. Incluir em `mergeAppData`: listas com `id` usam `mergeList(campo, "prefixo:")`; objetos por data comparam `updatedAt`.
3. Todo registro criado ou alterado recebe `updatedAt: Date.now()`.
4. Toda exclusão chama `markDeleted("prefixo:" + id)`, para não ressuscitar ao mesclar.
5. Alteração de metas ou plano chama `markModified("goals")` / `markModified("plan")`.
6. Acrescentar um teste de mesclagem em `tests/run.js`.

Prefixos em uso: `w:` fichas, `h:` treinos, `m:` avaliações, `ph:` fotos, `jj:` jiu-jitsu, `plh:` histórico de planos, `wl:` pesagens, `c:` cardio.

### Sincronização com Google Planilhas (`cloudSync`)

- Opcional. O dono publica `planilha/Codigo.gs` como App da Web numa planilha sua e cola o endereço (`.../exec`) e a senha (`TOKEN`) em Análises > Backup & Dados.
- Fluxo: `get` → `mergeAppData(appData, remoto)` → `put` com `baseRev`. Se outro celular gravou no meio, o script responde `conflito` e o app repete (até 3 vezes). Sem diferença, não grava.
- Dispara ao abrir, ao voltar ao app (2 min desde a última), 15 s depois de cada `saveData` (`scheduleCloudSync`), ao sair do app com envio pendente e no evento `online`. Nunca com treino aberto.
- Endereço, senha e status ficam na chave `musgo_fit_cloud_sync` (só deste aparelho, fora do `appData`). `lastBackupAt`/`lastMergeAt` não vão para a planilha (`cloudPayload`).
- A planilha guarda o JSON em pedaços na aba oculta `_dados`; as outras abas são espelho só para leitura, reescrito a cada envio. Campo novo em `appData` que deva aparecer na planilha: acrescentar em `mirror_` no `Codigo.gs`.
- Fotos não vão. Mudanças no `Codigo.gs` exigem o dono publicar nova versão da implantação (mesmo endereço).
- Requisições usam `Content-Type: text/plain` para evitar a consulta prévia de CORS, que o Apps Script não responde.

## Publicar uma versão

1. Subir o número em `sw.js` (`const CACHE = "musgo-fit-vN"`) e no rótulo "Versão do app" em `index.html` (card Backup & Dados). Os dois andam juntos.
2. Rodar `npm test` (todos precisam passar).
3. Commit com mensagem em português e enviar para `main`, só com autorização do dono.
4. Conferir a Action "Testes" no GitHub.
5. No celular: abrir com internet, fechar completamente e abrir de novo; conferir o número da versão.

## Particularidades do iPhone (app instalado)

- `window.print()` não funciona. O PDF é gerado pelo próprio app (`reportPDF`) e entregue por `navigator.share`; fora do iPhone, baixa o arquivo.
- A barra de status deve ficar em `apple-mobile-web-app-status-bar-style` = `default`. Com `black-translucent`, o iOS desfoca o cabeçalho.
- O cabeçalho tem fundo sólido (sem `backdrop-filter`).
- O PDF usa só Helvetica/WinAnsi: caracteres fora do Latin-1 são trocados em `pdfEnc` (→ vira », − vira -).

## Testes

```
npm install
npx playwright install chromium
npm test
```

Para conferir visual: `node tests/prints.js /tmp/prints` (390×844, claro e escuro) ou o subagente `revisor-mobile`.

## Estilo

- Todo texto do app em português do Brasil.
- Cálculos que são estimativas (1RM, % de gordura, recuperação, MEV/MAV/MRV) devem dizer que são estimativas.
- O dono prefere documentos em texto puro (Markdown ou TXT).
