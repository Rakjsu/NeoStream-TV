// @vitest-environment jsdom
//
// #95 (resto) — a busca global é um overlay: a Home ou Séries seguem montadas
// por baixo. Abrir a série pela busca gravava a marca, mas o card seguia com o
// selo NOVOS EPS até a pessoa trocar de página.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import type { Series as SerieTipo, Category } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { newEpisodes } from '../services/catalogExtras';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import { FocusContext } from '../contexts/FocusContext';
import { GlobalSearch } from '../components/GlobalSearch';
import { Home } from './Home';
import { Series } from './Series';

vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: ({ contentType }: { contentType: string }) => <div className="ficha-falsa">{contentType}</div>,
}));

const SERIE = {
    series_id: 7, name: 'Serie Seguida', cover: 'c.jpg', category_id: '1',
    last_modified: '200', plot: '', genre: '', rating: '', release_date: '',
} as unknown as SerieTipo;
const foco = { focusZone: 'content' as const, setFocusZone: () => { /* não interessa */ } };

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    clearSearchCatalogCache();
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([SERIE]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue([] as Category[]);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([] as Category[]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([{ category_id: '1', category_name: 'Todas', parent_id: 0 }] as Category[]);
    progressService.saveSeries({
        seriesId: '7', seriesName: 'Serie Seguida', poster: 'c.jpg', season: 1, episode: 1,
        episodeId: '7-e1', time: 600, duration: 2700,
    });
    newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

async function abrirSeriePelaBusca(): Promise<void> {
    const campo = document.querySelector('.gs-input') as HTMLInputElement;
    await waitFor(() => expect(campo).not.toBeNull());
    act(() => { fireEvent.change(campo, { target: { value: 'serie seg' } }); });
    await waitFor(() => expect(document.querySelector('.gs-result')).not.toBeNull());
    act(() => { fireEvent.click(document.querySelector('.gs-result') as HTMLElement); });
    expect(document.querySelector('.ficha-falsa')).not.toBeNull();
}

describe('página montada por baixo da busca global', () => {
    it('Home: abrir a série pela busca tira o selo NOVOS EPS do card', async () => {
        render(
            <FocusContext.Provider value={foco}>
                <Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />
                <GlobalSearch onClose={() => { /* não interessa */ }} />
            </FocusContext.Provider>
        );
        await waitFor(() => expect(document.querySelector('.new-episodes-badge')).not.toBeNull());
        await abrirSeriePelaBusca();
        await waitFor(() => expect(document.querySelector('.new-episodes-badge')).toBeNull());
    });

    it('Séries: abrir a série pela busca tira o selo NOVOS EPS do card', async () => {
        render(
            <FocusContext.Provider value={foco}>
                <Series />
                <GlobalSearch onClose={() => { /* não interessa */ }} />
            </FocusContext.Provider>
        );
        await waitFor(() => expect(document.body.textContent).toContain('NOVOS EPS'));
        await abrirSeriePelaBusca();
        await waitFor(() => expect(document.querySelector('.series-card')?.textContent ?? '').not.toContain('NOVOS EPS'));
    });
});
