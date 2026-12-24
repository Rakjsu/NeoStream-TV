// @vitest-environment jsdom
//
// Pontos em que os trabalhos na Home se cruzam e que a revisão da junção achou:
// - assistir o episódio novo pelo Continuar Assistindo tira o selo NOVOS EPS;
// - Continuar Assistindo não pede o id de uma versão que o provedor tirou;
// - série em dia aberta durante a carga não ganha a fileira Novos Episódios;
// - 🎲 Surpreenda-me responde enquanto a lista de filmes não chegou;
// - cada mudança de foco rola a tela UMA vez (centro na troca de fileira).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import type { Series, SeriesInfo, VODStream } from '../types';

interface PedidoDoFilme { movieId: string; title: string; container?: string; streamId?: number; versaoConfirmada?: boolean }
let pedidoDoFilme: PedidoDoFilme | null = null;
vi.mock('../components/MoviePlayer', () => ({
    MoviePlayer: (props: PedidoDoFilme & { title: string }) => {
        pedidoDoFilme = {
            movieId: props.movieId, title: props.title, container: props.container,
            streamId: props.streamId, versaoConfirmada: props.versaoConfirmada,
        };
        return <div className="player-do-filme-de-teste" />;
    },
}));
vi.mock('../components/SeriesQueuePlayer', () => ({
    SeriesQueuePlayer: () => <div className="player-da-serie-de-teste" />,
}));
vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: () => <div className="ficha-de-teste" />,
}));

import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { newEpisodes } from '../services/catalogExtras';
import { Home } from './Home';

const tecla = (keyCode: number) => act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
});
const BAIXO = 40;
const DIREITA = 39;
const OK = 13;

const filme = (id: number) => ({
    stream_id: id, name: `Filme ${id}`, stream_icon: `f${id}.jpg`, category_id: '1', added: String(1000 + id),
    container_extension: 'mp4',
}) as unknown as VODStream;
const filmes = Array.from({ length: 6 }, (_, i) => filme(i + 1));
const serie = (id: number, lastModified: string) => ({
    series_id: id, name: `Serie ${id}`, cover: 'c.jpg', category_id: '2', last_modified: lastModified,
}) as unknown as Series;

const painel = {
    seasons: {}, info: {},
    episodes: { '1': [1, 2, 3].map(n => ({ id: `e${n}`, episode_num: n, title: `Ep ${n}`, container_extension: 'mp4', info: {} })) },
} as unknown as SeriesInfo;

function montar() {
    render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
}
const contadorDeFilmes = () => document.querySelector('.stat-card-vod .stat-value')?.textContent;
const temRetrato = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    .some(k => k?.startsWith('neostream_catalog_cache_home'));

/** Primeira abertura com a rede boa: grava o retrato da Home. */
async function abrirUmaVez(esperar: string) {
    montar();
    await waitFor(() => expect(contadorDeFilmes()).toBe(esperar));
    await waitFor(() => expect(temRetrato()).toBe(true));
    cleanup();
    await new Promise(r => setTimeout(r, 0));
}

let rolagens: Array<{ alvo: HTMLElement; opcoes: ScrollIntoViewOptions | boolean | undefined }>;

