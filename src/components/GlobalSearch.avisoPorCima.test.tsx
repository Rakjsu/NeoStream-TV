// @vitest-environment jsdom
//
// Com o aviso de lembrete na tela, o App liga `enabled={false}` na busca. Esse
// `enabled` parava na lista de resultados: o canal que toca dentro da busca, o
// filme, a fila de episódios e a ficha da série continuavam ouvindo o controle.
// O Voltar que dispensa o aviso fechava também o canal/ficha, e o OK em
// "Assistir agora" agia no botão focado da ficha. Aqui a busca é a de verdade;
// só o player (que pede vídeo) é dublê e anota o que recebeu.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import type { LiveStream, VODStream, Series, Category } from '../types';
import { GlobalSearch } from './GlobalSearch';

const dubles = vi.hoisted(() => ({
    video: null as null | Record<string, unknown>,
    filme: null as null | Record<string, unknown>,
}));
vi.mock('./VideoPlayer/VideoPlayer', () => ({
    VideoPlayer: (props: Record<string, unknown>) => { dubles.video = props; return <div data-testid="video" />; },
}));
vi.mock('./MoviePlayer', () => ({
    MoviePlayer: (props: Record<string, unknown>) => { dubles.filme = props; return <div data-testid="filme" />; },
}));
vi.mock('../services/tmdb', async (importOriginal) => {
    const original = await importOriginal<typeof import('../services/tmdb')>();
    return {
        ...original,
        searchMovieByName: vi.fn(async () => null),
        searchSeriesByName: vi.fn(async () => null),
        fetchSeriesDetails: vi.fn(async () => null),
        fetchMovieDetails: vi.fn(async () => null),
        fetchColecao: vi.fn(async () => null),
    };
});

const canais = [{ name: 'Globo Esporte', stream_id: 7, stream_icon: '', category_id: '1', direct_source: '' }] as unknown as LiveStream[];
const filmes = [{ name: 'Duna', stream_id: 4, category_id: '1', container_extension: 'mp4' }] as unknown as VODStream[];
const series = [{ name: 'Seriado Teste', series_id: 9, cover: '', category_id: '1' }] as unknown as Series[];
const categorias = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }] as Category[];

const tecla = (key: string) => act(() => { fireEvent.keyDown(window, { key }); });
const voltar = () => act(() => { fireEvent.keyDown(window, { key: 'Unidentified', keyCode: 10009 }); });

async function buscar(texto: string, enabled = true) {
    const tela = render(<GlobalSearch onClose={() => { /* não interessa */ }} enabled={enabled} />);
    await waitFor(() => expect(document.body.textContent).toContain('Digite pelo menos 2 letras.'));
    act(() => { fireEvent.change(document.querySelector('.gs-input')!, { target: { value: texto } }); });
    // sai do campo e desce pro primeiro resultado
    tecla('Enter');
    return tela;
}

beforeEach(() => {
    localStorage.clear();
    dubles.video = null;
    dubles.filme = null;
    clearSearchCatalogCache();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeries').mockResolvedValue(series);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getSeriesInfo').mockResolvedValue({ seasons: [], episodes: {}, info: {} } as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); clearSearchCatalogCache(); });

describe('busca global: o que toca dentro dela obedece ao aviso por cima', () => {
    it('canal tocando: o player recebe navEnabled igual ao enabled da busca', async () => {
        const tela = await buscar('globo');
        tecla('Enter');
        expect(dubles.video, 'o canal tinha que abrir').not.toBeNull();
        expect(dubles.video).toMatchObject({ isOverlayOwner: true, navEnabled: true });

        tela.rerender(<GlobalSearch onClose={() => { /* não interessa */ }} enabled={false} />);
        expect(dubles.video).toMatchObject({ navEnabled: false });
    });

    it('filme tocando: idem', async () => {
        const tela = await buscar('duna');
        tecla('Enter');
        expect(dubles.filme, 'o filme tinha que abrir').not.toBeNull();
        expect(dubles.filme).toMatchObject({ navEnabled: true });

        tela.rerender(<GlobalSearch onClose={() => { /* não interessa */ }} enabled={false} />);
        expect(dubles.filme).toMatchObject({ navEnabled: false });
    });

    it('ficha da série: Voltar fecha com a busca ativa; com o aviso por cima, não', async () => {
        const tela = await buscar('seriado');
        tecla('Enter');
        await waitFor(() => expect(document.querySelector('.content-detail-modal, .modal-actions')).not.toBeNull());

        tela.rerender(<GlobalSearch onClose={() => { /* não interessa */ }} enabled={false} />);
        voltar();
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)); }); // dá tempo da animação de fechar
        expect(document.querySelector('.modal-actions'), 'o Voltar do aviso fechou a ficha por baixo').not.toBeNull();

        tela.rerender(<GlobalSearch onClose={() => { /* não interessa */ }} enabled />);
        voltar();
        await waitFor(() => expect(document.querySelector('.modal-actions'), 'sem aviso, o Voltar fecha a ficha').toBeNull());
    });
});
