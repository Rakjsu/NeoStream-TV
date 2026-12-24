// TMDB: prazo de rede, chave de busca e gravação na saída.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeStorage, type FakeStorage } from '../testing/fakeStorage';

type Tmdb = typeof import('./tmdb');

let fake: FakeStorage;
let fetchFalso: ReturnType<typeof vi.fn>;

async function carregarTmdb(): Promise<Tmdb> {
    vi.resetModules();
    return import('./tmdb');
}

const ok = (corpo: unknown) => ({ ok: true, json: async () => corpo });

beforeEach(() => {
    fake = installFakeStorage();
    localStorage.setItem('neostream_tmdb_api_key', 'chave-de-teste');
    vi.useFakeTimers();
    fetchFalso = vi.fn(async (url: string) => {
        const caminho = new URL(url).pathname;
        if (caminho.endsWith('/search/movie')) return ok({ results: [{ id: 5 }] });
        return ok({ id: 5, title: 'Duna', overview: 'x', genres: [] });
    });
    vi.stubGlobal('fetch', fetchFalso);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('prazo dos pedidos ao TMDB (T066)', () => {
    it('TMDB mudo: o pedido é abortado em 8 s e a ficha recebe null, sem ficar pendurada', async () => {
        fetchFalso.mockImplementation((_url: string, init?: RequestInit) => new Promise((_, rejeitar) => {
            init?.signal?.addEventListener('abort', () => rejeitar(new DOMException('abort', 'AbortError')));
        }));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const tmdb = await carregarTmdb();
        const pedido = tmdb.fetchMovieDetails('5');
        await vi.advanceTimersByTimeAsync(8001);
        await expect(pedido).resolves.toBeNull();
    });
});

describe('chave do cache de busca (T067)', () => {
    it('"Duna (2021)", "Duna [4K]" e "DUNA" gastam UMA busca na rede e UMA entrada', async () => {
        const tmdb = await carregarTmdb();
        await tmdb.searchMovieByName('Duna (2021)');
        await tmdb.searchMovieByName('Duna [4K]');
        await tmdb.searchMovieByName('DUNA');
        const buscas = fetchFalso.mock.calls.filter(([url]) => String(url).includes('/search/movie'));
        expect(buscas).toHaveLength(1);
    });

    it('títulos em alfabeto não latino não colidem na mesma chave', async () => {
        fetchFalso.mockImplementation(async (url: string) => {
            const u = new URL(url);
            if (u.pathname.endsWith('/search/movie')) {
                return ok({ results: [{ id: u.searchParams.get('query') === '千と千尋の神隠し' ? 1 : 2 }] });
            }
            return ok({ id: Number(u.pathname.split('/').pop()), title: `T${u.pathname.split('/').pop()}`, genres: [] });
        });
        const tmdb = await carregarTmdb();
        const a = await tmdb.searchMovieByName('千と千尋の神隠し');
        const b = await tmdb.searchMovieByName('となりのトトロ');
        expect(a?.id).toBe(1);
        expect(b?.id).toBe(2);
    });
});

describe('gravação na saída (T068)', () => {
    it('flushTmdbCache grava na hora o que esperava o agrupamento de 1,5 s', async () => {
        const tmdb = await carregarTmdb();
        await tmdb.fetchMovieDetails('5');
        expect(fake.store.get('tmdb_movie_details_v2')).toBeUndefined();
        tmdb.flushTmdbCache();
        expect(fake.store.get('tmdb_movie_details_v2')).toContain('"5"');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('sair do app (exitApp) também grava', async () => {
        const tmdb = await carregarTmdb();
        const tizenApp = await import('./tizenApp');
        const exit = vi.fn();
        vi.stubGlobal('window', { tizen: { application: { getCurrentApplication: () => ({ exit }) } } });
        await tmdb.fetchMovieDetails('5');
        expect(tizenApp.exitApp()).toBe(true);
        expect(exit).toHaveBeenCalled();
        expect(fake.store.get('tmdb_movie_details_v2')).toContain('"5"');
    });
});
