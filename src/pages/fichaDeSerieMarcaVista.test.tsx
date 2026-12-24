// @vitest-environment jsdom
//
// #95 (resto) — abrir a ficha de uma série por Favoritos, Minha Lista ou busca
// global tem de apagar o selo NOVOS EPS (Home e Séries), como abrir pela Home.
// O last_modified vem da lista que o app já tem na memória: nada é baixado.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import type { Series, Category } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { newEpisodes } from '../services/catalogExtras';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import { FocusContext } from '../contexts/FocusContext';
import { Favorites } from './Favorites';
import { MyList } from './MyList';
import { GlobalSearch } from '../components/GlobalSearch';

vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: ({ contentType }: { contentType: string }) => <div className="ficha-falsa">{contentType}</div>,
}));

const SERIE = {
    series_id: 7, name: 'Serie Seguida', cover: '', category_id: '2',
    last_modified: '200', plot: '', genre: '', rating: '', release_date: '',
} as unknown as Series;

const foco = { focusZone: 'content' as const, setFocusZone: () => { /* não interessa */ } };

/** A lista de séries de verdade na memória da api (só a rede é falsa). */
async function carregarLista(): Promise<void> {
    const login = { user_info: { auth: 1, status: 'Active' }, server_info: {} };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const corpo = String(url).includes('action=get_series') ? [SERIE] : login;
        return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify(corpo), json: async () => corpo };
    }));
    await api.authenticate('http://provedor.invalid', 'usuario', 'senha');
    await api.getSeries();
    vi.unstubAllGlobals();
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
    expect(newEpisodes.has('7', '200')).toBe(true);
});
afterEach(() => { cleanup(); api.logout(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('ficha de série aberta fora da Home apaga o selo NOVOS EPS', () => {
    it('Favoritos', async () => {
        await carregarLista();
        storage.addFavorite({ id: '7', type: 'series', title: 'Serie Seguida' });
        render(<FocusContext.Provider value={foco}><Favorites /></FocusContext.Provider>);
        act(() => { fireEvent.click(document.querySelector('.cards-grid .card') as HTMLElement); });
        expect(document.querySelector('.ficha-falsa')).not.toBeNull();
        expect(newEpisodes.has('7', '200')).toBe(false);
    });

    it('Minha Lista', async () => {
        await carregarLista();
        storage.addWatchLater({ id: '7', type: 'series', title: 'Serie Seguida' });
        render(<FocusContext.Provider value={foco}><MyList /></FocusContext.Provider>);
        act(() => { fireEvent.click(document.querySelector('.cards-grid .card') as HTMLElement); });
        expect(document.querySelector('.ficha-falsa')).not.toBeNull();
        expect(newEpisodes.has('7', '200')).toBe(false);
    });

    it('lista vencida da memória (5 min): não inventa marca, o selo continua', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        await carregarLista();
        act(() => { vi.advanceTimersByTime(6 * 60 * 1000); });
        storage.addFavorite({ id: '7', type: 'series', title: 'Serie Seguida' });
        render(<FocusContext.Provider value={foco}><Favorites /></FocusContext.Provider>);
        act(() => { fireEvent.click(document.querySelector('.cards-grid .card') as HTMLElement); });
        expect(newEpisodes.has('7', '200')).toBe(true);
    });

    it('busca global', async () => {
        clearSearchCatalogCache();
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
        vi.spyOn(api, 'getSeries').mockResolvedValue([SERIE]);
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([] as Category[]);
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([] as Category[]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([] as Category[]);
        render(<GlobalSearch onClose={() => { /* não interessa */ }} />);
        const campo = document.querySelector('.gs-input') as HTMLInputElement;
        await waitFor(() => expect(campo).not.toBeNull());
        act(() => { fireEvent.change(campo, { target: { value: 'serie seg' } }); });
        await waitFor(() => expect(document.querySelector('.gs-result')).not.toBeNull());
        const item = document.querySelector('.gs-result') as HTMLElement;
        act(() => { fireEvent.click(item); });
        expect(document.querySelector('.ficha-falsa')).not.toBeNull();
        expect(newEpisodes.has('7', '200')).toBe(false);
    });
});
