# Xietaz Fit

App pessoal de treinos, composição corporal e hábitos. É um único arquivo HTML, sem servidor e sem bibliotecas externas, e funciona offline.

## Arquivos

- `index.html`: o app inteiro.
- `manifest.webmanifest`: permite instalar o app na tela inicial.
- `sw.js`: service worker, guarda o app no aparelho para abrir sem internet.
- `icons/`: ícones do app.

## Publicar no GitHub Pages

1. No GitHub, abra o repositório > Settings > Pages.
2. Em "Build and deployment", escolha "Deploy from a branch".
3. Selecione a branch e a pasta `/ (root)` e salve.
4. Em 1 a 2 minutos o app fica disponível em https://guilhermeanchieta77-web.github.io/App-de-calorias/.

## Instalar no celular

- Android (Chrome): abra o endereço > menu ⋮ > "Instalar app".
- iPhone (Safari): abra o endereço > Compartilhar > "Adicionar à Tela de Início".

## Análise de treino

- Progressão: sugere +1 rep até o topo da faixa e então sobe a carga; reduz ~7% se o exercício estiver em queda.
- Esforço: cada série registra RIR, ou RPE (10 − RIR) se escolhido em Análises > Volume por grupo > Ajustar.
- Volume por grupo: séries dos últimos 7 dias frente a MEV, MAV e MRV ajustáveis. Compostos somam meia série no músculo auxiliar.
- Recuperação por grupo: estimada por séries, RIR e horas desde cada estímulo (inclui jiu-jitsu). Mostra as fichas mais aptas.
- Tendências: classifica cada exercício como evoluindo, oscilação normal, estagnado ou em queda, com orientação.
- Autorregulação: dicas na sessão (grupo fatigado, acima do MRV, abaixo do MEV, platô).
- Mesociclos: Treinos > Modelos prontos > Criar mesociclo. RIR alvo e séries extras por etapa, deload, resultados por etapa e histórico de planos.
- Relatório: inclui força por exercício com tendência, zona de volume por grupo, cardio e resultados das etapas do plano.
- Trocas de exercício: em Tendências, exercícios estagnados ou em queda têm o botão "Ver trocas" com substitutos do mesmo grupo.
- Dor muscular: check-in na aba Hoje; limita a recuperação estimada do grupo.

## Peso diário e calorias

Corpo > Peso diário: registre o peso (de manhã, em jejum). O app mostra a média de 7 dias e o ritmo semanal. Com peso alvo definido e 2 semanas fora da faixa (perder 0,5–1,0% do peso por semana), sugere ajustar a meta de calorias em 150–200 kcal.

## Importar do Samsung Health

1. No Android: Samsung Health > Configurações > Baixar dados pessoais.
2. No app: Análises > Backup & Dados > Importar do Samsung Health > selecione os arquivos `com.samsung.shealth.exercise…csv` (corrida, caminhada, bike) e `com.samsung.health.weight…csv` (peso e bioimpedância) da pasta Download/Samsung Health.
3. Importar de novo não duplica. Para levar ao iPhone, use Compartilhar e Mesclar JSON.

## Testes

Os testes abrem o app no Chromium e conferem mesclagem, relatórios, tendências, volume, recuperação, peso e importação do Samsung Health (arquivos de exemplo em `tests/fixtures`). Rodam no GitHub a cada envio (aba Actions). Para rodar no computador:

```
npm install
npx playwright install chromium
npm test
```

Prints de todas as abas no tamanho de celular, temas claro e escuro: `node tests/prints.js prints`.

## Onde ficam os dados

Os dados NÃO vão para o GitHub. Ficam apenas no navegador do aparelho (localStorage e IndexedDB). Cada aparelho tem os próprios dados.

## Usar em dois celulares

Em Análises > Backup & Dados:

1. No celular 1: Exportar JSON (marque "Incluir fotos" se quiser levar as fotos).
2. Envie o arquivo para o celular 2 (WhatsApp, e-mail, Drive, AirDrop).
3. No celular 2: Mesclar JSON. Ele junta os dados dos dois sem apagar nada.
4. Para os dois ficarem iguais, faça o caminho inverso: exporte no 2 e mescle no 1.

Como a mesclagem decide:

- Treinos, avaliações, fichas, fotos e dias de jiu-jitsu dos dois aparelhos são somados.
- O que foi apagado em um aparelho também é apagado no outro (não volta).
- Se o mesmo item foi alterado nos dois, vale a alteração mais recente. Hábitos do mesmo dia seguem a mesma regra.
- Uma avaliação por dia: se os dois têm avaliação na mesma data, fica a mais recente.
- Metas e plano: vale o aparelho que alterou por último.
- Mesclar o mesmo arquivo duas vezes não duplica nada.

"Restaurar JSON" é diferente: substitui todos os dados do aparelho pelo arquivo. Use só para recuperar um backup.

Faça backups periódicos. O app avisa quando o último backup tem mais de 14 dias.

## Atualizar o app

Depois de alterar o `index.html`, aumente o número da versão em `sw.js` (`const CACHE = "musgo-fit-v17"`) e envie para o GitHub. O app baixa a nova versão quando abre com internet. Feche e reabra para usá-la.
