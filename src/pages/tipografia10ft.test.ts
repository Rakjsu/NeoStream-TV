// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * Piso tipográfico de 10-foot UI nas três telas em que a pessoa LÊ para
 * escolher: Home, Minha Lista e a ficha (ContentDetailModal).
 *
 * O teste mede o que a TV pinta, não o que a folha declara: TODAS as folhas de
 * `src/` entram no documento e o tamanho sai do `getComputedStyle` do jsdom,
 * que resolve cascata e especificidade. Isso importa porque as classes são
 * globais — `.card-title` existe em Home, Favoritos e Minha Lista, e
 * `.meta-badge` em Filmes, Séries e na ficha — e a folha que entra DEPOIS no
 * bundle ganha. Por isso cada checagem roda nas duas ordens: o piso não pode
 * depender da ordem em que o Vite concatena o CSS.
 *
 * A marcação abaixo é a MESMA hierarquia de classes do JSX de cada tela
 * (Home.tsx, MyList.tsx, ContentDetailModal.tsx), só com o necessário para as
 * regras casarem.
 */

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function folhasDeEstilo(dir: string): string[] {
    return readdirSync(dir).flatMap(nome => {
        const completo = path.join(dir, nome);
        if (statSync(completo).isDirectory()) return folhasDeEstilo(completo);
        return nome.endsWith('.css') ? [completo] : [];
    }).sort();
}

const FOLHAS = folhasDeEstilo(SRC);

/** Texto de leitura: 18px. Selo, contagem e apoio: 16px. */
const LEITURA = 18;
const SELO = 16;

/**
 * O jsdom não faz layout, então largura de texto sai de uma estimativa:
 * a letra média de uma sans latina mede ~0,5em (medido no Chromium:
 * "Configurações" a 18px = 116px, "Surpreenda-me" = 125px). 0,55em deixa
 * folga para a fonte da TV.
 */
const LETRA_EM = 0.55;

const HOME = `
<div class="home-page">
  <header class="home-header"><div class="home-header-left">
    <div class="home-date">quinta-feira, 25 de setembro</div>
    <p class="home-subtitle">Bem-vindo de volta</p>
  </div></header>
  <section class="home-stats">
    <button class="stat-card stat-card-live"><div class="stat-label">Canais</div></button>
  </section>
  <section class="home-content"><div class="content-section">
    <div class="content-row">
      <button class="content-card">
        <div class="card-image card-image-poster"></div>
        <div class="card-title">Um Filme de Nome Comprido<span class="continue-episode"> · T1 E2</span></div>
      </button>
      <button class="content-card top10-card">
        <span class="top10-rank">1</span>
        <div class="card-image card-image-poster"></div>
        <div class="card-title">Outro Filme</div>
      </button>
    </div>
  </div></section>
  <section class="home-quick-access"><div class="quick-grid">
    <button class="quick-item"><span class="quick-icon"></span><span class="quick-label">Configurações</span></button>
    <button class="quick-item"><span class="quick-icon"></span><span class="quick-label">Surpreenda-me</span></button>
  </div></section>
  <footer class="home-footer"><span>NeoStream TV</span></footer>
</div>`;

const MINHA_LISTA = `
<div class="mylist-page">
  <div class="tabs-container">
    <button class="tab active"><span>Todos</span><span class="tab-count">12</span></button>
  </div>
  <header class="mylist-header"><div class="header-title"><p class="subtitle">12 itens para assistir</p></div>
    <button class="clear-btn"><span>🗑️</span><span>Limpar Tudo</span></button></header>
  <div class="cards-grid">
    <div class="card">
      <div class="card-poster"></div>
      <div class="card-info">
        <h3 class="card-title">Um Filme</h3>
        <div class="card-meta"><span>Filme</span><span>2021</span></div>
      </div>
    </div>
  </div>
  <div class="mylist-hints"><span>OK Selecionar</span><span class="hint-red">🔴 Remover</span></div>
</div>`;

const FAVORITOS = `
<div class="favorites-page">
  <header class="favorites-header">
    <div class="header-title"><div class="title-icon">♥</div><div><h1>Meus Favoritos</h1><p class="subtitle">12 itens salvos</p></div></div>
    <button class="clear-btn"><span>🗑️</span><span>Limpar Tudo</span></button>
  </header>
  <div class="tabs-container">
    <button class="tab active"><span>Todos</span><span class="tab-count">12</span></button>
  </div>
  <div class="cards-grid">
    <div class="card">
      <div class="card-poster"><div class="card-type">Filme</div></div>
      <div class="card-info">
        <h3 class="card-title">Um Filme</h3>
        <div class="card-meta"><span>2021</span><span>★ 7.8</span></div>
      </div>
    </div>
  </div>
  <div class="empty-state"><button class="suggestion-btn"><span>🎬</span><span>Explorar Filmes</span></button></div>
  <div class="favorites-hints"><span>OK Selecionar</span><span class="hint-red">🔴 Remover</span></div>
</div>`;

