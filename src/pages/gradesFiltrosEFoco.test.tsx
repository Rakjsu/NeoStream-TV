// @vitest-environment jsdom
//
// 🎞️ Filmes e Séries: barra A-Z alcançável, foco que não pula, CH± por nome,
// carregamento com palavra, margem do menu e cabeçalho que não cobre capa.
//
// Roda as páginas DE VERDADE (hook de teclas incluído), com a folha real
// injetada onde o item é de CSS, e as teclas saem como a TV manda.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { writeCatalog, trimCategory } from '../services/catalogCache';
import { catalogSort } from '../services/catalogExtras';
import type { VODStream, Series as SeriesType, Category } from '../types';
import { Movies } from './Movies';
import { Series } from './Series';

function filme(id: number, nome: string): VODStream {
    return {
        num: id, name: nome, stream_type: 'movie', stream_id: id, stream_icon: 'capa.jpg',
        container_extension: 'mp4', custom_sid: '', direct_source: '', added: '0', category_id: '1',
        rating: '7', rating_5based: 3.5, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
        cover: '', plot: '', cast: '', director: '', genre: '', release_date: '', tmdb_id: '',
    };
}
function serie(id: number, nome: string): SeriesType {
    return {
        num: id, name: nome, series_id: id, cover: 'capa.jpg', plot: '', cast: '', director: '',
        genre: '', release_date: '', last_modified: '0', rating: '7', rating_5based: 3.5,
        backdrop_path: [], youtube_trailer: '', episode_run_time: '', category_id: '1', tmdb_id: '',
    };
}
const categorias: Category[] = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }];

/** "Aroma 1..3" na letra A e "Bravo 1..7" na B: a letra A tem só 3 títulos. */
const NOMES = [
    ...[1, 2, 3].map(i => `Aroma n${i}`),
    ...[1, 2, 3, 4, 5, 6, 7].map(i => `Bravo n${i}`),
];

function adiada<T>() {
    let resolver!: (valor: T) => void;
    const promessa = new Promise<T>(ok => { resolver = ok; });
    return { promessa, resolver };
}

function tecla(keyCode: number, key = 'Unidentified'): void {
    const evento = new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true });
    act(() => { window.dispatchEvent(evento); });
}
const direita = () => tecla(39);
const voltar = () => tecla(10009);

const LETRA_FOCADA = '.alphabet-letter.tv-focused';
const texto = (seletor: string) => document.querySelector(seletor)?.textContent ?? null;

beforeAll(() => {
    // O vitest não processa CSS: sem a folha real não há cascade para medir
    for (const arquivo of ['Movies', 'Series']) {
        const el = document.createElement('style');
        el.textContent = readFileSync(`src/pages/${arquivo}.css`, 'utf8');
        document.head.appendChild(el);
    }
});

beforeEach(() => {
    localStorage.clear();
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
    localStorage.clear();
});

const telas = [
    {
        nome: 'Filmes', card: '.movie-card', titulo: '.movie-title', pagina: '.movies-page',
        montar: () => render(<Movies />), chave: 'movies', cache: 'vod' as const, cats: 'vod-cats' as const,
        mock: (lista: string[]) => {
            vi.spyOn(api, 'getVODStreams').mockResolvedValue(lista.map((n, i) => filme(i + 1, n)));
            vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
        },
    },
    {
        nome: 'Séries', card: '.series-card', titulo: '.series-title', pagina: '.series-page',
        montar: () => render(<Series />), chave: 'series', cache: 'series' as const, cats: 'series-cats' as const,
        mock: (lista: string[]) => {
            vi.spyOn(api, 'getSeries').mockResolvedValue(lista.map((n, i) => serie(i + 1, n)));
            vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
        },
    },
];

