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

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
    expect(newEpisodes.has('7', '200')).toBe(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('ficha de série aberta fora da Home apaga o selo NOVOS EPS', () => {
    it('Favoritos', () => {
        vi.spyOn(api, 'serieJaCarregada').mockReturnValue(SERIE);
        storage.addFavorite({ id: '7', type: 'series', title: 'Serie Seguida' });
        render(<FocusContext.Provider value={foco}><Favorites /></FocusContext.Provider>);
        act(() => { fireEvent.click(document.querySelector('.cards-grid .card') as HTMLElement); });
        expect(document.querySelector('.ficha-falsa')).not.toBeNull();
        expect(newEpisodes.has('7', '200')).toBe(false);
    });

    it('Minha Lista', () => {
        vi.spyOn(api, 'serieJaCarregada').mockReturnValue(SERIE);
        storage.addWatchLater({ id: '7', type: 'series', title: 'Serie Seguida' });
        render(<FocusContext.Provider value={foco}><MyList /></FocusContext.Provider>);
        act(() => { fireEvent.click(document.querySelector('.cards-grid .card') as HTMLElement); });
        expect(document.querySelector('.ficha-falsa')).not.toBeNull();
        expect(newEpisodes.has('7', '200')).toBe(false);
    });

    it('sem lista na memória não inventa marca: o selo continua', () => {
        vi.spyOn(api, 'serieJaCarregada').mockReturnValue(undefined);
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