const FICHA = `
<div class="modal-backdrop"><div class="modal-container"><div class="modal-content">
  <div class="modal-meta">
    <span class="meta-badge rating-badge"><span class="star">★</span>7.8</span>
    <span class="meta-badge">1h 58min</span>
  </div>
  <h2 class="modal-title">Título</h2>
  <div class="modal-actions"><button class="action-btn">Assistir Depois</button></div>
  <div class="modal-versions"><span class="modal-versions-label">Versões</span><button class="version-btn">4K</button></div>
  <div class="modal-genres"><span class="genre-tag">Drama</span></div>
  <div class="modal-cast"><span class="modal-cast-label">Elenco</span><div class="cast-row"><div class="cast-card">
    <span class="cast-photo"></span>
    <span class="cast-name">Fulano de Tal</span>
    <span class="cast-character">Personagem</span>
  </div></div></div>
  <div class="modal-saga"><span class="modal-saga-label">Saga</span><div class="saga-row">
    <button class="saga-card"><span class="saga-poster"></span><span class="saga-name">Outro Filme da Saga</span></button>
  </div></div>
  <div class="season-tabs"><button class="season-tab active">T1</button></div>
  <div class="episode-list">
    <div class="episode-item">
      <span class="episode-number default">1</span>
      <span class="episode-text"><span class="episode-title">Piloto</span><span class="episode-plot">Sinopse</span></span>
    </div>
  </div>
</div></div></div>`;

const LOGIN = `
<div class="login-container"><div class="login-content">
  <div class="login-logo"><h1 class="login-title">NeoStream</h1><div class="login-badge"><span>IPTV LOGIN</span></div></div>
  <div class="login-main">
    <form class="login-form">
      <div class="login-error"><span>Usuário ou senha incorretos</span></div>
      <div class="login-field"><label>Servidor</label>
        <div class="login-input-wrap focused"><input /><span class="login-input-hint">OK para editar</span></div></div>
      <div class="login-checkboxes"><div class="login-checkbox"><span class="login-checkbox-mark"></span><span>Incluir TV</span></div></div>
      <div class="login-buttons"><button class="login-btn login-btn-primary"><span>Entrar</span></button></div>
    </form>
    <div class="login-hint"><span>Setas navegam</span></div>
  </div>
</div></div>`;

const WELCOME = `
<div class="welcome-container"><div class="welcome-content">
  <div class="welcome-badge"><span>IPTV</span></div>
  <div class="welcome-message"><h2>Bem-vindo</h2><p>Adicione sua lista para começar.</p></div>
  <div class="welcome-cards"><button class="welcome-card welcome-card-primary"><div class="welcome-card-text">
    <span class="welcome-card-title">Adicionar lista</span><span class="welcome-card-desc">Entre com seu provedor</span></div></button></div>
  <p class="welcome-footer">Você pode mudar isso depois.</p>
  <div class="welcome-hint"><span>Setas navegam</span></div>
</div></div>`;

const TV_FICHA = `
<div class="livetv-page"><div class="channel-preview">
  <span class="live-badge">AO VIVO</span>
  <div class="preview-epg"><span class="epg-label">AGORA</span><span class="epg-title">Jornal</span>
    <span class="epg-label">A SEGUIR</span><span class="epg-title-next">Novela</span><span class="epg-time">20:30</span></div>
  <button class="variant-btn">FHD</button>
</div><div class="livetv-hints"><span>OK Assistir</span></div></div>`;

const PAINEIS = `
<div class="live-panel-hints"><span>OK</span></div>
<div class="fav-now-row"><span class="fav-now-time">20:00</span></div>
<div class="sports-row"><span class="sports-channel">Canal</span><span class="sports-badge-live">AO VIVO</span>
  <span class="sports-badge-bell">🔔</span><span class="sports-badge-hint">OK</span></div>`;

const GUIA = `
<div class="epgrid-overlay"><div class="epgrid-day">Hoje</div><div class="epgrid-tick">20:00</div>
  <div class="epgrid-channel-name">Canal</div><div class="epgrid-prog"><span class="epgrid-prog-time">20:00</span><span class="epgrid-prog-title">Jornal</span></div>
  <div class="epgrid-hints">OK</div></div>`;

const AGENDA = `
<div class="agenda-overlay"><div class="agenda-day">Hoje</div><span class="agenda-badge-live">NO AR</span><div class="agenda-hints">OK</div></div>`;

const BUSCA = `
<div class="gs-overlay"><span class="gs-result-type">Filme</span><div class="gs-hints">OK</div></div>`;

