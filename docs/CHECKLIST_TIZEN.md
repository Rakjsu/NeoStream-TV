# Checklist Tizen / TV-first

Use antes de empacotar para Samsung Tizen ou quando mexer em
navegação, foco, inputs ou player.

## Navegação por D-pad
- [ ] ↑ ↓ ← → movem foco em todas as direções esperadas
- [ ] Enter (OK) ativa o item focado
- [ ] Back (tecla Voltar do controle) volta uma camada e nunca fecha o app sem intenção
- [ ] Nenhum item interativo fica inalcançável só com D-pad (sem depender de mouse)
- [ ] Em modais/players, o D-pad da página é desativado
  (`useTVNavigation({ enabled: false })`) e o controle vai para o modal

## Foco visível
- [ ] Todo elemento focável tem indicador visual claro (outline, scale, borda)
- [ ] Foco inicial faz sentido ao entrar em cada tela
- [ ] Ao fechar modal/player, o foco volta para o elemento que abriu

## Inputs (crítico no Tizen)
- [ ] Backspace e IME seguem funcionando nos inputs do Login (que são
      controlados — o que importa é o bypass do `useTVNavigation`, abaixo)
- [ ] Sem `type="password"` (usar máscara manual) e sem `readOnly`
- [ ] `tizenhwkey` capturado para fechar o teclado nativo
- [ ] Backspace funciona durante digitação
- [ ] `useTVNavigation` é bypassado quando o foco está num input
- [ ] "Concluído" (keyCode 65376) e "Cancelar" (65385) do teclado da TV tiram o
      foco do campo e as setas voltam a andar (Login, buscas, chave TMDB, PIN).
      Confirmar na TV real com um log de keyCode: não foi testado fora do jsdom
- [ ] Voltar durante "Autenticando..." cancela o login e fica no formulário

## Player
- [ ] Abre ao Enter ou ao clicar em "Assistir"
- [ ] Botão "Fechar" e tecla Back fecham o player
- [ ] `isLive`/`contentType="live"` setados corretamente para canais ao vivo
- [ ] Quality menu navega com D-pad
- [ ] Em VOD, posição de retomada (`resumeTime`) é respeitada
- [ ] Reconexão (máquina de `src/services/reconexao.ts`, ver `docs/RECONEXAO.md`), na TV real:
  - [ ] Tirar o cabo/Wi-Fi com o canal tocando: aviso discreto "Reconectando n/4", volta sozinho
        (ou, depois da 4ª, troca de variante); filme/episódio volta na mesma posição
  - [ ] Pausar durante o "Reconectando" (OK e tecla Pause): fica pausado, não volta tocando sozinho
  - [ ] Pausar canal ao vivo com catch-up: entra no replay; replay recusado volta ao canal pausado com aviso
  - [ ] Tela de erro: OK tenta de novo (e a tecla Play/Pause também); o foco fica no botão
  - [ ] Desligar a TV (standby) e ligar com o filme tocando: volta na mesma posição, tocando, uma recarga só
  - [ ] Wi-Fi que volta com a tela apagada não liga o canal sozinho
  - [ ] Confirmar que `online`, `visibilitychange`, `loadedmetadata` pós `recoverMediaError()` e
        `video.error` com erro de decodificação chegam no Chromium 69 da TV (a máquina cobre quando não chegam, mais devagar)