beforeEach(() => {
    installFakeStorage();
    pedidoDoFilme = null;
    rolagens = [];
    Element.prototype.scrollIntoView = function (this: HTMLElement, opcoes?: ScrollIntoViewOptions | boolean) {
        rolagens.push({ alvo: this, opcoes });
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('Home — Continuar Assistindo tira o selo NOVOS EPS', () => {
    it('tocar o episódio pelo card da série apaga o selo e o aviso do aparelho', async () => {
        vi.spyOn(api, 'getSeries').mockResolvedValue([serie(7, '200')]);
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(painel);
        progressService.saveSeries({
            seriesId: '7', seriesName: 'Serie 7', poster: 'c.jpg', season: 1, episode: 1,
            episodeId: 'e1', time: 600, duration: 2700,
        });
        newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
        montar();
        await waitFor(() => expect(document.querySelector('.new-episodes-badge')).not.toBeNull());

        tecla(BAIXO); // Continuar Assistindo
        tecla(OK);
        await waitFor(() => expect(document.querySelector('.player-da-serie-de-teste')).not.toBeNull());

        expect(document.querySelector('.new-episodes-badge')).toBeNull();
        expect(newEpisodes.has('7', '200')).toBe(false);
        // o card segue na fileira (o foco não pula), só sem o selo
        expect(document.querySelectorAll('#home-newepisodes .content-card')).toHaveLength(1);
    });
});

describe('Home — selo NOVOS EPS e a lista que chega durante a abertura', () => {
    it('lista de séries chega entre o OK e a resposta dos episódios: o aparelho fica com a série como vista', async () => {
        progressService.saveSeries({
            seriesId: '7', seriesName: 'Serie 7', poster: 'c.jpg', season: 1, episode: 1,
            episodeId: 'e1', time: 600, duration: 2700,
        });
        vi.spyOn(api, 'getSeries').mockResolvedValue([serie(7, '100')]);
        await abrirUmaVez('0');

        let listaChegou!: (l: Series[]) => void;
        let episodiosChegaram!: (i: SeriesInfo) => void;
        vi.spyOn(api, 'getSeries').mockReturnValue(new Promise<Series[]>(res => { listaChegou = res; }));
        vi.spyOn(api, 'getSeriesInfo').mockReturnValue(new Promise<SeriesInfo>(res => { episodiosChegaram = res; }));
        montar();
        await waitFor(() => expect(document.querySelector('.content-card')).not.toBeNull());
        tecla(BAIXO); // Continuar Assistindo
        tecla(OK);

        await act(async () => { listaChegou([serie(7, '200')]); await new Promise(r => setTimeout(r, 0)); });
        await act(async () => { episodiosChegaram(painel); await new Promise(r => setTimeout(r, 0)); });
        await waitFor(() => expect(document.querySelector('.player-da-serie-de-teste')).not.toBeNull());

        expect(newEpisodes.has('7', '200')).toBe(false);
    });
});

describe('Home — Continuar Assistindo e a versão que o provedor tirou', () => {
    async function retomar(streamIdSalvo: number) {
        progressService.saveMovie({ id: '1', name: 'Filme 1', container: 'mkv', streamId: streamIdSalvo, time: 600, duration: 7200 });
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
        montar();
        await waitFor(() => expect(contadorDeFilmes()).toBe('6'));
        tecla(BAIXO); // Continuar Assistindo
        tecla(OK);
        await waitFor(() => expect(pedidoDoFilme).not.toBeNull());
    }

    it('a versão salva sumiu do catálogo: pede o id do grupo, não o id morto', async () => {
        await retomar(777);
        expect(pedidoDoFilme).toMatchObject({ movieId: '1', streamId: 1 });
    });

    it('versão sumida: abre com o nome e o container do filme do GRUPO, não os da versão morta', async () => {
        const dub = { ...filme(1), name: 'Filme 1 [DUB]', container_extension: 'mp4' } as VODStream;
        progressService.saveMovie({ id: '1', name: 'Filme 1 [LEG]', container: 'mkv', streamId: 777, time: 600, duration: 7200 });
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([dub, ...filmes.slice(1)]);
        montar();
        await waitFor(() => expect(contadorDeFilmes()).toBe('6'));
        tecla(BAIXO);
        tecla(OK);
        await waitFor(() => expect(pedidoDoFilme).not.toBeNull());
        expect(pedidoDoFilme).toMatchObject({ title: 'Filme 1 [DUB]', container: 'mp4', streamId: 1 });
    });

    it('OK antes da lista chegar: a decisão é do momento do OK, a lista que chega depois não troca o vídeo', async () => {
        progressService.saveMovie({ id: '1', name: 'Filme 1 [LEG]', container: 'mkv', streamId: 777, time: 600, duration: 7200 });
        let chegou!: (l: VODStream[]) => void;
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<VODStream[]>(res => { chegou = res; }));
        montar();
        tecla(BAIXO);
        tecla(OK);
        await waitFor(() => expect(pedidoDoFilme).not.toBeNull());
        expect(pedidoDoFilme).toMatchObject({ title: 'Filme 1 [LEG]', container: 'mkv', streamId: undefined });

        await act(async () => { chegou(filmes); await new Promise(r => setTimeout(r, 0)); });
        await waitFor(() => expect(contadorDeFilmes()).toBe('6'));
        expect(pedidoDoFilme).toMatchObject({ title: 'Filme 1 [LEG]', container: 'mkv', streamId: undefined });
    });

    it('a versão salva ainda existe: o player a retoma (nenhum streamId forçado)', async () => {
        await retomar(2);
        expect(pedidoDoFilme).toMatchObject({ movieId: '1', streamId: undefined, versaoConfirmada: true });
    });
});

describe('Home — Novos Episódios só mantém na fileira quem já estava nela', () => {
    it('série em dia aberta enquanto a lista carrega não ganha a fileira nem card sem selo', async () => {
        vi.spyOn(api, 'getSeries').mockResolvedValue([serie(905, '200')]);
        progressService.saveSeries({
            seriesId: '905', seriesName: 'Serie 905', poster: 'c.jpg', season: 1, episode: 1,
            episodeId: 'e1', time: 600, duration: 2700,
        });
        await abrirUmaVez('0');
        expect(document.querySelector('#home-newepisodes')).toBeNull();

        // 2ª visita: o retrato aparece na hora e a lista de séries demora
        let chegou!: (lista: Series[]) => void;
        vi.spyOn(api, 'getSeries').mockReturnValue(new Promise<Series[]>(res => { chegou = res; }));
        montar();
        await waitFor(() => expect(document.querySelector('#home-series .content-card')).not.toBeNull());
        fireEvent.click(document.querySelector('#home-series .content-card')!);
        expect(document.querySelector('.ficha-de-teste')).not.toBeNull();

        await act(async () => { chegou([serie(905, '200')]); await new Promise(r => setTimeout(r, 0)); });
        await waitFor(() => expect(contadorDeFilmes()).toBe('0'));
        expect(document.querySelectorAll('#home-newepisodes .content-card')).toHaveLength(0);
        expect(document.querySelector('.new-episodes-badge')).toBeNull();
    });
});

describe('Home — 🎲 Surpreenda-me antes da lista de filmes chegar', () => {
    async function focarRoleta() {
        for (let i = 0; i < 12; i++) tecla(BAIXO);
        for (let i = 0; i < 12; i++) tecla(DIREITA);
        expect(document.querySelector('.tv-focused')?.textContent).toContain('Surpreenda-me');
    }

    it('com o retrato na tela, sorteia entre os filmes que já aparecem', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
        await abrirUmaVez('6');
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise(() => {}));
        montar();
        expect(contadorDeFilmes()).toBe('6');
        await focarRoleta();
        tecla(OK);
        expect(pedidoDoFilme).not.toBeNull();
        expect(document.querySelector('.player-do-filme-de-teste')).not.toBeNull();
    });

    it('a lista de filmes FALHOU com o retrato na tela: sorteia entre os filmes da tela', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
        await abrirUmaVez('6');
        vi.spyOn(api, 'getVODStreams').mockRejectedValue(new Error('HTTP 500'));
        montar();
        await waitFor(() => expect(document.body.textContent).toContain('HTTP 500'));
        await focarRoleta();
        tecla(OK);
        expect(document.querySelector('.home-aviso-serie')).toBeNull();
        expect(document.querySelector('.player-do-filme-de-teste')).not.toBeNull();
    });

    it('sem nada na tela e sem a lista, o OK avisa em vez de ficar mudo', async () => {
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise(() => {}));
        montar();
        await focarRoleta();
        tecla(OK);
        expect(document.querySelector('.home-aviso-serie')?.textContent).toContain('lista de filmes');
        expect(document.querySelector('.player-do-filme-de-teste')).toBeNull();
    });
});

