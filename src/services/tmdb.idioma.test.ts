// A ficha do TMDB (sinopse, gêneros) segue o idioma do app; buscas e saga
// ficam em pt-BR porque casam por nome. O idioma entra na chave do cache,
// e o que já estava gravado em português continua valendo.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeStorage, type FakeStorage } from '../testing/fakeStorage';

let fake: FakeStorage;
let fetchFalso: ReturnType<typeof vi.fn>;

async function carregarTmdb(): Promise<typeof import('./tmdb')> {
    vi.resetModules();
    return import('./tmdb');
}
const idiomaDoPedido = (i: number) => new URL(fetchFalso.mock.calls[i][0] as string).searchParams.get('language');

beforeEach(() => {
    fake = installFakeStorage();
    localStorage.setItem('neostream_tmdb_api_key', 'chave-de-teste');
    fetchFalso = vi.fn(async (url: string) => {
        const lingua = new URL(url).searchParams.get('language');
        return { ok: true, json: async () => ({ id: 5, title: 'Duna', overview: `sinopse ${lingua}`, genres: [] }) };
    });
    vi.stubGlobal('fetch', fetchFalso);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('idioma da ficha do TMDB', () => {
    it.each([['pt', 'pt-BR'], ['en', 'en-US'], ['es', 'es-ES']])('app em %s pede %s e devolve a sinopse nele', async (app, locale) => {
        localStorage.setItem('neostream_settings', JSON.stringify({ language: app }));
        const tmdb = await carregarTmdb();
        expect((await tmdb.fetchMovieDetails('5'))?.overview).toBe(`sinopse ${locale}`);
        expect((await tmdb.fetchSeriesDetails('6'))?.overview).toBe(`sinopse ${locale}`);
        expect(idiomaDoPedido(0)).toBe(locale);
        expect(idiomaDoPedido(1)).toBe(locale);
    });

    it('trocar o idioma não mostra a ficha guardada no outro', async () => {
        const tmdb = await carregarTmdb();
        expect((await tmdb.fetchMovieDetails('5'))?.overview).toBe('sinopse pt-BR');
        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'en' }));
        expect((await tmdb.fetchMovieDetails('5'))?.overview).toBe('sinopse en-US');
        expect(fetchFalso).toHaveBeenCalledTimes(2);
        // volta ao português: vem do cache, sem pedido novo
        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt' }));
        expect((await tmdb.fetchMovieDetails('5'))?.overview).toBe('sinopse pt-BR');
        expect(fetchFalso).toHaveBeenCalledTimes(2);
    });

    it('ficha em português já gravada antes da atualização continua valendo', async () => {
        fake.store.set('tmdb_movie_details_v2', JSON.stringify({ '5': { data: { overview: 'velha', genres: [] }, timestamp: Date.now() } }));
        const tmdb = await carregarTmdb();
        expect((await tmdb.fetchMovieDetails('5'))?.overview).toBe('velha');
        expect(fetchFalso).not.toHaveBeenCalled();
    });

    it('a busca pelo nome e a saga seguem em pt-BR com o app em inglês', async () => {
        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'en' }));
        fetchFalso.mockImplementation(async (url: string) => {
            const caminho = new URL(url).pathname;
            return { ok: true, json: async () => caminho.includes('/search/') ? { results: [{ id: 5 }] } : { id: 9, name: 'Saga', parts: [] } };
        });
        const tmdb = await carregarTmdb();
        await tmdb.searchMovieByName('Duna');
        await tmdb.fetchColecao(9);
        const pedidos = fetchFalso.mock.calls.map(c => new URL(c[0] as string));
        const lingua = (parte: string) => pedidos.find(u => u.pathname.includes(parte))?.searchParams.get('language');
        expect(lingua('/search/movie')).toBe('pt-BR');
        expect(lingua('/collection/')).toBe('pt-BR');
    });
});