const PLAYER = `
<div class="video-player-container">
  <div class="digit-osd digit-osd-aviso">Canal 402 não encontrado</div>
  <div class="zap-overlay"><div class="zap-item"><span class="zap-num">1</span><span class="zap-name">Canal<span class="zap-epg-now">agora: Jornal</span></span></div>
    <div class="zap-overlay-hint">OK</div></div>
  <div class="video-player-loading"><div class="loading-nome">Canal</div><span class="loading-text">Carregando...</span></div>
  <div class="video-player-error"><p>Erro</p><button>Tentar de novo (OK)</button></div>
  <div class="quality-menu"><div class="quality-menu-header">Opções</div>
    <div class="quality-menu-item">Estatísticas do stream<span class="quality-bitrate">Desligadas</span></div>
    <div class="quality-menu-hint">OK escolhe</div></div>
  <div class="video-player-controls"><div class="controls-etiqueta">Pausar</div>
    <div class="player-mini-epg"><span class="mini-epg-time">20:00</span><div class="mini-epg-next">A seguir: Novela</div></div>
    <div class="progress-container"><div class="seek-hint">OK</div></div>
    <span class="time-display">0:01 / 1:52:00</span><span class="live-badge live-badge-behind">Voltar ao vivo</span>
    <button class="control-btn quality-btn"><span class="quality-label">1080p</span></button></div>
  <div class="seek-osd"><span class="seek-osd-step">passo de 10s</span></div>
  <div class="radio-stage"><div class="radio-hint">CH+ / CH−</div></div>
  <div class="still-watching"><div class="still-watching-hint">OK continua</div></div>
</div>`;

const GRADE_DE_POSTERES = (pagina: string, grade: string, card: string, poster: string, titulo: string, nota: string, dicas: string) => `
<div class="${pagina}"><div class="catalog-toolbar"><button class="toolbar-btn">↕ Nome</button></div>
  <div class="${grade}"><div class="${card}">
    <div class="${poster}"><div class="new-badge">NOVO</div><div class="version-badge">2 versões</div>
      <div class="tag-badge">DUB</div><div class="${nota}">⭐ 7.8</div></div>
    <div class="${titulo}">Um Nome Comprido de Filme</div>
  </div></div>
  <div class="no-results"><p>Nenhum</p><span>Filtros ligados: busca</span></div>
  <div class="context-menu"><div class="context-hint">↑↓ Navegar</div></div>
  <div class="${dicas}"><span>OK Selecionar</span></div>
</div>`;

const FILMES = GRADE_DE_POSTERES('movies-page', 'movies-grid', 'movie-card', 'movie-poster', 'movie-title', 'movie-rating', 'movies-hints');
const SERIES = GRADE_DE_POSTERES('series-page', 'series-grid', 'series-card', 'series-poster', 'series-title', 'series-rating', 'series-hints');

const TV_GRADE = `
<div class="livetv-page"><div class="livetv-content"><div class="channels-grid"><div class="channel-card">
  <div class="channel-info"><div class="channel-name">Canal Comprido <span class="channel-catchup"> ⏮</span></div></div>
</div></div>
<div class="no-results"><span>Nada</span></div></div></div>`;

const MENU_DE_CATEGORIAS = `
<div class="movies-page"><div class="categoria-titulo">Esportes · 2 filmes</div>
<div class="category-panel open"><div class="category-panel-header"><div class="header-content"><h2>Categorias</h2><p>Explore por gênero</p></div></div>
  <div class="category-list"><button class="category-item selected"><span class="category-name">Esportes</span>
    <span class="category-hide-toggle">🙈</span></button></div></div></div>`;

const PERFIS = `
<div class="pm-container"><div class="pm-profile-card"><div class="pm-active-badge">Ativo</div>
  <div class="pm-pin-indicator">🔒 PIN</div>
  <label class="pm-label">Nome do Perfil</label><p class="pm-delete-warning">Excluir</p>
  <p class="pm-pin-remove-note">Remover PIN</p><p class="pm-hint">Dica</p>
  <div class="pm-actions"><button class="pm-btn pm-btn-edit">Editar</button></div></div>
  <div class="pm-add-card"><span class="pm-add-label">Adicionar Perfil</span></div></div>`;

const ASSISTENTE = `
<div class="wizard-overlay"><div class="wizard-panel"><div class="wizard-steps">
  <span class="wizard-done">✓ Idioma</span><span class="wizard-step current">Cor</span><span class="wizard-step">Fim</span>
</div></div></div>`;


