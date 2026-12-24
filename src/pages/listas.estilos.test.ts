// @vitest-environment jsdom
//
// Favoritos e Minha Lista parecem de apps diferentes (itens 72 e 75).
//
// O app inteiro é UM CSS: classe solta (`.tab`, `.title-icon`, `.card-title`…)
// declarada em duas folhas de página vale para as duas, e a que entra DEPOIS no
// bundle ganha. Favoritos saía com a aba ativa e a caixa do coração verde-água
// da Minha Lista, e a Minha Lista perdia a legenda atrás dos cards (o
// `.cards-grid` solto de Favoritos tinha z-index 10 e a legenda, nenhum).
// Os testes medem o que a TV pinta (cascata do jsdom, nas duas ordens das
// folhas) e vigiam a causa: nenhuma classe solta nas folhas das duas telas.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAVORITOS_CSS = path.join(SRC, 'pages', 'Favorites.css');
const MINHA_LISTA_CSS = path.join(SRC, 'pages', 'MyList.css');

function folhasDeEstilo(dir: string): string[] {
    return readdirSync(dir).flatMap(nome => {
        const completo = path.join(dir, nome);
        if (statSync(completo).isDirectory()) return folhasDeEstilo(completo);
        return nome.endsWith('.css') ? [completo] : [];
    }).sort();
}
const FOLHAS = folhasDeEstilo(SRC);

