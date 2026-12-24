// @vitest-environment jsdom
//
// 🔤 A barra A-Z pintava por cima da sexta coluna de Filmes (T024).
//
// A barra é `position: fixed` no canto direito da tela e a grade não
// reservava a faixa dela: com a ordenação por nome, a coluna da direita ficava
// com a borda (e o selo ⭐ da nota) atrás das letras — e o card focado, com o
// `scale` do foco, entrava ainda mais debaixo. De longe isso lê como card com
// defeito de renderização, não como "há uma barra por cima".
//
// Aqui roda a página DE VERDADE com a folha REAL (Movies.css) injetada. O jsdom
// não faz layout, então a largura da barra sai do que a folha declara (padding
// da barra + padding da letra + 1em de glifo, o teto de uma maiúscula) e a do
// card, da conta da grade numa TV 1080p. As contas usam SEMPRE o limite
// pessimista: o que sobra de folga no navegador é a favor.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { catalogSort } from '../services/catalogExtras';
import { installFakeStorage } from '../testing/fakeStorage';
import type { VODStream, Category } from '../types';
import { Movies } from './Movies';

/** TV Tizen em 1080p: a largura em que a barra e a grade dividem a tela. */
const LARGURA_DA_TELA = 1920;
/** O menu lateral: a margem vem do .app-content (App.css), não da página (item 72). */
const LARGURA_DO_MENU = 80;

const VARIAS_LETRAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function filme(id: number, letras: string[]): VODStream {
    // A barra só existe com 2+ letras iniciais diferentes.
    // "n" antes do número: "Filme 1080" viraria tag de qualidade (vodVariants).
    const letra = letras[id % letras.length];
    return {
        num: id, name: `${letra}lfa n${id}`, stream_type: 'movie', stream_id: id,
        stream_icon: '', container_extension: 'mp4',
        custom_sid: '', direct_source: '', added: '0', category_id: '1',
        rating: '7.5', rating_5based: 3.75, backdrop_path: [], youtube_trailer: '',
        episode_run_time: '', cover: '', plot: '', cast: '',
    } as unknown as VODStream;
}
const catalogo = (letras: string[]) => Array.from({ length: 48 }, (_, i) => filme(i + 1, letras));
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Todos', parent_id: 0 } as Category];