/** [tela, seletor dentro da tela, piso em px] */
const PISOS: Array<[string, string, number]> = [
    ['home', '.home-page .content-card .card-title', LEITURA],
    ['home', '.home-page .stat-label', LEITURA],
    ['home', '.home-page .quick-label', LEITURA],
    ['home', '.home-page .continue-episode', SELO],
    ['home', '.home-page .home-date', SELO],
    ['home', '.home-page .home-footer', SELO],
    ['minha lista', '.mylist-page .card-info .card-title', LEITURA],
    ['minha lista', '.mylist-page .mylist-hints span', LEITURA],
    ['minha lista', '.mylist-page .tab-count', SELO],
    ['minha lista', '.mylist-page .card-meta', SELO],
    ['minha lista', '.mylist-page .tab', LEITURA],
    ['minha lista', '.mylist-page .clear-btn', LEITURA],
    ['minha lista', '.mylist-page .subtitle', SELO],
    ['favoritos', '.favorites-page .card-info .card-title', LEITURA],
    ['favoritos', '.favorites-page .tab', LEITURA],
    ['favoritos', '.favorites-page .clear-btn', LEITURA],
    ['favoritos', '.favorites-page .suggestion-btn', LEITURA],
    ['favoritos', '.favorites-page .favorites-hints span', LEITURA],
    ['favoritos', '.favorites-page .tab-count', SELO],
    ['favoritos', '.favorites-page .card-meta', SELO],
    ['favoritos', '.favorites-page .card-type', SELO],
    ['favoritos', '.favorites-page .subtitle', SELO],
    ['ficha', '.modal-content .episode-title', LEITURA],
    ['ficha', '.modal-content .saga-name', LEITURA],
    ['ficha', '.modal-content .cast-name', LEITURA],
    ['ficha', '.modal-content .action-btn', LEITURA],
    ['ficha', '.modal-content .modal-versions .version-btn', LEITURA],
    ['ficha', '.modal-content .modal-versions-label', SELO],
    ['ficha', '.modal-content .modal-saga-label', SELO],
    ['ficha', '.modal-content .modal-cast-label', SELO],
    ['ficha', '.modal-content .episode-plot', SELO],
    ['ficha', '.modal-content .meta-badge', SELO],
    ['ficha', '.modal-content .meta-badge.rating-badge', SELO],
    ['ficha', '.modal-content .genre-tag', SELO],
    ['ficha', '.modal-content .season-tab', SELO],
    ['ficha', '.modal-content .episode-number', SELO],
    ['ficha', '.modal-content .cast-character', SELO],
    ['login', '.login-container .login-field label', LEITURA],
    ['login', '.login-container .login-input-hint', SELO],
    ['login', '.login-container .login-badge', SELO],
    ['login', '.login-container .login-error', LEITURA],
    ['login', '.login-container .login-checkbox', LEITURA],
    ['login', '.login-container .login-btn', LEITURA],
    ['login', '.login-container .login-hint', LEITURA],
    ['boas-vindas', '.welcome-container .welcome-badge', SELO],
    ['boas-vindas', '.welcome-container .welcome-message p', LEITURA],
    ['boas-vindas', '.welcome-container .welcome-card-title', LEITURA],
    ['boas-vindas', '.welcome-container .welcome-card-desc', SELO],
    ['boas-vindas', '.welcome-container .welcome-footer', SELO],
    ['boas-vindas', '.welcome-container .welcome-hint', SELO],
    ['ficha do canal', '.channel-preview .epg-label', SELO],
    ['ficha do canal', '.channel-preview .epg-title', LEITURA],
    ['ficha do canal', '.channel-preview .epg-title-next', LEITURA],
    ['ficha do canal', '.channel-preview .epg-time', SELO],
    ['ficha do canal', '.channel-preview .variant-btn', LEITURA],
    ['ficha do canal', '.livetv-hints span', SELO],
    ['painéis', '.live-panel-hints', SELO],
    ['painéis', '.fav-now-row', LEITURA],
    ['painéis', '.fav-now-time', SELO],
    ['painéis', '.sports-row', LEITURA],
    ['painéis', '.sports-channel', SELO],
    ['painéis', '.sports-badge-live', SELO],
    ['painéis', '.sports-badge-bell', SELO],
    ['painéis', '.sports-badge-hint', SELO],
    ['guia', '.epgrid-overlay .epgrid-prog-title', LEITURA],
    ['guia', '.epgrid-overlay .epgrid-prog-time', SELO],
    ['guia', '.epgrid-overlay .epgrid-channel-name', LEITURA],
    ['guia', '.epgrid-overlay .epgrid-tick', SELO],
    ['guia', '.epgrid-overlay .epgrid-hints', SELO],
    ['agenda', '.agenda-overlay .agenda-badge-live', SELO],
    ['agenda', '.agenda-overlay .agenda-hints', SELO],
    ['busca global', '.gs-overlay .gs-result-type', SELO],
    ['busca global', '.gs-overlay .gs-hints', SELO],
    ['player', '.digit-osd.digit-osd-aviso', LEITURA],
    ['player', '.zap-item', LEITURA],
    ['player', '.zap-epg-now', SELO],
    ['player', '.zap-overlay-hint', SELO],
    ['player', '.video-player-loading .loading-text', LEITURA],
    ['player', '.loading-nome', LEITURA],
    ['player', '.video-player-error', LEITURA],
    ['player', '.quality-menu-header', SELO],
    ['player', '.quality-menu-item', LEITURA],
    ['player', '.quality-bitrate', SELO],
    ['player', '.quality-menu-hint', SELO],
    ['player', '.controls-etiqueta', LEITURA],
    ['player', '.time-display', LEITURA],
    ['player', '.live-badge-behind', LEITURA],
    ['player', '.mini-epg-time', SELO],
    ['player', '.mini-epg-next', SELO],
    ['player', '.seek-hint', SELO],
    ['player', '.quality-label', SELO],
    ['player', '.seek-osd-step', SELO],
    ['player', '.radio-hint', SELO],
    ['player', '.still-watching-hint', SELO],
    ['filmes', '.movies-page .movie-title', LEITURA],
    ['filmes', '.movies-page .movie-rating', SELO],
    ['filmes', '.movies-page .new-badge', SELO],
    ['filmes', '.movies-page .toolbar-btn', SELO],
    ['filmes', '.movies-page .no-results span', SELO],
    ['filmes', '.movies-page .context-hint', SELO],
    ['filmes', '.movies-page .movies-hints span', SELO],
    ['filmes', '.movies-page .version-badge', SELO],
    ['filmes', '.movies-page .tag-badge', SELO],
    ['séries', '.series-page .series-title', LEITURA],
    ['séries', '.series-page .series-rating', SELO],
    ['séries', '.series-page .new-badge', SELO],
    ['séries', '.series-page .toolbar-btn', SELO],
    ['séries', '.series-page .no-results span', SELO],
    ['séries', '.series-page .context-hint', SELO],
    ['séries', '.series-page .series-hints span', SELO],
    ['tv ao vivo', '.livetv-page .channel-name', LEITURA],
    ['tv ao vivo', '.livetv-page .channel-catchup', SELO],
    ['tv ao vivo', '.livetv-page .no-results span', SELO],
    ['menu de categorias', '.categoria-titulo', LEITURA],
    ['menu de categorias', '.category-panel .category-name', LEITURA],
    ['menu de categorias', '.category-panel .header-content p', SELO],
    ['menu de categorias', '.category-panel .category-hide-toggle', SELO],
    ['perfis', '.pm-container .pm-pin-indicator', SELO],
    ['perfis', '.pm-container .pm-btn', SELO],
    ['perfis', '.pm-container .pm-add-label', SELO],
    ['perfis', '.pm-container .pm-active-badge', SELO],
    ['perfis', '.pm-container .pm-label', SELO],
    ['perfis', '.pm-container .pm-delete-warning', SELO],
    ['perfis', '.pm-container .pm-pin-remove-note', SELO],
    ['perfis', '.pm-container .pm-hint', SELO],
    ['assistente', '.wizard-overlay .wizard-step', SELO],
    ['assistente', '.wizard-overlay .wizard-done', SELO],
    ['home', '.home-page .home-subtitle', SELO],
];