describe('nenhuma classe solta nas folhas de Favoritos e da Minha Lista', () => {
    it.each([['Favorites.css', FAVORITOS_CSS], ['MyList.css', MINHA_LISTA_CSS]])('%s', (_nome, arquivo) => {
        const texto = readFileSync(arquivo, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
        const soltos: string[] = [];
        for (const m of texto.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
            const lista = m[1].trim();
            if (lista.startsWith('@')) continue;
            for (const seletor of lista.split(',').map(x => x.trim().replace(/\s+/g, ' '))) {
                if (/^(from|to|\d+%)$/.test(seletor)) continue; // passo de @keyframes
                // Só vale o que começa na classe PRÓPRIA da tela (.mylist-* / .favorites-*)
                if (!/^\.(mylist|favorites)-/.test(seletor)) soltos.push(seletor);
            }
        }
        expect(soltos).toEqual([]);
    });

    it('Favorites.css não repete os 80px de margem que o App.css já dá', () => {
        const texto = readFileSync(FAVORITOS_CSS, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
        const pagina = /\.favorites-page\s*\{([^}]*)\}/.exec(texto)?.[1] ?? '';
        expect(pagina).not.toMatch(/margin-left/);
    });
});

const FAVORITOS = `
<div class="favorites-page">
  <div class="card-title">Título</div>
  <header class="favorites-header">
    <div class="header-title"><div class="title-icon">♥</div><div><h1>Meus Favoritos</h1></div></div>
  </header>
  <div class="tabs-container"><button class="tab active"><span>Todos</span></button></div>
</div>`;

const MINHA_LISTA = `
<div class="mylist-page">
  <div class="mylist-header"><div class="header-title"><div class="title-icon">📑</div></div></div>
  <div class="tabs-container"><button class="tab active"><span>Todos</span></button></div>
  <div class="cards-grid"><div class="card"></div></div>
  <div class="mylist-hints"><span>OK</span></div>
  <div class="card-overlay"><button class="play-btn">▶️</button></div>
  <div class="mylist-aviso">Crie uma lista primeiro.</div>
  <div class="modal-actions"><button class="action-btn play-btn">Assistir Filme</button></div>
  <div class="card-title">Título</div>
</div>`;

let estilos: HTMLStyleElement[] = [];
function carregar(ordem: string[]): void {
    for (const s of estilos) s.remove();
    estilos = ordem.map(caminho => {
        const el = document.createElement('style');
        el.textContent = readFileSync(caminho, 'utf-8');
        document.head.appendChild(el);
        return el;
    });
}
const el = (seletor: string) => {
    const e = document.querySelector(seletor);
    if (!e) throw new Error(`a marcação do teste não tem ${seletor}`);
    return getComputedStyle(e);
};

describe.each([
    ['ordem alfabética', FOLHAS],
    ['ordem invertida', [...FOLHAS].reverse()],
])('uma tela não pinta a outra (%s)', (_nome, ordem) => {
    beforeAll(() => carregar(ordem));
    afterAll(() => { for (const s of estilos) s.remove(); estilos = []; document.body.innerHTML = ''; });

    it('Favoritos: coração solto de 42px e aba ativa vermelha, não a caixa verde-água da Minha Lista', () => {
        document.body.innerHTML = FAVORITOS;
        const icone = el('.favorites-page .title-icon');
        expect(icone.fontSize).toBe('42px');
        expect(icone.width).toBe('auto');
        const aba = el('.favorites-page .tab.active');
        expect(aba.borderTopColor).toContain('239, 68, 68');
        expect(aba.borderTopColor).not.toContain('20, 184, 166');
    });

    it('Minha Lista: caixa de 56px e aba ativa verde-água, como sempre', () => {
        document.body.innerHTML = MINHA_LISTA;
        expect(el('.mylist-page .title-icon').width).toBe('56px');
        expect(el('.mylist-page .tab.active').borderTopColor).toContain('20, 184, 166');
    });

    it('Minha Lista: a legenda fica acima dos cards (que sobem a z-index 10) e o fundo não deixa o nome vazar', () => {
        document.body.innerHTML = MINHA_LISTA;
        const legenda = el('.mylist-page .mylist-hints');
        expect(Number(legenda.zIndex)).toBeGreaterThan(Number(el('.mylist-page .cards-grid').zIndex || 10));
        // Chromium 69 não tem backdrop-filter: com 70% de preto o card aparecia por trás
        const alfa = Number(/rgba\(0, 0, 0, ([\d.]+)\)/.exec(legenda.backgroundColor)?.[1]);
        expect(alfa).toBeGreaterThanOrEqual(0.9);
    });

    // O `.play-btn` solto da ficha (flex: 1, min-width: 200px) esticava o ▶ do card
    it('Minha Lista: o ▶ do card não herda o botão grande da ficha', () => {
        document.body.innerHTML = MINHA_LISTA;
        const botao = el('.mylist-page .play-btn');
        expect(botao.minWidth).toBe('0px');
        expect(botao.width).toBe('56px');
    });

    // A ficha (ContentDetailModal) é montada DENTRO da página: o botão principal
    // dela também é `.play-btn` e virava um círculo de 56px com o texto vazando
    it('Minha Lista: o botão "Assistir" da ficha segue grande, não vira o círculo do card', () => {
        document.body.innerHTML = MINHA_LISTA;
        const botao = el('.mylist-page .modal-actions .play-btn');
        expect(botao.minWidth).toBe('200px');
        expect(botao.width).not.toBe('56px');
    });

    // A página rola com o foco: um aviso no topo ficava fora da tela da 2ª fileira em diante
    it('Minha Lista: o aviso da tecla amarela fica fixo na tela, fora do fluxo', () => {
        document.body.innerHTML = MINHA_LISTA;
        const aviso = el('.mylist-page .mylist-aviso');
        expect(aviso.position).toBe('fixed');
        expect(Number(aviso.zIndex)).toBeGreaterThan(20);
    });

    // O `.card-title { padding: 10px }` solto da Home entrava nos cards das duas telas
    it.each([['Minha Lista', MINHA_LISTA, '.mylist-page .card-title'], ['Favoritos', FAVORITOS, '.favorites-page .card-title']])(
        '%s: o nome do card não ganha o padding da Home', (_t, html, seletor) => {
            document.body.innerHTML = html;
            expect(el(seletor).paddingLeft).toBe('0px');
        });

    // O `.card-title` das listas tinha peso próprio (negrito) e entrava no nome
    // do card da Home; a Home declara o peso 600 no seletor escopado dela
    it('Home: o nome do card tem peso 600, não o das listas', () => {
        document.body.innerHTML = '<div class="home-page"><div class="card-title">Título</div></div>';
        expect(el('.home-page .card-title').fontWeight).toBe('600');
    });
});
