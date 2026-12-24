// @vitest-environment jsdom
//
// 🔤 A barra A-Z pintava por cima da sexta coluna de Séries (T024).
//
// Mesmo defeito de Filmes: a barra é `position: fixed` no canto direito e a
// grade não reservava a faixa dela, então a coluna da direita (e o card
// focado, com o `scale` do foco) entrava debaixo das letras.
//
// Roda a página DE VERDADE com a folha REAL (Series.css) injetada. O jsdom não
// faz layout: a largura da barra sai do que a folha declara e a do card, da
// conta da grade numa TV 1080p, sempre pelo limite pessimista.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import type { Series as SeriesType, Category } from '../types';
import { Series } from './Series';

const LARGURA_DA_TELA = 1920;
/** O menu lateral: a margem vem do .app-content (App.css), não da página (item 72). */
const LARGURA_DO_MENU = 80;

function serie(id: number, nome: string): SeriesType {
    return {
        num: id, name: nome, series_id: id, cover: 'capa.jpg', plot: '', cast: '', director: '',
        genre: '', release_date: '2021-01-01', last_modified: '0', rating: '9', rating_5based: 4.5,
        backdrop_path: [], youtube_trailer: '', episode_run_time: '', category_id: '1', tmdb_id: '',
    };
}
// A barra só existe com 2+ letras iniciais diferentes
const catalogo = (letras: string[]) =>
    Array.from({ length: 48 }, (_, i) => serie(i + 1, `${letras[i % letras.length]}serie n${i + 1}`));
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Todas', parent_id: 0 } as Category];

beforeAll(() => {
    // O vitest não processa CSS: sem a folha real não há cascade para medir
    const elemento = document.createElement('style');
    elemento.textContent = readFileSync('src/pages/Series.css', 'utf8');
    document.head.appendChild(elemento);
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(api, 'getSeries').mockResolvedValue(catalogo(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']));
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
    localStorage.clear();
});

const cards = () => [...document.querySelectorAll('.series-card')];
const barra = () => document.querySelector('.alphabet-bar') as HTMLElement | null;
const rolagem = () => document.querySelector('.series-content') as HTMLElement;
const botaoOrdenar = () => document.querySelector('.toolbar-btn[title="Ordenar"]') as HTMLElement;

function px(el: Element, prop: string): number {
    const valor = parseFloat(getComputedStyle(el).getPropertyValue(prop));
    if (Number.isNaN(valor)) throw new Error(`${prop} de .${el.className.split(' ')[0]} não veio da folha — o teste não sabe medir`);
    return valor;
}

async function montar(ordenacao?: 'name') {
    if (ordenacao) localStorage.setItem('neostream_sort_series', ordenacao);
    const pagina = render(<Series />);
    await waitFor(() => {
        expect(cards().length).toBeGreaterThan(6);
        expect(document.querySelector('.series-card.tv-focused')).not.toBeNull();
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

/** Da borda direita da TELA até a do card FOCADO da última coluna, já com o scale do foco. */
function folgaDoCardFocado(): number {
    const conteudo = rolagem();
    const grade = document.querySelector('.series-grid')!;
    const focado = document.querySelector('.series-card.tv-focused');
    if (!focado) throw new Error('nenhum card focado — o teste não acha o scale do foco');

    // O CSS lê --ns-colunas-grade (catalogo.grade.test.tsx confere que é a mesma constante)
    const colunas = Number(grade.getAttribute('style')?.match(/--ns-colunas-grade:\s*(\d+)/)?.[1]);
    if (!colunas) throw new Error('a .series-grid perdeu a variável --ns-colunas-grade — revisar o teste');
    const escala = /scale\(([\d.]+)\)/.exec(getComputedStyle(focado).getPropertyValue('transform'));
    if (!escala) throw new Error('transform do card focado não é scale(...) — revisar o teste');

    const n = colunas;
    const gap = px(grade, 'gap');
    const reservaDireita = px(conteudo, 'padding-right');
    const larguraUtil = LARGURA_DA_TELA - LARGURA_DO_MENU
        - px(conteudo, 'padding-left') - reservaDireita;
    const larguraDoCard = (larguraUtil - gap * (n - 1)) / n;
    const crescimento = larguraDoCard * (Number(escala[1]) - 1) / 2;
    return reservaDireita - crescimento;
}

describe('Séries — a barra A-Z não cobre a última coluna (T024)', () => {
    it('ordenado por nome, a grade reserva a faixa da barra: nem o card focado entra debaixo dela', async () => {
        await montar('name');
        await waitFor(() => expect(barra(), 'a barra A-Z não apareceu na ordenação por nome').not.toBeNull());

        const faixa = faixaDaBarra();
        const folga = folgaDoCardFocado();
        expect(folga, `o card focado da última coluna vai até ${folga.toFixed(1)}px da borda e a barra começa a ${faixa.toFixed(1)}px — ela pinta por cima dele`)
            .toBeGreaterThanOrEqual(faixa);
    });

    it('as colunas não crescem além da fatia delas: com texto grande o título não empurra a grade por cima da reserva', async () => {
        await montar('name');
        const colunas = getComputedStyle(document.querySelector('.series-grid')!).getPropertyValue('grid-template-columns');
        // `1fr` puro tem mínimo = título inteiro (nowrap): a grade estoura a área e a reserva não vale
        expect(colunas).toMatch(/minmax\(0(px)?, ?1fr\)/);
    });

    it('sem a barra, a grade não perde largura', async () => {
        await montar();
        expect(barra(), 'ordenação padrão não mostra a barra A-Z').toBeNull();
        expect(px(rolagem(), 'padding-right')).toBe(px(rolagem(), 'padding-left'));
    });

    it('por nome mas com uma letra só, a barra não aparece e a grade também não reserva a faixa', async () => {
        vi.mocked(api.getSeries).mockResolvedValue(catalogo(['A']));
        await montar('name');
        expect(barra(), 'com uma inicial só não há barra A-Z').toBeNull();
        expect(px(rolagem(), 'padding-right')).toBe(px(rolagem(), 'padding-left'));
    });

    it('trocar a ordenação liga e desliga a reserva junto com a barra', async () => {
        await montar();
        const semBarra = px(rolagem(), 'padding-right');

        // padrão → recentes → nome: a barra aparece
        act(() => { fireEvent.click(botaoOrdenar()); });
        act(() => { fireEvent.click(botaoOrdenar()); });
        await waitFor(() => expect(barra()).not.toBeNull());
        expect(folgaDoCardFocado()).toBeGreaterThanOrEqual(faixaDaBarra());
        expect(px(rolagem(), 'padding-right')).toBeGreaterThan(semBarra);

        // nome → próxima: a barra some e a faixa volta pra grade
        act(() => { fireEvent.click(botaoOrdenar()); });
        await waitFor(() => expect(barra()).toBeNull());
        expect(px(rolagem(), 'padding-right')).toBe(semBarra);
    });
});