const TELAS: Record<string, string> = { home: HOME, 'minha lista': MINHA_LISTA, favoritos: FAVORITOS, ficha: FICHA, login: LOGIN,
    'boas-vindas': WELCOME, 'ficha do canal': TV_FICHA, guia: GUIA, agenda: AGENDA, 'busca global': BUSCA, 'painéis': PAINEIS,
    filmes: FILMES, 'séries': SERIES, 'tv ao vivo': TV_GRADE, perfis: PERFIS, assistente: ASSISTENTE,
    'menu de categorias': MENU_DE_CATEGORIAS, player: PLAYER };

let estilos: HTMLStyleElement[] = [];

/** Troca as folhas do documento. Folha que o jsdom não entende falha ALTO. */
function carregarFolhas(ordem: string[]): void {
    for (const s of estilos) s.remove();
    estilos = ordem.map(caminho => {
        const el = document.createElement('style');
        el.textContent = readFileSync(caminho, 'utf-8');
        document.head.appendChild(el);
        const regras = el.sheet?.cssRules.length ?? 0;
        if (regras === 0) {
            throw new Error(`o jsdom não leu ${path.relative(SRC, caminho)} — o teste estaria medindo sem ela`);
        }
        return el;
    });
}

/** font-size resolvido em px (herança, em, % e rem incluídos). */
function tamanhoEmPx(el: Element): number {
    const valor = getComputedStyle(el).fontSize.trim();
    const doPai = () => (el.parentElement ? tamanhoEmPx(el.parentElement) : 16);
    if (valor === '' || valor === 'inherit') return doPai();
    if (valor === 'medium') return 16;
    const m = /^(\d*\.?\d+)(px|em|%|rem)$/.exec(valor);
    if (!m) throw new Error(`font-size que o teste não sabe resolver: "${valor}" em .${el.className}`);
    const n = Number(m[1]);
    if (m[2] === 'px') return n;
    if (m[2] === 'em') return n * doPai();
    if (m[2] === '%') return (n / 100) * doPai();
    return n * 16;
}