## Build
Os portões de qualidade do CI (`.github/workflows/ci.yml`, tabela "Quality
gates" do README) valem aqui também: empacotar sem eles é mandar pra TV o
que o CI recusaria.

- [ ] `npx tsc -b` passa sem erros (o mesmo type-check do build e do CI;
      `tsc --noEmit` deixa erros passarem num projeto com references)
- [ ] `npm run lint` passa sem warnings
- [ ] `npm test` passa (suíte inteira verde)
- [ ] `npm run check:css` passa — CSS que o Chromium 69 ignora não quebra o
      build nem aparece no navegador de dev: só some na TV
- [ ] `npm run build` (Web) gera artefatos sem erro
- [ ] `npm run build:tizen` gera output com transpile legacy aplicado
- [ ] `npm audit --omit=dev --audit-level=high` passa — só as dependências de produção, as que vão
      dentro do `.wgt` (a TV não se atualiza sozinha: pacote vulnerável fica lá até reinstalar)
- [ ] `npm run check:bundle` passa — sempre DEPOIS do `build:tizen`, que é
      quem produz o `dist-tizen/assets` que ele mede
- [ ] `tizen/config.xml` com `id`/`version` corretos para release
- [ ] Empacotar só com `npm run package:tizen` (build, build-web e package numa
      receita que para no primeiro erro). Depois de instalar, a tela de
      diagnóstico mostra o build (SHA + data e hora locais, linha "Build"): confira que é o de hoje
- [ ] Certificado de assinatura dentro da validade (seção abaixo). O
      `npm run build:tizen` avisa quando o último pacote assinado está a menos
      de 30 dias do vencimento

## Visual em TV
- [ ] Layout legível a ~3m de distância (fontes ≥ 22px em listas, ≥ 32px em títulos)
- [ ] Contraste alto, evitar cinza-claro sobre branco
- [ ] Sem scroll com mouse — tudo deve responder a Page Up/Down ou D-pad
- [ ] Imagens com fallback (`brokenImages` Set já implementado em LiveTV/Movies)

## Leva da auditoria de 12/2026: o que só a TV real responde
Cerca de 20 minutos, nesta ordem. Tudo aqui passou nos testes e num Chrome que imita o Chromium 69; o
que falta é o aparelho.

- [ ] Instalar POR CIMA da versão antiga: perfis, PIN, favoritos, progresso e playlists continuam lá
- [ ] Ligar a TV: com PIN ou perfil extra, "Quem está assistindo?" aparece e o OK entra no perfil certo
- [ ] Canal em H.264/TS do provedor de verdade toca, troca de qualidade e de canal (o hls.js perdeu DRM,
      telemetria e anúncios; o Chrome de teste não toca H.264)
- [ ] Tirar o Wi-Fi com um canal tocando e devolver em 20 s: volta sozinho
- [ ] Desligar a TV no controle com um filme tocando e ligar de novo: volta na mesma posição
- [ ] Teclas GUIA e INFO na TV ao vivo: abrem o guia e a agenda do APP, e não o guia da Samsung
- [ ] Filme com dois áudios: ⚙ > Áudio aparece e a troca muda o som
- [ ] A 3 metros, em 100% e 130%: grades, guia, ficha do canal, menu do player e Login
- [ ] Segurar ↓ em Filmes por 10 s: a rolagem acompanha e o anel não some
- [ ] Perfil Kids: só categorias infantis; ocultar um canal com 🔵 e conferir que ele só volta com o PIN
- [ ] Trocar para outro provedor: a pergunta "Trazer?" aparece uma vez, e voltar ao antigo reencontra tudo
- [ ] Guia de Voz da TV ligado: o app fala o item em foco no menu, na grade e no player
- [ ] Deixar um filme terminar: "Acabou" e o player fecha em 10 s; qualquer tecla cancela
- [ ] Pausar por 10 minutos: a tela escurece ou descansa; a tecla que acorda só acende
- [ ] Trocar para alemão nas Configurações, fechar o app e abrir: a tela de carregamento e a primeira tela já
      vêm em alemão, sem piscar português; voltar para português

## Certificado de assinatura (validade e renovação)
O certificado de **autor** que assina o `.wgt` tem validade de um ano. O atual
(perfil `NeoStreamTV`, CN=Rakjsu) vale de 23/12/2025 a **23/12/2026 03:48 UTC**
(00:48 de 23/12 no horário de Brasília); o de **distribuidor** (CN=TizenSDK) vence
25 segundos depois. Passada a hora, um pacote assinado com eles pode deixar de
instalar na TV.

O que NUNCA fazer: criar um certificado de autor **novo, com outra chave**. A TV só
aceita atualizar o app por cima se o autor for o mesmo; com outra chave é preciso
desinstalar, e isso apaga perfis, PIN, playlists e progresso.

Renovar, mantendo a chave:
1. Antes de tudo, copie a pasta `SamsungCertificate\NeoStreamTV` (com o `author.p12`
   e a senha) para um lugar FORA do repositório e fora dela mesma. Sem o `.p12` e
   a senha não há renovação. Não confunda com outro `author.p12` solto fora dessa
   pasta.
2. Certificate Manager (Tizen Studio) > novo perfil > **criar certificado de autor** >
   *Advanced options* > **Use an existing author certificate**, apontando para esse
   `author.p12`. A opção "Select an existing author certificate" só importa o
   arquivo vencido e **não** estende a validade.
3. Refaça também o certificado de distribuidor, com o DUID da TV.
4. `npm run package:tizen -- <perfil-novo>`, instale por cima e confira nos dados do app
   que perfis e listas continuam lá.

`*.p12` e `*.pfx` estão no `.gitignore` como reforço; a pasta dos certificados já
fica fora do repositório (que é público).
