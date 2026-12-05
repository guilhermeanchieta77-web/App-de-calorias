# Sincronizar o Xietaz Fit com uma planilha do Google

Com isso os dois celulares ficam iguais sozinhos, sem passar arquivo. Os dados aparecem numa planilha sua no Google Drive.

## Como funciona

- O celular continua sendo a fonte principal. Sem internet, o app funciona igual e sincroniza quando a conexão voltar.
- O app sincroniza ao abrir, ao voltar para ele, 15 segundos depois de cada alteração e ao finalizar um treino. Durante um treino ele não sincroniza.
- A planilha guarda uma cópia completa dos dados na aba oculta `_dados`. Não mexa nela.
- As abas **Pesagens, Treinos, Séries, Cardio, Avaliações e Hábitos** são reescritas a cada sincronização, só para você ver os dados. O que você editar nelas NÃO volta para o app e é apagado na próxima sincronização.
- Para fazer gráficos ou contas, crie uma aba sua e aponte para as abas de consulta (por exemplo `=Pesagens!A:B`). Abas criadas por você não são apagadas.
- Fotos não vão para a planilha. Continue usando Compartilhar (com fotos marcado) de vez em quando.

## Passo a passo (uma vez, uns 5 minutos, de preferência no computador)

1. No Google Drive: **Novo > Planilhas Google**. Dê um nome, por exemplo "Xietaz Fit".
2. Na planilha: **Extensões > Apps Script**.
3. Apague tudo o que estiver no arquivo `Código.gs` e cole o conteúdo de `planilha/Codigo.gs` (deste repositório).
4. Na linha `const TOKEN = "TROQUE-ESTA-SENHA";`, troque o texto entre aspas por uma senha sua, com **12 caracteres ou mais**, por exemplo `treino-forte-2026-xz`. Guarde essa senha: ela será digitada nos dois celulares.
5. Salve (ícone de disquete).
6. Clique em **Implantar > Nova implantação**.
   - Em "Selecionar tipo" (engrenagem), escolha **App da Web**.
   - **Executar como:** Eu.
   - **Quem pode acessar:** Qualquer pessoa.
   - Clique em **Implantar**.
7. O Google pede autorização: **Autorizar acesso**, escolha sua conta. Se aparecer "O Google não verificou este app", clique em **Avançado > Acessar (não seguro)** e depois em **Permitir**. O script é seu; a permissão pedida é só para ver e editar **esta planilha**.
8. Copie o **URL do App da Web**. Ele começa com `https://script.google.com/macros/s/` e termina em `/exec`.
9. Teste: abra esse endereço no navegador. Deve aparecer `"ok":true` e "Script funcionando".

## Nos celulares

1. Abra o app com internet: **Análises > Backup & Dados > Sincronizar com Google Planilhas**.
2. Cole o endereço e a senha e toque em **Conectar e sincronizar**.
3. Faça o mesmo no outro celular. A ordem não importa: o app junta os dados dos dois e respeita o que foi apagado.
4. Para mandar o endereço para o outro celular, use uma mensagem para você mesmo. Não mande a senha junto num grupo.

Depois de conectar, aparece o botão **Abrir planilha**.

## Se precisar mudar o script

Use **Implantar > Gerenciar implantações > lápis (editar) > Versão: Nova versão > Implantar**. Assim o endereço continua o mesmo. "Nova implantação" cria um endereço novo, e aí é preciso colar o endereço novo nos dois celulares.

Para trocar a senha: mude o `TOKEN`, publique como nova versão (como acima) e, em cada celular, toque em **Desconectar** e conecte de novo com a senha nova.

## Segurança

- Quem tiver o endereço **e** a senha consegue ler e alterar seus dados. Não publique nenhum dos dois.
- O endereço e a senha ficam só no celular (fora do backup JSON).

## Problemas comuns (mensagem no card do app)

- **"a senha não confere com a do script"**: a senha digitada é diferente do `TOKEN`, ou o script foi alterado e não foi publicado como nova versão.
- **"troque a senha no script"**: o `TOKEN` ainda está como `TROQUE-ESTA-SENHA`.
- **"o script precisa estar publicado com acesso Qualquer pessoa"**: refaça o passo 6 com "Qualquer pessoa".
- **"sem conexão com o Google"**: sem internet ou endereço errado. Confira se termina em `/exec`.
- **"o outro celular estava gravando"**: os dois sincronizaram juntos. Toque em Sincronizar agora.

## Cuidados

- **Carregar exemplo** fica bloqueado com a planilha conectada, para o exemplo não ir para a planilha e para o outro celular.
- **Apagar tudo** com a planilha conectada apaga só deste celular: os dados voltam da planilha. Para zerar só este aparelho de vez, desconecte antes.
- Se a aba `_dados` for apagada por engano, a próxima sincronização de um celular envia tudo de novo.
