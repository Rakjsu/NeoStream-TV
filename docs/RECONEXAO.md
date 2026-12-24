# Reconexão do player

Toda a decisão de "recarrega? toca? pausa? desiste?" mora em `src/services/reconexao.ts`: uma função
pura `reduzir(estado, evento) -> { estado, efeitos }`, sem DOM, sem timer, sem React, sem `Date.now()`
(o relógio entra no evento, em `ev.s.t`). O `VideoPlayer` e o adaptador `src/hooks/useReconexao.ts` só
traduzem sensores (`<video>`, hls.js, rede, tela, teclas) em eventos e executam os efeitos. O `useHls`
perdeu `autoPlay` e todos os `play()`: quem toca e quem pausa é a máquina.

Testes: `src/services/reconexao.test.ts` (exemplos de cada falha que já apareceu em revisão + sorteio com
semente fixa contra as invariantes) e, com o player de verdade, `VideoPlayer.rede`, `.hlsFalhas`,
`.revisaoPlayer1`, `.reconexaoHls`, `.reconexaoVod`.

## Regras que seguram o resto

1. A pessoa tem UMA intenção, `quer: 'tocar' | 'pausar'`; só evento da pessoa (ou a troca de fonte) a
   muda. Nenhum efeito `tocar` sai com `quer = 'pausar'`. O `paused` do `<video>` só decide o clique
   com o vídeo ABERTO; em "Carregando" e "Reconectando" o `load()` já o pausou, e vale a intenção.
2. UM timer, no estado: `silencio` (25 s sem byte), `espera` (2/4/8/16 s), `vigia` (4 s) ou `religar` (5 s).
   Timer vencido com id velho é ignorado.
3. O contador de tentativas só volta a zero por PROVA DE SAÚDE ou por decisão da pessoa/rede/standby.
   Carregar, `loadedmetadata`, `playing` e `progress` nunca zeram. Saúde = 15 s de imagem andando
   (salto para trás não conta) E, no canal ao vivo, a lista de trechos diferente da que havia na falha
   (canal congelado repete 28 s de imagem e não é saudável).

## Fases e dados

`carregando` (recebeu a fonte, ainda sem `loadedmetadata`), `aberta` (vigia olhando a imagem quando
`quer = 'tocar'`), `esperando` (falha aceita, recarga agendada ou, com a tela apagada, pendente) e `erro`
(tela com OK; a única fase terminal e sempre recuperável). A fonte é `principal` (canal, filme, episódio)
ou `replay` (timeshift da pausa, só ao vivo). Campos que carregam o resto: `tentativa`, `causa`, `origem`
(a falha nasceu do nosso timer ou do pipeline), `recusaT`, `recuperou`, `religou`, `listaNaFalha`,
`viu` (0 nada, 1 abriu, 2 tocou, por fonte), `posRetomar`, `tela`, `pendente`.

## Eventos e efeitos

Eventos (todos com o instantâneo `s = { t, pos, paused, lista, oculta, erro, fim }`): `fonte`, `meta`,
`tocando`, `byte`, `falha { causa, hls }`, `erro_generico`, `acabou`, `timer`, `rede_voltou`, `tela`,
`pessoa_toca`, `pessoa_pausa { replayUrl }`, `pessoa_tenta`, `pessoa_ao_vivo`.

Efeitos: `armar`, `cancelar`, `recarregar`, `recuperarMidia`, `religar`, `soltar { tudo }`, `tocar`,
`pausar`, `buscar`, `irAoVivo`, `desistir { causa, avisarPai }`. `armar`/`cancelar` saem sempre primeiro;
o executor tem fila (evento que chega durante a execução, como o `loadedmetadata` dentro de
`recoverMediaError`, espera a lista terminar).

## Como cada pedido do dono é cumprido

| pedido | onde |
|---|---|
| falha de rede: 4 tentativas (2/4/8/16 s), aviso discreto, depois troca de variante ou tela de erro com OK | `falhar` passo "contar"; `terminar` |
| oscilação curta do hls.js não corta a imagem | 1ª falha de rede do hls.js só religa (`startLoad`), com o vídeo aberto ou em recarga (`carregando`), como na main: a recarga cujo manifesto falha espera 5 s antes de contar, então uma queda de 35 a 50 s ainda volta sozinha; trecho em 5 s encerra, senão conta |
| decodificação passageira volta sozinha; repetida conta; codec vai direto para outra variante | `recuperou` (uma recuperação silenciosa por prova de saúde); `codec` -> `terminar` |
| 404/403 em canal que já tocava: uma recarga; congelado e "toca e quebra" chegam à troca | `recusaT` (60 s); `saudavel` exige 15 s de imagem e lista nova |
| pausa da pessoa vence tudo | regra 1; `meta` emite `pausar`; `tocando` com `quer = 'pausar'` emite `pausar` |
| pausar ao vivo com arquivo entra no replay; recusado volta ao canal; voltar ao vivo descarta tudo | `pessoa_pausa`, `terminar`, `voltarAoPrincipal` |
| servidor mudo: 25 s sem byte é falha; filme lento abre sem recarga | `silencio` + `byte` (inclusive bytes do trecho em download); `meta`/`tocando` em `esperando` adotam a carga |
| rede que volta e volta do standby: do zero, uma vez só; com a tela apagada espera acender | `rede_voltou`, `tela`, `pendente` |
| trocar de canal/episódio zera tudo | `fonte` devolve `estadoInicial` |
| conta vencida ou bloqueada: a mensagem fala da lista, sem cortar as variantes | `textoDaFalha` + `accountService.situacao()` |

