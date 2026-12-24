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
import { catalogSort } from '../services/catalogExtras';
import { writeCatalog, trimCategory, trimVod, trimSeries } from '../services/catalogCache';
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
    { nome: 'Filmes', ui: () => <Movies />, card: '.movie-card', plural: 'filmes', tipo: 'movies' as const, prepara: () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(NOMES.map((_, i) => filme(i)));
        vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    } },
    { nome: 'Séries', ui: () => <Series />, card: '.series-card', plural: 'séries', tipo: 'series' as const, prepara: () => {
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

    // Todos os elementos com anel na tela: o foco nunca pode sumir
    const focados = () => [...document.querySelectorAll('.tv-focused')].map(el => el.className);

    it('com uma letra da barra A-Z ligada, a categoria sem aquela letra abre cheia e o foco vai ao primeiro card', async () => {
        catalogSort.set(t.tipo, 'name');
        await montar();
        // barra A-Z: → na última coluna entra; OK na letra A deixa só 'Alfa'
        for (let i = 0; i < 7; i++) await tecla('ArrowRight');
        await tecla('Enter');
        await waitFor(() => expect(document.querySelectorAll(t.card).length).toBe(1));
        await escolherCategoria(2); // Esportes: Golf e Hotel, nenhum com A
        expect(titulo()).toBe(`Esportes · 2 ${t.plural}`);
        expect(anel()).toContain('Golf');
    });

    it('categoria vazia: ↓ e Voltar nunca deixam a tela sem foco', async () => {
        await montar();
        await escolherCategoria(3); // Vazia
        await tecla('ArrowDown');
        expect(focados().length, 'depois do ↓').toBeGreaterThan(0);
        expect(document.querySelector('.category-toggle-btn.tv-focused')).not.toBeNull();
        await tecla('Backspace');
        expect(focados().length, 'depois do Voltar').toBeGreaterThan(0);
        // o Voltar limpou a categoria (em vez de só trocar o foco para a grade vazia)
        expect(titulo()).toBeNull();
    });

    // Lista guardada na tela e a de hoje retida na rede; ao soltar, o id '2' vira '20'.
    async function montarComListaGuardada() {
        const cats = (id: string): Category[] => [CATEGORIAS[0], { ...CATEGORIAS[1], category_id: id }, CATEGORIAS[2]];
        const antigos = NOMES.map((_, i) => t.tipo === 'movies' ? filme(i) : serie(i));
        if (t.tipo === 'movies') {
            writeCatalog('vod', antigos as VODStream[], trimVod);
            writeCatalog('vod-cats', cats('2'), trimCategory);
        } else {
            writeCatalog('series', antigos as SeriesType[], trimSeries);
            writeCatalog('series-cats', cats('2'), trimCategory);
        }
        let chegou!: (lista: never[]) => void;
        const adiada = new Promise<never[]>(resolve => { chegou = resolve; });
        const hoje = antigos.map(x => ({ ...x, category_id: x.category_id === '2' ? '20' : x.category_id }));
        if (t.tipo === 'movies') {
            vi.spyOn(api, 'getVODStreams').mockReturnValue(adiada as never);
            vi.spyOn(api, 'getVodCategories').mockResolvedValue(cats('20'));
        } else {
            vi.spyOn(api, 'getSeries').mockReturnValue(adiada as never);
            vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(cats('20'));
        }
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
                {t.ui()}
            </FocusContext.Provider>,
        );
        await waitFor(() => expect(anel()).toContain('Alfa'));
        return () => act(async () => { chegou(hoje as never[]); await Promise.resolve(); });
    }

    it('lista guardada: a categoria some da lista de hoje e o foco não se perde (volta para Todos)', async () => {
        const soltar = await montarComListaGuardada();
        await escolherCategoria(2); // Esportes, pela lista guardada
        expect(anel()).toContain('Golf');

        await soltar();
        await waitFor(() => expect(titulo()).toBeNull());
        expect(document.querySelectorAll(t.card).length).toBe(8);
        expect(focados().length).toBeGreaterThan(0);
    });

    it('lista guardada: o botão da barra que tinha o foco continua com ele quando a categoria some', async () => {
        const soltar = await montarComListaGuardada();
        await escolherCategoria(2);
        await tecla('ArrowUp');
        await tecla('ArrowRight');
        await tecla('ArrowRight');
        const antes = document.querySelector('.tv-focused')?.textContent;
        expect(document.querySelector(t.card + '.tv-focused'), 'o anel saiu da grade').toBeNull();
        await soltar();
        await waitFor(() => expect(titulo()).toBeNull());
        expect(document.querySelector('.tv-focused')?.textContent).toBe(antes);
    });

    it('lista guardada: com a ficha aberta quando a categoria some, a ficha segue e o controle responde depois', async () => {
        const soltar = await montarComListaGuardada();
        await escolherCategoria(2);
        await tecla('Enter'); // abre a ficha de 'Golf'
        await waitFor(() => expect(document.querySelector('.modal-backdrop')).not.toBeNull());
        await soltar();
        // a ficha não pode ter sido derrubada sem o Voltar
        expect(document.querySelector('.modal-backdrop')).not.toBeNull();
        await tecla('Escape');
        await waitFor(() => expect(document.querySelector('.modal-backdrop')).toBeNull());
        await waitFor(() => expect(titulo()).toBeNull());
        expect(anel()).toContain('Alfa');
        await tecla('ArrowRight');
        expect(anel()).toContain('Bravo');
    });
});