/** line-height resolvido em px (unitário ou px). */
function alturaDeLinhaEmPx(el: Element): number {
    const valor = getComputedStyle(el).lineHeight.trim();
    const fonte = tamanhoEmPx(el);
    if (/^\d*\.?\d+$/.test(valor)) return Number(valor) * fonte;
    const m = /^(\d*\.?\d+)px$/.exec(valor);
    if (m) return Number(m[1]);
    throw new Error(`line-height que o teste não sabe resolver: "${valor}" em .${el.className}`);
}

function px(valor: string): number {
    const m = /^(\d*\.?\d+)px$/.exec(valor.trim());
    if (!m) throw new Error(`esperava um valor em px, veio "${valor}"`);
    return Number(m[1]);
}

function montar(tela: string): void {
    document.body.innerHTML = TELAS[tela];
}

function elemento(seletor: string): Element {
    const el = document.querySelector(seletor);
    if (!el) throw new Error(`a marcação do teste não tem ${seletor}`);
    return el;
}

const ORDENS: Array<[string, string[]]> = [
    ['ordem alfabética', FOLHAS],
    ['ordem invertida', [...FOLHAS].reverse()],
];

describe.each(ORDENS)('piso de 10-foot nas telas de leitura (%s)', (_nome, ordem) => {
    beforeAll(() => carregarFolhas(ordem));
    afterAll(() => {
        for (const s of estilos) s.remove();
        estilos = [];
        document.body.innerHTML = '';
    });

    it.each(PISOS)('%s: %s tem pelo menos %ipx', (tela, seletor, piso) => {
        montar(tela);
        expect(tamanhoEmPx(elemento(seletor))).toBeGreaterThanOrEqual(piso);
    });

    // O título do pôster da Home tem duas linhas em altura fixa: uma linha só
    // cortava "Homem-Aranha: Sem Volta Para Casa" em duas palavras e
    // reticências, e sem a altura fixa os cards da fileira desalinhavam.
    it('home: o título do pôster quebra linha e a caixa comporta duas', () => {
        montar('home');
        const titulo = elemento('.home-page .content-card .card-title');
        const estilo = getComputedStyle(titulo);
        expect(estilo.whiteSpace).not.toBe('nowrap');
        const duasLinhas = 2 * alturaDeLinhaEmPx(titulo) + px(estilo.paddingTop) + px(estilo.paddingBottom);
        expect(px(estilo.height)).toBeGreaterThanOrEqual(duasLinhas);
    });


    // Nome do filme, da série e do canal: duas linhas em altura fixa, porque
    // useJanelaDaGrade mede o passo de UMA fileira e supõe todas iguais.
    it.each([
        ['filmes', '.movies-page .movie-title'],
        ['séries', '.series-page .series-title'],
    ])('%s: o nome do card tem duas linhas em altura fixa', (tela, seletor) => {
        montar(tela);
        const el = elemento(seletor);
        const estilo = getComputedStyle(el);
        expect(estilo.whiteSpace).not.toBe('nowrap');
        expect(estilo.getPropertyValue('-webkit-line-clamp')).toBe('2');
        expect(estilo.overflowWrap).toBe('break-word');
        const duasLinhas = 2 * alturaDeLinhaEmPx(el) + px(estilo.paddingTop) + px(estilo.paddingBottom);
        expect(px(estilo.height)).toBeGreaterThanOrEqual(duasLinhas);
    });

    it('tv ao vivo: o nome do canal cabe em duas linhas sem passar da altura do logo (fileiras iguais)', () => {
        montar('tv ao vivo');
        const el = elemento('.livetv-page .channel-name');
        expect(getComputedStyle(el).getPropertyValue('-webkit-line-clamp')).toBe('2');
        // o logo tem 48px: 2 linhas a 18px têm de caber nele, senão a fileira
        // de nomes longos fica mais alta que a de nomes curtos
        expect(2 * alturaDeLinhaEmPx(el)).toBeLessThanOrEqual(48);
    });

    // Os quatro botões da ficha (Assistir, Assistir Depois, coração, Trailer
    // com o rótulo longo da TV) têm de caber numa linha: com 920px o Trailer
    // caía para a de baixo.
    it('ficha: a ficha é larga o bastante para os botões numa linha', () => {
        montar('ficha');
        const ficha = getComputedStyle(elemento('.modal-container'));
        expect(px(ficha.maxWidth)).toBeGreaterThanOrEqual(1200);
    });

    // O X da ficha (absolute, 44px) entra 26px no miolo: título de uma linha
    // numa ficha larga passava por baixo dele.
    it('ficha: o título deixa o espaço do X', () => {
        montar('ficha');
        const titulo = getComputedStyle(elemento('.modal-content .modal-title'));
        expect(px(titulo.paddingRight)).toBeGreaterThanOrEqual(26);
    });

    // "Estatísticas do stream" encostava em "Desligadas": o valor precisa de
    // folga e o menu de largura para os dois.
    it('player: o valor do menu não encosta no nome e o menu tem largura', () => {
        montar('player');
        expect(px(getComputedStyle(elemento('.quality-bitrate')).marginLeft)).toBeGreaterThanOrEqual(16);
        expect(px(getComputedStyle(elemento('.quality-menu')).minWidth)).toBeGreaterThanOrEqual(320);
    });

    // A caixa corta no padding, não no conteúdo: sem o clamp a terceira linha
    // de um nome comprido aparece pela metade nos 10px de baixo.
    it('home: o título do pôster para na segunda linha', () => {
        montar('home');
        const estilo = getComputedStyle(elemento('.home-page .content-card .card-title'));
        expect(estilo.display).toBe('-webkit-box');
        expect(estilo.getPropertyValue('-webkit-box-orient')).toBe('vertical');
        expect(estilo.getPropertyValue('-webkit-line-clamp')).toBe('2');
    });

    // Com white-space normal a quebra só acontece entre palavras: uma palavra
    // mais larga que a linha (a 18px, num card de 180px úteis ou de 92px no
    // elenco) vaza e some no overflow:hidden em vez de descer de linha.
    it.each([
        ['home', '.home-page .content-card .card-title'],
        ['ficha', '.modal-content .saga-name'],
        ['ficha', '.modal-content .cast-name'],
        ['ficha', '.modal-content .cast-character'],
    ])('%s: palavra mais larga que a linha em %s quebra em vez de sumir', (tela, seletor) => {
        montar(tela);
        expect(getComputedStyle(elemento(seletor)).overflowWrap).toBe('break-word');
    });

    // A margem negativa da fileira existe só para devolver o padding que dá
    // espaço ao scale() do foco: se as duas não andam juntas, a fileira inteira
    // sai do alinhamento com o título da seção.
    it('home: a margem negativa da fileira devolve o padding', () => {
        montar('home');
        const fileira = getComputedStyle(elemento('.home-page .content-row'));
        expect(fileira.marginTop).toBe(`-${fileira.paddingTop}`);
        expect(fileira.marginLeft).toBe(`-${fileira.paddingLeft}`);
        expect(fileira.marginRight).toBe(`-${fileira.paddingRight}`);
    });

    // O número do Top 10 é posicionado a partir do FUNDO do card, e o fundo é
    // o título: se a caixa do título cresce e o número não sobe junto, o "1"
    // pousa em cima das primeiras letras do nome do filme.
    it('home: o número do Top 10 fica acima da linha do título', () => {
        montar('home');
        const rank = elemento('.home-page .top10-card .top10-rank');
        const titulo = getComputedStyle(elemento('.home-page .top10-card .card-title'));
        const topoDoTexto = px(titulo.marginBottom) + px(titulo.height) - px(titulo.paddingTop);
        expect(px(getComputedStyle(rank).bottom)).toBeGreaterThanOrEqual(topoDoTexto);
    });

    // Com o card maior, o scale() do foco cresce mais pra cada lado: a fileira
    // rola (overflow-x), então corta no padding — a borda de foco sumiria.
    it('home: o padding da fileira comporta o card focado crescido', () => {
        montar('home');
        const card = elemento('.home-page .content-card');
        card.classList.add('tv-focused');
        const c = getComputedStyle(card);
        const escala = /scale\((\d*\.?\d+)\)/.exec(c.transform);
        if (!escala) throw new Error(`o card focado não tem scale(): "${c.transform}"`);
        const poster = getComputedStyle(elemento('.home-page .content-card .card-image-poster'));
        const titulo = getComputedStyle(elemento('.home-page .content-card .card-title'));
        const altura = px(c.borderTopWidth) + px(poster.height) + px(titulo.marginTop) + px(titulo.height)
            + px(titulo.marginBottom) + px(c.borderBottomWidth);
        const cresce = (Number(escala[1]) - 1) / 2;
        const fileira = getComputedStyle(elemento('.home-page .content-row'));
        expect(px(fileira.paddingTop)).toBeGreaterThanOrEqual(altura * cresce);
        expect(px(fileira.paddingBottom)).toBeGreaterThanOrEqual(altura * cresce);
        expect(px(fileira.paddingLeft)).toBeGreaterThanOrEqual(px(c.width) * cresce);
    });

    // Título de 18px num card de 160 mostrava ~13 letras por linha.
    it('home: o título do pôster tem largura para 16 letras por linha', () => {
        montar('home');
        const c = getComputedStyle(elemento('.home-page .content-card'));
        const titulo = elemento('.home-page .content-card .card-title');
        const t = getComputedStyle(titulo);
        const util = px(c.width) - px(c.borderLeftWidth) - px(c.borderRightWidth)
            - px(t.paddingLeft) - px(t.paddingRight);
        expect(util / (LETRA_EM * tamanhoEmPx(titulo))).toBeGreaterThanOrEqual(16);
    });

    // O pôster acompanha a largura (4:5, como o 160x200 de antes): alargar o
    // card sem subir a altura achatava a capa.
    it('home: o pôster mantém a proporção 4:5 do card', () => {
        montar('home');
        const c = getComputedStyle(elemento('.home-page .content-card'));
        const largura = px(c.width) - px(c.borderLeftWidth) - px(c.borderRightWidth);
        const poster = getComputedStyle(elemento('.home-page .content-card .card-image-poster'));
        expect(largura / px(poster.height)).toBeCloseTo(0.8, 1);
    });

    // A grade tem 6 colunas iguais dentro do max-width: com 720px a célula
    // dava 110px e "Configurações" não cabia nem a 12px.
    it('home: cada célula do acesso rápido comporta o rótulo mais comprido', () => {
        montar('home');
        const grade = getComputedStyle(elemento('.home-page .quick-grid'));
        const colunas = /repeat\((\d+),/.exec(grade.gridTemplateColumns);
        if (!colunas) throw new Error(`grade do acesso rápido fora do molde: "${grade.gridTemplateColumns}"`);
        const n = Number(colunas[1]);
        // o jsdom não desdobra o atalho `gap` em column-gap
        const vao = px([grade.getPropertyValue('column-gap'), grade.getPropertyValue('gap')]
            .find(v => /px$/.test(v.trim())) ?? 'sem gap em px');
        const item = getComputedStyle(elemento('.home-page .quick-item'));
        const celula = (px(grade.maxWidth) - (n - 1) * vao) / n
            - px(item.paddingLeft) - px(item.paddingRight) - px(item.borderLeftWidth) - px(item.borderRightWidth);
        const rotulos = Array.from(document.querySelectorAll('.home-page .quick-label'));
        const maior = Math.max(...rotulos.map(r => (r.textContent ?? '').length * LETRA_EM * tamanhoEmPx(r)));
        expect(celula).toBeGreaterThanOrEqual(maior);
    });

    // `left: 50%` limita a caixa à metade direita da tela (960px): a 18px as
    // seis legendas passavam disso e a barra quebrava em duas linhas.
    it('minha lista: a barra de legendas não fica presa à metade da tela', () => {
        montar('minha lista');
        const barra = getComputedStyle(elemento('.mylist-page .mylist-hints'));
        expect(barra.left).toBe('50%');
        expect(barra.width).toBe('max-content');
        // max-content sozinho não tem teto: com a escala de texto em 125%/150%
        // a barra passaria da borda da tela.
        expect(barra.maxWidth).toMatch(/--ns-vw/);
    });

    // Nome da saga e do elenco são cortados por max-height: subir a fonte sem
    // subir o teto deixava uma linha e meia à mostra.
    it.each([
        ['.modal-content .saga-name'],
        ['.modal-content .cast-name'],
        ['.modal-content .cast-character'],
    ])('ficha: o teto de %s comporta duas linhas inteiras', (seletor) => {
        montar('ficha');
        const el = elemento(seletor);
        expect(px(getComputedStyle(el).maxHeight)).toBeGreaterThanOrEqual(2 * alturaDeLinhaEmPx(el) - 0.5);
    });
});

/**
 * Nenhuma regra das três folhas volta para 12–13px. O ícone ▶ dentro do
 * círculo de 26px do episódio é desenho, não texto — é a única exceção.
 */
describe('as folhas de leitura não têm texto abaixo de 14px', () => {
    const TRES = [
        path.join(SRC, 'pages', 'Home.css'),
        path.join(SRC, 'pages', 'MyList.css'),
        path.join(SRC, 'pages', 'Favorites.css'),
        path.join(SRC, 'components', 'ContentDetailModal.css'),
    ];
    const EXCECOES = new Set(['.episode-play-indicator']);

    it.each(TRES.map(f => [path.relative(SRC, f).replace(/\\/g, '/'), f]))('%s', (_nome, arquivo) => {
        const texto = readFileSync(arquivo, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
        const pequenos: string[] = [];
        for (const m of texto.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            const seletor = m[1].trim().replace(/\s+/g, ' ');
            if (EXCECOES.has(seletor)) continue;
            for (const d of m[2].matchAll(/font-size\s*:\s*(\d*\.?\d+)(px|em)/g)) {
                const n = Number(d[1]);
                if ((d[2] === 'px' && n < 14) || (d[2] === 'em' && n < 1)) {
                    pequenos.push(`${seletor} → ${d[1]}${d[2]}`);
                }
            }
        }
        expect(pequenos).toEqual([]);
    });
});
