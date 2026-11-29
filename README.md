# Musgo Fit Pro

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

## Onde ficam os dados

Os dados NÃO vão para o GitHub. Ficam apenas no navegador do aparelho (localStorage e IndexedDB). Cada aparelho tem os próprios dados. Para levar de um para outro, use Análises > Backup & Dados > Exportar JSON / Importar JSON.

Faça backups periódicos. O app avisa quando o último backup tem mais de 14 dias.

## Atualizar o app

Depois de alterar o `index.html`, aumente o número da versão em `sw.js` (`const CACHE = "musgo-fit-v4"`) e envie para o GitHub. O app baixa a nova versão quando abre com internet. Feche e reabra para usá-la.