describe('Home — uma rolagem por mudança de foco', () => {
    it('trocar de fileira leva o card ao CENTRO e nada rola depois disso para colá-lo na borda', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
        montar();
        await waitFor(() => expect(contadorDeFilmes()).toBe('6'));
        await waitFor(() => expect(document.querySelector('#home-movies .content-card')).not.toBeNull());

        rolagens = [];
        tecla(BAIXO);
        expect(rolagens.length).toBeGreaterThan(0);
        expect(rolagens.every(r => (r.opcoes as ScrollIntoViewOptions).block === 'center')).toBe(true);
    });

    it('← e → dentro da fileira só ajustam a horizontal (nearest), sem recentralizar', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
        montar();
        await waitFor(() => expect(document.querySelector('#home-movies .content-card')).not.toBeNull());
        for (let i = 0; i < 12; i++) tecla(BAIXO);
        for (let i = 0; i < 12; i++) tecla(BAIXO); // até a última seção; recua para Filmes Recentes
        tecla(38);
        await waitFor(() => expect(document.querySelector('#home-movies .tv-focused')).not.toBeNull());

        rolagens = [];
        tecla(DIREITA);
        expect(rolagens.length).toBe(1);
        expect((rolagens[0].opcoes as ScrollIntoViewOptions).block).toBe('nearest');
    });
});
