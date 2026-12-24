// @vitest-environment jsdom
//
// Item 39 em Filmes e Séries: depois de escolher uma categoria no menu, a tela
// diz qual está aberta e quantos títulos ela tem, e o foco vai para o primeiro
// card. Sem card (categoria vazia) o foco fica no botão do menu, não some.
//
// A página roda DE VERDADE e tudo sai pelo controle; só a rede é dublê.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { installFakeStorage } from '../testing/fakeStorage';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import type { Category, Series as SeriesType, VODStream } from '../types';
import { Movies } from './Movies';
import { Series } from './Series';

const CATEGORIAS: Category[] = [
    { category_id: '1', category_name: 'Variedades', parent_id: 0 },
    { category_id: '2', category_name: 'Esportes', parent_id: 0 },
    { category_id: '3', category_name: 'Vazia', parent_id: 0 },
];
const NOMES = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Eco', 'Foxtrot', 'Golf', 'Hotel'];
// Os 7 primeiros em Variedades, os 2 últimos em Esportes
const categoriaDe = (i: number) => (i >= 6 ? '2' : '1');

const filme = (i: number) => ({
    num: i, name: NOMES[i], stream_type: 'movie', stream_id: i + 1, stream_icon: '', container_extension: 'mp4', custom_sid: '',
    direct_source: '', added: '0', category_id: categoriaDe(i), rating: '7', rating_5based: 3.5, backdrop_path: [],
    youtube_trailer: '', episode_run_time: '', cover: '', plot: '', cast: '',
}) as unknown as VODStream;
const serie = (i: number): SeriesType => ({
    num: i, name: NOMES[i], series_id: i + 1, cover: '', plot: '', cast: '', director: '', genre: '', release_date: '2021-01-01',
    last_modified: '0', rating: '7', rating_5based: 3.5, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
    category_id: categoriaDe(i), tmdb_id: '',
});

const TELAS = [
    { nome: 'Filmes', ui: () => <Movies />, card: '.movie-card', plural: 'filmes', prepara: () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(NOMES.map((_, i) => filme(i)));
        vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    } },
    { nome: 'Séries', ui: () => <Series />, card: '.series-card', plural: 'séries', prepara: () => {
        vi.spyOn(api, 'getSeries').mockResolvedValue(NOMES.map((_, i) => serie(i)));
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
    } },
];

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
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
});

afterEach(async () => {
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

describe.each(TELAS)('$nome: qual categoria está aberta (item 39)', (t) => {
    const anel = () => document.querySelector(`${t.card}.tv-focused`)?.textContent ?? null;
    const titulo = () => document.querySelector('.categoria-titulo')?.textContent ?? null;

    async function montar() {
        t.prepara();
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
                {t.ui()}
            </FocusContext.Provider>,
        );
        await waitFor(() => expect(anel()).toContain('Alfa'));
    }

    // todos, Variedades, Esportes, Vazia
    async function escolherCategoria(descidas: number) {
        await tecla('ArrowUp');
        await tecla('ArrowRight');
        await tecla('Enter');
        await waitFor(() => expect(document.querySelector('.category-panel.open')).not.toBeNull());
        for (let i = 0; i < descidas; i++) await tecla('ArrowDown');
        await tecla('Enter');
        await waitFor(() => expect(document.querySelector('.category-panel')).toBeNull(), { timeout: 3000 });
    }

    it('o título diz a categoria e quantos títulos ela tem, e o foco vai para o primeiro card', async () => {
        await montar();
        expect(titulo(), 'em Todos não há título').toBeNull();

        await escolherCategoria(2); // Esportes: Golf e Hotel
        expect(titulo()).toBe(`Esportes · 2 ${t.plural}`);
        expect(anel()).toContain('Golf');
    });

    it('o foco que estava lá embaixo na grade volta ao primeiro card da categoria nova', async () => {
        await montar();
        for (let i = 0; i < 2; i++) await tecla('ArrowRight');
        expect(anel()).toContain('Charlie');
        await escolherCategoria(2);
        expect(anel()).toContain('Golf');
        // o D-pad da página voltou a mover o anel
        await tecla('ArrowRight');
        expect(anel()).toContain('Hotel');
    });

    it('categoria sem título: o título aparece e o foco fica no botão do menu, não some', async () => {
        await montar();
        await escolherCategoria(3); // Vazia
        expect(titulo()).toBe(`Vazia · 0 ${t.plural}`);
        expect(anel()).toBeNull();
        expect(document.querySelector('.category-toggle-btn.tv-focused')).not.toBeNull();
    });
});
