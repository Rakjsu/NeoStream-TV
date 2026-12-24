// @vitest-environment jsdom
//
// Busca global: cada grupo para em 8 resultados e a tela tem de dizer que há
// mais; e as cópias DUB/LEG/4K do mesmo filme não podem gastar as vagas (nem
// aparecer como três filmes). A tela de verdade, só o api é dublê.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import type { LiveStream, VODStream, Category } from '../types';
import { progressService } from '../services/progressService';
import { GlobalSearch } from './GlobalSearch';

const player = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('./MoviePlayer', () => ({
    MoviePlayer: (props: Record<string, unknown>) => { player.props = props; return <div data-testid="player" />; },
}));

const canais = Array.from({ length: 11 }, (_, i) => ({
    name: `Globo Esporte ${i + 1}`, stream_id: i + 1, stream_icon: '', category_id: '1', direct_source: '',
})) as unknown as LiveStream[];
const filmes = [
    { name: 'Duna DUB', stream_id: 1, category_id: '1', container_extension: 'mp4' },
    { name: 'Duna LEG', stream_id: 2, category_id: '1', container_extension: 'mp4' },
    { name: 'Duna 4K', stream_id: 3, category_id: '1', container_extension: 'mp4' },
    { name: 'Homem-Aranha: Sem Volta para Casa', stream_id: 4, category_id: '1', container_extension: 'mp4' },
] as unknown as VODStream[];
const categorias = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }] as Category[];

async function buscar(texto: string) {
    render(<GlobalSearch onClose={() => { /* não interessa */ }} />);
    await waitFor(() => expect(document.body.textContent).toContain('Digite pelo menos 2 letras.'));
    act(() => { fireEvent.change(document.querySelector('.gs-input')!, { target: { value: texto } }); });
}
const linhas = () => Array.from(document.querySelectorAll('.gs-result')).map(el => el.textContent);

beforeEach(() => {
    localStorage.clear();
    player.props = null;
    clearSearchCatalogCache();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); clearSearchCatalogCache(); });