beforeAll(() => {
    // O vitest não processa CSS (o `import './Movies.css'` vira módulo vazio):
    // sem a folha real não há cascade para medir.
    const elemento = document.createElement('style');
    elemento.textContent = readFileSync('src/pages/Movies.css', 'utf8');
    document.head.appendChild(elemento);
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

beforeEach(() => {
    installFakeStorage();
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(catalogo(VARIAS_LETRAS));
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
});
afterEach(async () => {
    cleanup();
    // A carga que ficou pendente termina aqui, não no teste seguinte (PR #92)
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

// ---- ajudantes ----------------------------------------------------------
const cards = () => [...document.querySelectorAll('.movie-card')];
const barra = () => document.querySelector('.alphabet-bar') as HTMLElement | null;
const rolagem = () => document.querySelector('.movies-content') as HTMLElement;
const botaoOrdenar = () => document.querySelector('.toolbar-btn[title="Ordenar"]') as HTMLElement;

/** px de uma propriedade computada; falha ALTO se a folha não a declarar. */
function px(el: Element, prop: string): number {
    const valor = parseFloat(getComputedStyle(el).getPropertyValue(prop));
    if (Number.isNaN(valor)) throw new Error(`${prop} de .${el.className.split(' ')[0]} não veio da folha — o teste não sabe medir`);
    return valor;
}

async function montar() {
    const pagina = render(<Movies />);
    // Espera a CONDIÇÃO: a grade na tela e o foco já num card
    await waitFor(() => {
        expect(cards().length).toBeGreaterThan(6);
        expect(document.querySelector('.movie-card.tv-focused')).not.toBeNull();
    });
    return pagina;
}

/** Da borda direita da TELA até a borda esquerda da barra. */
function faixaDaBarra(): number {
    const b = barra()!;
    const letra = b.querySelector('.alphabet-letter')!;
    return px(b, 'right')
        + px(b, 'padding-left') + px(b, 'padding-right')
        + px(letra, 'padding-left') + px(letra, 'padding-right')
        + px(letra, 'font-size'); // glifo: 1em é o teto de uma maiúscula
}

/**
 * Da borda direita da TELA até a borda direita do card FOCADO da última
 * coluna (já com o `scale` do foco). Ignora a barra de rolagem da grade, que
 * só empurraria o card mais pra esquerda — o limite pessimista.
 */
function folgaDoCardFocado(): number {
    const conteudo = rolagem();
    const grade = document.querySelector('.movies-grid')!;
    const focado = document.querySelector('.movie-card.tv-focused');
    if (!focado) throw new Error('nenhum card focado — o teste não acha o scale do foco');

    // O CSS lê --ns-colunas-grade (catalogo.grade.test.tsx confere que é a mesma constante)
    const colunas = Number(grade.getAttribute('style')?.match(/--ns-colunas-grade:\s*(\d+)/)?.[1]);
    if (!colunas) throw new Error('a .movies-grid perdeu a variável --ns-colunas-grade — revisar o teste');
    const escala = /scale\(([\d.]+)\)/.exec(getComputedStyle(focado).getPropertyValue('transform'));
    if (!escala) throw new Error('transform do card focado não é scale(...) — revisar o teste');

    const n = colunas;
    // O jsdom não desdobra o atalho `gap` (column-gap fica "normal"): lê o
    // atalho que a folha declarou — o 1º valor vale pras colunas quando é um só
    const gap = px(grade, 'gap');
    const reservaDireita = px(conteudo, 'padding-right');
    const larguraUtil = LARGURA_DA_TELA - LARGURA_DO_MENU
        - px(conteudo, 'padding-left') - reservaDireita;
    const larguraDoCard = (larguraUtil - gap * (n - 1)) / n;
    const crescimento = larguraDoCard * (Number(escala[1]) - 1) / 2;
    return reservaDireita - crescimento;
}

describe('Filmes — a barra A-Z não cobre a última coluna (T024)', () => {
    it('ordenado por nome, a grade reserva a faixa da barra: nem o card focado entra debaixo dela', async () => {
        catalogSort.set('movies', 'name');
        await montar();
        await waitFor(() => expect(barra(), 'a barra A-Z não apareceu na ordenação por nome').not.toBeNull());

        const faixa = faixaDaBarra();
        const folga = folgaDoCardFocado();
        expect(folga, `o card focado da última coluna vai até ${folga.toFixed(1)}px da borda e a barra começa a ${faixa.toFixed(1)}px — ela pinta por cima dele`)
            .toBeGreaterThanOrEqual(faixa);
    });

    it('as colunas não crescem além da fatia delas: com texto grande o título não empurra a grade por cima da reserva', async () => {
        catalogSort.set('movies', 'name');
        await montar();
        const colunas = getComputedStyle(document.querySelector('.movies-grid')!).getPropertyValue('grid-template-columns');
        // `1fr` puro tem mínimo = título inteiro (nowrap): a grade estoura a área e a reserva não vale
        expect(colunas).toMatch(/minmax\(0(px)?, ?1fr\)/);
    });

    it('sem a barra, a grade não perde largura: a reserva só existe enquanto a barra existe', async () => {
        await montar();
        expect(barra(), 'ordenação padrão não mostra a barra A-Z').toBeNull();
        const conteudo = rolagem();
        expect(px(conteudo, 'padding-right'), 'sem barra, a margem direita é a mesma da esquerda')
            .toBe(px(conteudo, 'padding-left'));
    });

    it('por nome mas com uma letra só, a barra não aparece — e a grade também não reserva a faixa', async () => {
        vi.mocked(api.getVODStreams).mockResolvedValue(catalogo(['A']));
        catalogSort.set('movies', 'name');
        await montar();
        expect(barra(), 'com uma inicial só não há barra A-Z').toBeNull();
        const conteudo = rolagem();
        expect(px(conteudo, 'padding-right'), 'sem barra, a margem direita é a mesma da esquerda')
            .toBe(px(conteudo, 'padding-left'));
    });

    it('trocar a ordenação liga e desliga a reserva junto com a barra', async () => {
        await montar();
        const conteudo = rolagem();
        const semBarra = px(conteudo, 'padding-right');

        // padrão → recentes → nome: a barra aparece
        act(() => { fireEvent.click(botaoOrdenar()); });
        act(() => { fireEvent.click(botaoOrdenar()); });
        await waitFor(() => expect(barra()).not.toBeNull());
        expect(folgaDoCardFocado()).toBeGreaterThanOrEqual(faixaDaBarra());
        expect(px(rolagem(), 'padding-right')).toBeGreaterThan(semBarra);

        // nome → nota: a barra some e a faixa volta pra grade
        act(() => { fireEvent.click(botaoOrdenar()); });
        await waitFor(() => expect(barra()).toBeNull());
        expect(px(rolagem(), 'padding-right')).toBe(semBarra);
    });
});

// Execução: npx vitest run src/pages/Movies.barraAZ.test.tsx