for (const t of telas) {
    const focado = () => texto(`${t.card}.tv-focused ${t.titulo}`);
    const titulos = () => Array.from(document.querySelectorAll(t.titulo)).map(el => el.textContent || '');
    const letra = (l: string) => Array.from(document.querySelectorAll('.alphabet-letter')).find(el => el.textContent === l)!;

    async function abrirPorNome() {
        catalogSort.set(t.chave as 'movies' | 'series', 'name');
        t.montar();
        await waitFor(() => {
            expect(document.querySelector(`${t.card}.tv-focused`)).not.toBeNull();
        });
    }

    describe(`${t.nome} — barra A-Z (item 45)`, () => {
        it('letra com poucos títulos: → no último card entra na barra, já na letra ativa', async () => {
            t.mock(NOMES);
            await abrirPorNome();
            act(() => { fireEvent.click(letra('A')); });
            expect(titulos()).toEqual(['Aroma n1', 'Aroma n2', 'Aroma n3']);

            direita(); direita();
            expect(focado()).toBe('Aroma n3');
            direita(); // não há 6ª coluna: o último da lista é o fim da fileira
            expect(texto(LETRA_FOCADA)).toBe('A');
        });

        it('Voltar solta só a letra e deixa o foco no mesmo título; o 2º Voltar limpa o resto', async () => {
            t.mock(NOMES);
            await abrirPorNome();
            const busca = document.querySelector('.search-input')!;
            act(() => { fireEvent.change(busca, { target: { value: 'r' } }); });
            act(() => { fireEvent.click(letra('B')); });
            expect(titulos()).toHaveLength(7);
            direita(); direita();
            expect(focado()).toBe('Bravo n3');

            voltar();
            expect(document.querySelector('.alphabet-letter.active')).toBeNull();
            expect(titulos()).toHaveLength(NOMES.length);
            expect(focado()).toBe('Bravo n3');
            expect((document.querySelector('.search-input') as HTMLInputElement).value).toBe('r');

            voltar();
            expect((document.querySelector('.search-input') as HTMLInputElement).value).toBe('');
        });
    });

    describe(`${t.nome} — lista de hoje chega por baixo do foco (item 90)`, () => {
        it('com títulos novos no topo, o foco segue no mesmo título', async () => {
            const ontem: [number, string][] = [[1, 'Delta'], [2, 'Bravo'], [3, 'Charlie'], [4, 'Alfa']];
            const hoje: [number, string][] = [[101, 'Novo 1'], [102, 'Novo 2'], ...ontem];
            const monta = (l: [number, string][]) => l.map(([id, n]) => (t.chave === 'movies' ? filme(id, n) : serie(id, n)));
            writeCatalog(t.cache, monta(ontem), x => x);
            writeCatalog(t.cats, categorias, trimCategory);
            const resposta = adiada<never>();
            if (t.chave === 'movies') {
                vi.spyOn(api, 'getVODStreams').mockReturnValue(resposta.promessa);
                vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
            } else {
                vi.spyOn(api, 'getSeries').mockReturnValue(resposta.promessa);
                vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
            }
            t.montar();
            await waitFor(() => { expect(titulos()).toEqual(ontem.map(x => x[1])); });
            direita(); direita();
            expect(focado()).toBe('Charlie');

            await act(async () => { resposta.resolver(monta(hoje) as never); });
            await waitFor(() => { expect(titulos()).toEqual(hoje.map(x => x[1])); });
            expect(focado()).toBe('Charlie');
        });

        /** Cache com `ontem`, resposta de hoje adiada; devolve quem resolve. */
        async function abrirComCache(ontem: [number, string][]) {
            const monta = (l: [number, string][]) => l.map(([id, n]) => (t.chave === 'movies' ? filme(id, n) : serie(id, n)));
            writeCatalog(t.cache, monta(ontem), x => x);
            writeCatalog(t.cats, categorias, trimCategory);
            const resposta = adiada<never>();
            if (t.chave === 'movies') {
                vi.spyOn(api, 'getVODStreams').mockReturnValue(resposta.promessa);
                vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
            } else {
                vi.spyOn(api, 'getSeries').mockReturnValue(resposta.promessa);
                vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
            }
            t.montar();
            await waitFor(() => { expect(titulos()).toEqual(ontem.map(x => x[1])); });
            return (hoje: [number, string][]) => act(async () => { resposta.resolver(monta(hoje) as never); });
        }

        it('sem nenhuma tecla, o foco no 1º card continua no 1º da lista nova', async () => {
            const ontem: [number, string][] = [[1, 'Velho 1'], [2, 'Velho 2']];
            const novos: [number, string][] = Array.from({ length: 40 }, (_, i) => [100 + i, `Novo ${i + 1}`]);
            const entrega = await abrirComCache(ontem);
            await entrega([...novos, ...ontem]);
            await waitFor(() => { expect(titulos()[0]).toBe('Novo 1'); });
            expect(focado()).toBe('Novo 1');
        });

        it('com o foco nos filtros, a grade continua mostrando o topo da lista nova', async () => {
            const ontem: [number, string][] = [[1, 'Velho 1'], [2, 'Velho 2'], [3, 'Velho 3']];
            const novos: [number, string][] = Array.from({ length: 100 }, (_, i) => [100 + i, `Novo ${i + 1}`]);
            const entrega = await abrirComCache(ontem);
            direita(); direita();
            tecla(38); // sobe da 1ª fileira para a barra de filtros
            expect(document.querySelector(`${t.card}.tv-focused`)).toBeNull();
            await entrega([...novos, ...ontem]);
            await waitFor(() => { expect(titulos().length).toBeGreaterThan(0); });
            expect(titulos()[0]).toBe('Novo 1');
        });

        it('o título em foco sumiu da lista nova: a seta anda a partir do fim, sem toques mortos', async () => {
            const ontem: [number, string][] = Array.from({ length: 10 }, (_, i) => [i + 1, `Velho ${i + 1}`]);
            const hoje: [number, string][] = [[1, 'Velho 1'], [2, 'Velho 2'], [3, 'Velho 3']];
            const entrega = await abrirComCache(ontem);
            for (let i = 0; i < 8; i++) direita();
            expect(focado()).toBe('Velho 9');
            await entrega(hoje);
            await waitFor(() => { expect(titulos()).toEqual(hoje.map(x => x[1])); });
            expect(focado()).toBe('Velho 3');
            tecla(37);
            expect(focado()).toBe('Velho 2');
        });
    });

    describe(`${t.nome} — carregamento com palavra (T111)`, () => {
        it('sem cache, o esqueleto vem com o texto do que está carregando', async () => {
            const resposta = adiada<never>();
            if (t.chave === 'movies') {
                vi.spyOn(api, 'getVODStreams').mockReturnValue(resposta.promessa);
                vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
            } else {
                vi.spyOn(api, 'getSeries').mockReturnValue(resposta.promessa);
                vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
            }
            t.montar();
            expect(document.querySelector('.skeleton-card')).not.toBeNull();
            expect(texto('.catalog-loading-text')).toBe(t.chave === 'movies' ? 'Carregando filmes' : 'Carregando séries');
            await act(async () => { resposta.resolver([] as never); });
        });
    });

    describe(`${t.nome} — folha: margem, cabeçalho e foco (itens 72, 50, T025)`, () => {
        it('a margem do menu lateral vem só do .app-content, não da página', async () => {
            t.mock(NOMES);
            t.montar();
            await waitFor(() => { expect(document.querySelector(t.pagina)).not.toBeNull(); });
            expect(getComputedStyle(document.querySelector(t.pagina)!).marginLeft).not.toBe('80px');
        });

        it('a grade que rola começa abaixo da barra de filtros e acima das dicas', async () => {
            t.mock(NOMES);
            t.montar();
            await waitFor(() => { expect(document.querySelector('.catalog-toolbar')).not.toBeNull(); });
            const barra = getComputedStyle(document.querySelector('.catalog-toolbar')!);
            const pagina = getComputedStyle(document.querySelector(t.pagina)!);
            // barra: top 88 + ~38 de altura
            expect(parseFloat(pagina.paddingTop)).toBeGreaterThanOrEqual(parseFloat(barra.top) + 38);
            // dicas: ~46px fixas no pé
            expect(parseFloat(pagina.paddingBottom)).toBeGreaterThanOrEqual(46);
        });

        it('o botão de esconder assistidos diz o nome e o estado em texto', async () => {
            t.mock(NOMES);
            t.montar();
            await waitFor(() => { expect(document.querySelector('.catalog-toolbar')).not.toBeNull(); });
            const botao = () => document.querySelector('.toolbar-btn[title="Esconder assistidos"]') as HTMLElement;
            expect(botao().textContent).toBe('🙈 Vistos');
            act(() => { fireEvent.click(botao()); });
            expect(botao().textContent).toBe('🙈 Vistos: ocultos');
        });

        it('o card focado tem anel de 4px em cor cheia e a sombra no próprio card, sem depender do :hover', async () => {
            t.mock(NOMES);
            t.montar();
            await waitFor(() => { expect(document.querySelector(`${t.card}.tv-focused`)).not.toBeNull(); });
            const card = document.querySelector(`${t.card}.tv-focused`)!;
            const anel = getComputedStyle(card).boxShadow;
            expect(anel).toMatch(/4px/);
            expect(anel).toMatch(/\brgb\(/);
            expect(anel).toMatch(/rgba\(0, 0, 0/); // a sombra fica no card, não na capa (que cobriria nome e anel)
        });
    });
}

describe('Filmes — CH+/CH− por nome (T119)', () => {
    it('a tecla que chega só pelo nome (keyCode 0) também pagina a grade', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(
            Array.from({ length: 60 }, (_, i) => filme(i + 1, `Filme n${String(i + 1).padStart(2, '0')}`)));
        vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
        render(<Movies />);
        await waitFor(() => { expect(document.querySelector('.movie-card.tv-focused')).not.toBeNull(); });

        tecla(0, 'ChannelDown');
        expect(texto('.movie-card.tv-focused .movie-title')).toBe('Filme n19');
        tecla(0, 'ChannelUp');
        expect(texto('.movie-card.tv-focused .movie-title')).toBe('Filme n01');
        // e o keyCode da TV continua valendo
        tecla(428);
        expect(texto('.movie-card.tv-focused .movie-title')).toBe('Filme n19');
    });
});