describe('busca global: sobra e versões', () => {
    it('com 11 canais batendo, mostra 8 e avisa que há mais 3', async () => {
        await buscar('globo');
        expect(document.querySelectorAll('.gs-result').length).toBe(8);
        expect(document.querySelector('.gs-more')?.textContent).toContain('3 resultados em canais');
    });

    it('sem sobra, não há aviso', async () => {
        await buscar('duna');
        expect(document.querySelector('.gs-more')).toBeNull();
    });

    it('Duna DUB, LEG e 4K viram um resultado só, o da melhor qualidade', async () => {
        await buscar('duna');
        expect(linhas()).toEqual(['🎬Duna 4KFilme']);
    });

    it('pelo nome da versão ("duna dub", "duna leg") acha e toca a versão pedida', async () => {
        await buscar('duna dub');
        expect(linhas()).toEqual(['🎬Duna DUBFilme']);
        act(() => { fireEvent.keyDown(window, { key: 'Enter' }); });
        act(() => { fireEvent.keyDown(window, { key: 'ArrowDown' }); });
        act(() => { fireEvent.keyDown(window, { key: 'Enter' }); });
        // o ponto fica no id do grupo, a versão pedida vai à parte
        expect(player.props).toMatchObject({ movieId: '3', streamId: 1, title: 'Duna DUB' });
        cleanup();
        await buscar('duna leg');
        expect(linhas()).toEqual(['🎬Duna LEGFilme']);
    });

    it('sem etiqueta toca o grupo (mesmo id do card em Filmes)', async () => {
        await buscar('duna');
        act(() => { fireEvent.keyDown(window, { key: 'ArrowDown' }); });
        act(() => { fireEvent.keyDown(window, { key: 'Enter' }); });
        expect(player.props).toMatchObject({ movieId: '3', title: 'Duna 4K' });
    });

    it('quem parou na dublada pela ficha (ponto no grupo) retoma ao buscar "duna dub"', async () => {
        progressService.saveMovie({ id: '3', name: 'Duna DUB', container: 'mp4', time: 600, duration: 6000, streamId: 1 });
        await buscar('duna dub');
        act(() => { fireEvent.keyDown(window, { key: 'ArrowDown' }); });
        act(() => { fireEvent.keyDown(window, { key: 'Enter' }); });
        expect(player.props).toMatchObject({ movieId: '3', streamId: 1 });
        expect(progressService.getMovieResumeTime(String(player.props!.movieId))).toBe(600);
    });

    it('quem parou numa versão pelo id dela continua dali', async () => {
        progressService.saveMovie({ id: '1', name: 'Duna DUB', container: 'mp4', time: 600, duration: 6000 });
        await buscar('duna');
        act(() => { fireEvent.keyDown(window, { key: 'ArrowDown' }); });
        act(() => { fireEvent.keyDown(window, { key: 'Enter' }); });
        expect(player.props).toMatchObject({ movieId: '1', title: 'Duna DUB' });
    });

    it('o aviso "+ N resultados" do último grupo entra na rolagem', async () => {
        const rolagem = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(999);
        await buscar('globo');
        for (let i = 0; i < 8; i++) act(() => { fireEvent.keyDown(window, { key: 'ArrowDown' }); });
        expect((document.querySelector('.gs-results') as HTMLElement).scrollTop).toBe(999);
        rolagem.mockRestore();
    });

    // 'leg' e 'dub' casam como pedaço de outra palavra ('legado', 'dublin'): as
    // duas versões entram nas casadas e a versão errada ia na frente.
    const filmesDe = (nomes: string[]) => nomes.map((name, i) => ({
        name, stream_id: 40 + i, category_id: '1', container_extension: 'mp4',
    })) as unknown as VODStream[];
    const tocarPrimeiro = () => {
        act(() => { fireEvent.keyDown(window, { key: 'Enter' }); });
        act(() => { fireEvent.keyDown(window, { key: 'ArrowDown' }); });
        act(() => { fireEvent.keyDown(window, { key: 'Enter' }); });
    };

    it.each([
        ['o legado leg', ['O Legado DUB', 'O Legado LEG'], 'O Legado LEG'],
        ['colegas leg', ['Colegas DUB', 'Colegas LEG'], 'Colegas LEG'],
        ['dublin dub', ['Dublin LEG', 'Dublin DUB'], 'Dublin DUB'],
        ['legalmente loira leg', ['Legalmente Loira [DUB]', 'Legalmente Loira [LEG]'], 'Legalmente Loira [LEG]'],
    ])('"%s" mostra e toca a versão pedida, mesmo com a outra antes na lista', async (consulta, nomes, esperado) => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmesDe(nomes));
        await buscar(consulta);
        expect(linhas()).toEqual([`🎬${esperado}Filme`]);
        tocarPrimeiro();
        expect(player.props).toMatchObject({ title: esperado });
        expect(player.props!.streamId).toBe(40 + nomes.indexOf(esperado));
    });

    it('"duna dub" com a dublada como principal abre a dublada, mesmo com ponto na legendada', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([
            { name: 'Duna DUB', stream_id: 1, category_id: '1', container_extension: 'mp4' },
            { name: 'Duna LEG', stream_id: 2, category_id: '1', container_extension: 'mkv' },
        ] as unknown as VODStream[]);
        // ponto solto na legendada (id dela)
        progressService.saveMovie({ id: '2', name: 'Duna LEG', container: 'mkv', time: 600, duration: 6000 });
        await buscar('duna dub');
        expect(linhas()).toEqual(['🎬Duna DUBFilme']);
        tocarPrimeiro();
        expect(player.props).toMatchObject({ title: 'Duna DUB', streamId: 1 });
    });

    it('"duna dub" com a dublada como principal e ponto no grupo pela ficha na legendada abre a dublada', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([
            { name: 'Duna DUB', stream_id: 1, category_id: '1', container_extension: 'mp4' },
            { name: 'Duna LEG', stream_id: 2, category_id: '1', container_extension: 'mkv' },
        ] as unknown as VODStream[]);
        progressService.saveMovie({ id: '1', name: 'Duna LEG', container: 'mkv', time: 600, duration: 6000, streamId: 2 });
        await buscar('duna dub');
        tocarPrimeiro();
        expect(player.props).toMatchObject({ title: 'Duna DUB', streamId: 1 });
    });

    describe('etiqueta que serve a mais de uma versão', () => {
        const lista = (nomes: Array<[string, string]>) => nomes.map(([name, ext], i) => ({
            name, stream_id: i + 1, category_id: '1', container_extension: ext,
        })) as unknown as VODStream[];

        it('"duna 4k" com 4K DUB e 4K LEG e ponto na LEG retoma a LEG', async () => {
            vi.spyOn(api, 'getVODStreams').mockResolvedValue(lista([['Duna 4K DUB', 'mp4'], ['Duna 4K LEG', 'mkv']]));
            progressService.saveMovie({ id: '1', name: 'Duna 4K LEG', container: 'mkv', time: 600, duration: 6000, streamId: 2 });
            await buscar('duna 4k');
            tocarPrimeiro();
            // Sem versão imposta: o player retoma NA versão salva do grupo (a LEG)
            expect(player.props).toMatchObject({ movieId: '1' });
            expect(player.props!.streamId).toBeUndefined();
            expect(progressService.getMovieResumeTime(String(player.props!.movieId))).toBe(600);
        });

        it('"duna dub" com duas dubladas e ponto na segunda retoma a segunda', async () => {
            vi.spyOn(api, 'getVODStreams').mockResolvedValue(lista([['Duna [DUB] 4K', 'mp4'], ['Duna [DUB] HD', 'mp4'], ['Duna LEG', 'mp4']]));
            progressService.saveMovie({ id: '1', name: 'Duna [DUB] HD', container: 'mp4', time: 600, duration: 6000, streamId: 2 });
            await buscar('duna dub');
            tocarPrimeiro();
            expect(player.props).toMatchObject({ title: 'Duna [DUB] HD', streamId: 2 });
        });

        it('"sub zero" (a etiqueta está no nome) com ponto na LEG retoma a LEG', async () => {
            vi.spyOn(api, 'getVODStreams').mockResolvedValue(lista([['Sub Zero DUB', 'mp4'], ['Sub Zero LEG', 'mkv']]));
            progressService.saveMovie({ id: '1', name: 'Sub Zero LEG', container: 'mkv', time: 600, duration: 6000, streamId: 2 });
            await buscar('sub zero');
            tocarPrimeiro();
            expect(player.props).toMatchObject({ movieId: '1' });
            expect(player.props!.streamId).toBeUndefined();
        });

        it('sem etiqueta, a nota não troca a melhor versão: "[4K] Duna" x "Duna DUB"', async () => {
            vi.spyOn(api, 'getVODStreams').mockResolvedValue(lista([['[4K] Duna', 'mkv'], ['Duna DUB', 'mp4']]));
            await buscar('duna');
            expect(linhas()).toEqual(['🎬[4K] DunaFilme']);
            tocarPrimeiro();
            expect(player.props).toMatchObject({ title: '[4K] Duna' });
        });
    });
});
