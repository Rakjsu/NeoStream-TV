// @vitest-environment jsdom
//
// A grade de capas de Filmes e de Séries é uma só (item 88): as colunas vêm de
// UMA constante (o CSS lê --ns-colunas-grade) e as setas, o CH± e a rolagem
// usam as mesmas regras. As duas páginas rodam de verdade, pelo controle.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { api } from '../services/api';
import { installFakeStorage } from '../testing/fakeStorage';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import { COLUNAS_DOS_POSTERES, setaNaGrade, paginaDaGrade } from '../components/catalogo/gradeDoCatalogo';
import type { Category, Series as SeriesType, VODStream } from '../types';
import { Movies } from './Movies';
import { Series } from './Series';

const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }];
const TOTAL = 40;
const nome = (i: number) => `${String.fromCharCode(65 + (i % 26))}itulo ${i}`;
const filme = (i: number) => ({
    num: i, name: nome(i), stream_type: 'movie', stream_id: i + 1, stream_icon: '', container_extension: 'mp4', custom_sid: '',
    direct_source: '', added: '0', category_id: '1', rating: '7', rating_5based: 3.5, backdrop_path: [],
    youtube_trailer: '', episode_run_time: '', cover: '', plot: '', cast: '',
}) as unknown as VODStream;
const serie = (i: number): SeriesType => ({
    num: i, name: nome(i), series_id: i + 1, cover: '', plot: '', cast: '', director: '', genre: '', release_date: '2021-01-01',
    last_modified: '0', rating: '7', rating_5based: 3.5, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
    category_id: '1', tmdb_id: '',
});
const lista = <T,>(f: (i: number) => T) => Array.from({ length: TOTAL }, (_, i) => f(i));

const TELAS = [
    { nome: 'Filmes', ui: () => <Movies />, grade: '.movies-grid', card: '.movie-card', titulo: '.movie-title', css: 'Movies.css', prepara: () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(lista(filme));
        vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    } },
    { nome: 'Séries', ui: () => <Series />, grade: '.series-grid', card: '.series-card', titulo: '.series-title', css: 'Series.css', prepara: () => {
        vi.spyOn(api, 'getSeries').mockResolvedValue(lista(serie));
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
    } },
];

describe('setaNaGrade e paginaDaGrade', () => {
    const C = COLUNAS_DOS_POSTERES;
    const total = 3 * C + 2; // 3 fileiras cheias + 2
    const foco = (r: ReturnType<typeof setaNaGrade>, de: number) => (r.tipo === 'foco' ? r.mover(de) : r.tipo);

    it('↑ na 1ª fileira sai para o cabeçalho; nas outras sobe uma fileira', () => {
        expect(foco(setaNaGrade('up', C - 1, C - 1, total, false), C - 1)).toBe('cabecalho');
        expect(foco(setaNaGrade('up', C + 2, C + 2, total, false), C + 2)).toBe(2);
    });
    it('↓ desce uma fileira e para no último', () => {
        expect(foco(setaNaGrade('down', 1, 1, total, false), 1)).toBe(C + 1);
        expect(foco(setaNaGrade('down', total - 2, total - 2, total, false), total - 2)).toBe(total - 1);
    });
    it('← na 1ª coluna vai para o menu lateral; nas outras anda um', () => {
        expect(foco(setaNaGrade('left', C, C, total, false), C)).toBe('sidebar');
        expect(foco(setaNaGrade('left', C + 1, C + 1, total, false), C + 1)).toBe(C);
    });
    it('→ na última coluna (ou no último item) entra na barra A-Z, se ela existe', () => {
        expect(foco(setaNaGrade('right', C - 1, C - 1, total, true), C - 1)).toBe('barra');
        expect(foco(setaNaGrade('right', C - 1, C - 1, total, false), C - 1)).toBe(C);
        expect(foco(setaNaGrade('right', total - 1, total - 1, total, true), total - 1)).toBe('barra');
        expect(foco(setaNaGrade('right', total - 1, total - 1, total, false), total - 1)).toBe(total - 1);
    });
    it('CH± pula 3 fileiras e para nas pontas', () => {
        expect(paginaDaGrade('down', 0, 100)).toBe(3 * C);
        expect(paginaDaGrade('down', 98, 100)).toBe(99);
        expect(paginaDaGrade('up', 5 * C, 100)).toBe(2 * C);
        expect(paginaDaGrade('up', 2, 100)).toBe(0);
    });
});

