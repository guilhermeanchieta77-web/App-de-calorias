---
name: publicar
description: Publica uma nova versão do Xietaz Fit no GitHub Pages - sobe a versão (sw.js, rótulo no app e README), roda os testes, faz o commit, envia para a main e confere a Action "Testes". Use quando o usuário digitar /publicar.
disable-model-invocation: true
---

# Publicar uma versão do Xietaz Fit

Digitar `/publicar` é a autorização do dono para enviar à `main`. Siga os passos na ordem e pare no primeiro problema, explicando o que aconteceu. Repositório: `guilhermeanchieta77-web/App-de-calorias`.

## 1. Conferir o que vai sair

- `git status` e `git diff --stat`.
- Se não houver nenhuma alteração no app (`index.html`, `sw.js`, `manifest.webmanifest`, `icons/`), avise que não há o que publicar e pare.
- Se houver arquivos estranhos ao app (backups `.json`, CSVs pessoais do Samsung Health, `node_modules`, arquivos com dados do usuário), NÃO inclua: avise e pergunte.
- `git pull --ff-only origin main`. Se houver conflito, pare e avise.

## 2. Subir a versão

```
node .claude/skills/publicar/bump-version.js
```

O script sobe o número nos três lugares e mostra `Versão N -> N+1`. Não edite esses números à mão.

## 3. Rodar os testes

```
npm test
```

Se o Playwright não estiver instalado: `npm install --no-audit --no-fund` e, se faltar o navegador, `npx playwright install chromium` (no ambiente de nuvem do Claude Code o Chromium já existe; não reinstale).

Todos os testes precisam passar. Se algum falhar: desfaça a troca de versão (`git checkout -- sw.js index.html README.md` só se essas foram as únicas mudanças nesses arquivos; senão reverta apenas os números), mostre a saída do teste e pare.

## 4. Commit e envio

- Mensagem de commit em português: primeira linha curta dizendo o que mudou para o usuário (não "versão N"), depois uma lista com os pontos principais e a linha "Versão do app: N+1".
- `git push origin main`. Em erro de rede, tente de novo até 4 vezes com espera crescente. Se a `main` remota tiver commits novos, faça `git pull --no-edit origin main`, rode os testes de novo e envie. Nunca use force push.

## 5. Conferir a Action "Testes"

```
gh api repos/guilhermeanchieta77-web/App-de-calorias/commits/$(git rev-parse HEAD)/check-runs --jq '.check_runs[] | "\(.name): \(.status) \(.conclusion // "")"'
```

Se ainda estiver em andamento, informe o link `https://github.com/guilhermeanchieta77-web/App-de-calorias/actions` em vez de ficar esperando. Se falhar, mostre o motivo.

## 6. Avisar o dono

Responda curto, em português:

- O que foi publicado e o número da versão.
- Resultado dos testes (local e Action).
- No celular: abrir o app com internet, fechar completamente e abrir de novo; conferir "Versão do app: N" em Análises > Backup & Dados.
- Se mudou algo que precisa ser feito nos dois celulares (ex.: dados novos), lembrar de Compartilhar e Mesclar JSON.
