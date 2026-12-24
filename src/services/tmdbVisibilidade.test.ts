// @vitest-environment jsdom
//
// T068: a TV manda visibilitychange ao suspender o app; o que o TMDB ainda
// guardava esperando o agrupamento de 1,5 s precisa ir pro disco nessa hora.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeStorage, type FakeStorage } from '../testing/fakeStorage';

let fake: FakeStorage;

beforeEach(() => {
    fake = installFakeStorage();
    localStorage.setItem('neostream_tmdb_api_key', 'chave-de-teste');
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
        ok: true,
        json: async () => (new URL(url).pathname.endsWith('/search/movie')
            ? { results: [{ id: 5 }] }
            : { id: 5, title: 'Duna', overview: 'x', genres: [] }),
    })));
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});

describe('gravação com a tela oculta (T068)', () => {
    it('visibilitychange com a tela oculta grava na hora', async () => {
        vi.resetModules();
        const tmdb = await import('./tmdb');
        await tmdb.fetchMovieDetails('5');
        expect(fake.store.get('tmdb_movie_details_v2')).toBeUndefined();
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(fake.store.get('tmdb_movie_details_v2')).toContain('"5"');
    });
});