let setFocusZone: ReturnType<typeof vi.fn<(zone: FocusZone) => void>>;

async function tecla(key: string) {
    await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await Promise.resolve();
    });
}

beforeEach(() => {
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
    installFakeStorage();
    sessionStorage.clear();
    setFocusZone = vi.fn<(zone: FocusZone) => void>();
});
afterEach(async () => {
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

describe.each(TELAS)('$nome: a grade de capas', (t) => {
    const anel = () => document.querySelector(`${t.card}.tv-focused ${t.titulo}`)?.textContent ?? null;

    async function montar() {
        t.prepara();
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
                {t.ui()}
            </FocusContext.Provider>,
        );
        await waitFor(() => expect(anel()).toBe(nome(0)));
    }

    it('as colunas do CSS vêm da constante que a página põe na grade', async () => {
        await montar();
        const grade = document.querySelector(t.grade) as HTMLElement;
        expect(grade.style.getPropertyValue('--ns-colunas-grade')).toBe(String(COLUNAS_DOS_POSTERES));
        const css = readFileSync(join(process.cwd(), 'src', 'pages', t.css), 'utf8');
        const regra = new RegExp(`\\n${t.grade.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
        expect(regra).toMatch(/repeat\(var\(--ns-colunas-grade\),\s*minmax\(0,\s*1fr\)\)/);
    });

    it('↓ desce uma fileira, → anda um, ← volta, ↑ sobe e da 1ª fileira sai pro cabeçalho', async () => {
        await montar();
        await tecla('ArrowDown');
        expect(anel()).toBe(nome(COLUNAS_DOS_POSTERES));
        await tecla('ArrowRight');
        expect(anel()).toBe(nome(COLUNAS_DOS_POSTERES + 1));
        await tecla('ArrowLeft');
        expect(anel()).toBe(nome(COLUNAS_DOS_POSTERES));
        await tecla('ArrowUp');
        expect(anel()).toBe(nome(0));
        await tecla('ArrowUp');
        expect(anel()).toBeNull();
        expect(setFocusZone).not.toHaveBeenCalled();
    });

    it('← na 1ª coluna vai para o menu lateral', async () => {
        await montar();
        await tecla('ArrowLeft');
        expect(setFocusZone).toHaveBeenCalledWith('sidebar');
    });

    it('CH− desce 3 fileiras, CH+ sobe, e nas pontas para', async () => {
        await montar();
        const pagina = 3 * COLUNAS_DOS_POSTERES;
        await tecla('ChannelDown');
        expect(anel()).toBe(nome(pagina));
        await tecla('ChannelDown');
        await tecla('ChannelDown');
        expect(anel()).toBe(nome(TOTAL - 1));
        await tecla('ChannelUp');
        expect(anel()).toBe(nome(TOTAL - 1 - pagina));
        for (let i = 0; i < 3; i++) await tecla('ChannelUp');
        expect(anel()).toBe(nome(0));
    });

    it('→ na última coluna da fileira entra na barra A-Z (ordenando por nome)', async () => {
        await montar();
        // ↑ cabeçalho, →... até "Ordenar", OK cicla até o modo Nome
        await tecla('ArrowUp');
        await tecla('ArrowRight');
        await tecla('ArrowRight');
        for (let i = 0; i < 4 && !document.querySelector('.alphabet-bar'); i++) await tecla('Enter');
        await waitFor(() => expect(document.querySelector('.alphabet-bar')).not.toBeNull());
        await tecla('ArrowDown');
        for (let i = 0; i < COLUNAS_DOS_POSTERES - 1; i++) await tecla('ArrowRight');
        await tecla('ArrowRight');
        expect(document.querySelector('.alphabet-letter.tv-focused')).not.toBeNull();
        expect(document.querySelector(`${t.card}.tv-focused`)).toBeNull();
        await tecla('ArrowLeft');
        expect(document.querySelector(`${t.card}.tv-focused`)).not.toBeNull();
    });
});

describe('seta com a lista ainda carregando', () => {
    it('total 0: ↓, → e CH− param no primeiro card em vez de deixar o foco em -1', () => {
        for (const direcao of ['down', 'right'] as const) {
            const seta = setaNaGrade(direcao, 0, 0, 0, false);
            expect(seta.tipo).toBe('foco');
            expect(seta.tipo === 'foco' && seta.mover(0)).toBe(0);
        }
        expect(paginaDaGrade('down', 0, 0)).toBe(0);
    });
});
