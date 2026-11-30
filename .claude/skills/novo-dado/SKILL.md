---
name: novo-dado
description: Checklist obrigatório ao criar ou mudar um campo de dados no Xietaz Fit (appData) - nova lista de registros, novo objeto por data, nova meta ou configuração - para que funcione na mesclagem entre os dois celulares, no backup e nos testes. Use sempre que for acrescentar algo que é salvo em appData.
---

# Novo dado no Xietaz Fit

O app não tem servidor. Os dois celulares se sincronizam por arquivo: Compartilhar → Mesclar JSON (`mergeAppData` em `index.html`). Um dado que não segue as regras abaixo some, duplica ou "ressuscita" depois de apagado quando o usuário mescla.

Antes de começar, localize no `index.html`: `getEmptyData`, `normalizeData`, `mergeAppData`, `markDeleted`, `markModified`, `mergeBackupJSON`.

## 1. Escolha o formato

| Tipo de dado | Formato | Exemplo existente |
|---|---|---|
| Registros com várias entradas | lista de objetos com `id` único | `weightLog`, `cardio`, `workoutHistory` |
| Um valor por dia | objeto `{ "AAAA-MM-DD": {..., updatedAt} }` | `habitsByDate`, `sorenessByDate` |
| Configuração / meta | campo dentro de `appData.goals` | `goals.landmarks`, `goals.effortScale` |

IDs: `prefixo_` + `Date.now()` para registros criados no app. Para dados importados, use um id determinístico a partir da origem (ex.: `sh_c_<horário>_<tipo>`), assim importar nos dois celulares não duplica.

## 2. Estrutura e valor padrão

- Listas e objetos novos: garanta o padrão em `normalizeData` (ex.: `["...", "novoCampo"].forEach(k => { if (!Array.isArray(d[k])) d[k] = []; })`). `normalizeData` roda em dados antigos, importados e restaurados.
- Nunca renomeie as chaves de armazenamento (o hook `protect-storage-keys` bloqueia).

## 3. Gravação

- Todo registro criado ou alterado recebe `updatedAt: Date.now()`.
- Toda exclusão chama `markDeleted("prefixo:" + id)` além de remover da lista.
- Mudança em metas ou plano chama `markModified("goals")` ou `markModified("plan")`.
- Depois, `saveData()` e re-renderizar a tela.

Prefixos em uso (não repita): `w:` fichas, `h:` treinos, `m:` avaliações, `ph:` fotos, `jj:` jiu-jitsu, `plh:` histórico de planos, `wl:` pesagens, `c:` cardio. Escolha um novo e acrescente-o à lista no `CLAUDE.md`.

## 4. Mesclagem (`mergeAppData`)

- Lista com `id`: `mergeList("novoCampo", "prefixo:");` junto dos outros `mergeList`.
- Objeto por data: para cada data do arquivo remoto, fica o que tiver `updatedAt` maior (veja o bloco de `sorenessByDate`).
- Campo em `goals`: já é coberto por `markModified("goals")`.
- Se for algo que o usuário quer ver no aviso "Mesclado! Novos: ...", conte com `newIds("novoCampo")` e acrescente em `mergeBackupJSON`.
- Dado que só faz sentido no próprio aparelho (como `lastMergeAt`): mantenha o valor local no fim de `mergeAppData`.

## 5. Relatório e exportação

- Se for informação de progresso, considere incluir em `buildReport`, `reportHTML`, `reportText` e `reportPDF` (os quatro andam juntos).
- O backup JSON já leva todo o `appData`; não é preciso fazer nada para o backup em si.

## 6. Testes (`tests/run.js`)

Acrescente na seção "Mesclagem entre aparelhos":

1. Aparelho A cria um registro, B cria outro: após mesclar, os dois aparecem.
2. A apaga um registro (`deleted["prefixo:" + id]`) e mescla com B que ainda o tem: não volta.
3. Mesclar de novo não duplica.

Rode `npm test`. Todos precisam passar.

## 7. Conferência final

- [ ] Padrão em `normalizeData`
- [ ] `updatedAt` em criação/edição
- [ ] `markDeleted` em exclusão, com prefixo novo registrado no `CLAUDE.md`
- [ ] Entrada em `mergeAppData`
- [ ] Teste de mesclagem passando
- [ ] Relatório atualizado, se fizer sentido