## Limites conhecidos (só a TV responde)

- Não vem da TV: `online` e `visibilitychange` confiáveis no Tizen 5.5, `loadedmetadata` depois de
  `recoverMediaError()`, `video.error` com código 3. Se algum faltar, o `silencio` (25 s, teto 120 s com
  byte pingando) e o vigia ainda terminam na tela de erro; nunca em laço.
- `hls.levels[loadLevel].details.endSN` precisa existir para a regra da lista; se vier `null`, só valem
  os 15 s de imagem (o canal congelado pode então passar por saudável).
- Escolha de prazo: canal cujo manifesto responde mas cujos trechos ficam mudos leva ~155 s até trocar de
  variante (4 cargas de 25 s de silêncio mais as esperas); antes levava ~95 s. O primeiro aviso sai quase junto
  (25 s x 23 s). Um prazo menor só no ao vivo (ex.: 16 s) encurtaria isso, ao custo de recarregar canal que é só
  lento para abrir.
- Resolução do vigia: 4 s (a imagem conta só o que de fato andou no tick, limitado pelo relógio: 15 s de imagem = 15 s, medidos em passos de até 4 s).
- Canal HLS pausado (sem replay) continua pedindo a lista ao provedor; só a tela apagada com o canal
  TOCANDO solta a conexão.

## Ajustes da 5ª revisão

- **Posição viva**: espera nascida com o vídeo aberto (`deAberta`) sai (online, tela, vencimento) lendo a posição
  de AGORA (`capturar`); `adotar` nessa espera não busca nada (o vídeo nunca passou por `load()`).
- **`pessoa_pulou { pos }`** (setas e barra) atualiza `posRetomar` em `carregando` e na espera já recarregada.
- **Lista**: falha antes do manifesto (`lista` null) não apaga `listaNaFalha`; só zerar o ciclo apaga.
- **Trecho tardio** (`byte` com `trecho`) numa espera `deAberta` por rede, vinda do nosso timer, é adotado.
- **Silêncio**: `bytes()` só devolve marca com `loaded > 0`; diferença de relógio negativa vale 0.
- **Recarga imediata**: o efeito `recarregar` destrói o pipeline velho e dá `load()` na hora.
- **Tela apagada com fonte nova**: a vista traz `parada`; o `useHls` recebe `ativo = false` e não carrega.
- **Primeira carga** (sem falha): o OK repetido não é pausa (`primeiraCarga`), como era na main.
- `fonte` zera também os contadores do adaptador (trechos ilegíveis, marca de byte); o `emptied` do `<video>`
  ressincroniza o ícone play/pause.

## Ajustes da 6ª revisão

- **Vigia na espera `deAberta`**: `falhar` só zera o vigia se o vídeo não estava aberto; `adotar` o mantém
  (zera só `paradoMs` e `ticks`). A imagem já andada não se perde, então falha de rede a cada ~14 s com trecho
  tardio não derruba canal saudável.
- **Religar leve com a imagem parada há `STALL_MS`** não acontece: a falha conta (sem laço sem limite).
- **Relógio para trás**: no vencimento em `carregando`, `byteT` e `cargaT` descem para o relógio novo antes da
  conta; o aviso sai no prazo, não no tamanho da correção.
- **Primeira carga** vale também para recargas sem falha de canal que já tocou (`!recuperou`): VOLTAR AO VIVO,
  volta do standby e "Tentar de novo". A tecla MediaPause pausa também em `carregando` com `quer = tocar`.
- **`pessoa_pulou` na fase `erro`** atualiza `posRetomar`: o OK reabre no ponto novo.

## Ajustes da 7ª revisão

- **A imagem é medida também nos eventos**, não só no tick de 4 s (`medir`/`medirNoEvento`, passo mínimo de 1 s).
  O religar troca o timer do vigia pelo dele, então falhas a cada poucos segundos nunca deixavam o tick rodar:
  os 15 s de saúde não eram medidos (canal saudável derrubado com falha a cada 8 a 10 s) e a imagem que parou
  no meio não era vista (laço religar/trecho sem fim). Agora `falhar` (fase `aberta`) mede, avalia a saúde e
  usa `vigia.paradoMs >= STALL_MS` para `imagemParada`; `adotar` mede antes de zerar `paradoMs` e `ticks`,
  e a imagem andada antes de uma parada no meio não vale como saúde.
- **Trocar de src** cancela o pulo (⏪/⏩) ainda não confirmado: o episódio novo não herda a posição do anterior.
