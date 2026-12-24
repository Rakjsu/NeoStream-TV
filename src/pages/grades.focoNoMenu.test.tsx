// @vitest-environment jsdom
//
// Item 73: com o foco no menu lateral, o card da grade continuava aceso junto
// do item do menu. Os dois com o mesmo anel de 4px na mesma cor: de longe não
// dava para saber qual valia. Cada tela é montada DE VERDADE nas duas zonas.
import React, { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, act, fireEvent } from '@testing-library/react';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { installFakeStorage } from '../testing/fakeStorage';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import type { Category, LiveStream, Series as SeriesType, VODStream } from '../types';
import { LiveTV } from './LiveTV';
import { Movies } from './Movies';
import { Series } from './Series';
import { MyList } from './MyList';
import { Favorites } from './Favorites';

const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Todos', parent_id: 0 } as Category];
const canal = { num: 1, name: 'Canal 1', stream_type: 'live', stream_id: 1, stream_icon: '', epg_channel_id: '', added: '', category_id: '1', custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0 } as unknown as LiveStream;
const filme = { num: 1, name: 'Filme 1', stream_type: 'movie', stream_id: 1, stream_icon: '', container_extension: 'mp4', custom_sid: '', direct_source: '', added: '0', category_id: '1', rating: '7', rating_5based: 3.5, backdrop_path: [], youtube_trailer: '', episode_run_time: '', cover: '', plot: '', cast: '' } as unknown as VODStream;
const serie: SeriesType = { num: 1, name: 'Serie 1', series_id: 1, cover: '', plot: '', cast: '', director: '', genre: '', release_date: '2021-01-01', last_modified: '0', rating: '7', rating_5based: 3.5, backdrop_path: [], youtube_trailer: '', episode_run_time: '', category_id: '1', tmdb_id: '' };

const TELAS: Array<{ nome: string; ui: () => React.ReactElement; pronta: string; prepara?: () => void }> = [
    { nome: 'TV ao vivo', ui: () => <LiveTV />, pronta: '.channel-card' },
    { nome: 'Filmes', ui: () => <Movies />, pronta: '.movie-card' },
    { nome: 'Séries', ui: () => <Series />, pronta: '.series-card' },
    { nome: 'Minha Lista', ui: () => <MyList />, pronta: '.card', prepara: () => storage.addWatchLater({ id: '1', type: 'movie', title: 'Item' }) },
    { nome: 'Favoritos', ui: () => <Favorites />, pronta: '.card', prepara: () => storage.addFavorite({ id: '1', type: 'movie', title: 'Item' }) },
];

// Zona com estado de verdade: a seta para a esquerda no topo da tela troca a zona.
function ZonaComEstado({ inicial, children }: { inicial: FocusZone; children: React.ReactNode }) {
    const [focusZone, setFocusZone] = useState<FocusZone>(inicial);
    return <FocusContext.Provider value={{ focusZone, setFocusZone }}>{children}</FocusContext.Provider>;
}

async function montar(zona: FocusZone, t: (typeof TELAS)[number]): Promise<void> {
    render(
        <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => { /* não interessa */ } }}>
            {t.ui()}
        </FocusContext.Provider>
    );
    await waitFor(() => expect(document.querySelector(t.pronta)).not.toBeNull());
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([canal]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([filme]);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getSeries').mockResolvedValue([serie]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getShortEpg').mockResolvedValue({ epg_listings: [] });
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe.each(TELAS)('$nome: um só realce na tela', (t) => {
    it('com o foco no conteúdo, o card da grade está aceso', async () => {
        t.prepara?.();
        await montar('content', t);
        expect(document.querySelectorAll('.tv-focused').length).toBeGreaterThan(0);
    });

    it('com o foco no menu lateral, nada da tela fica aceso', async () => {
        t.prepara?.();
        await montar('sidebar', t);
        expect(document.querySelectorAll('.tv-focused')).toHaveLength(0);
    });
});

describe.each(TELAS)('$nome: indo ao menu pela barra do topo', (t) => {
    it('seta para cima e para a esquerda: só o menu fica aceso', async () => {
        t.prepara?.();
        render(<ZonaComEstado inicial="content">{t.ui()}</ZonaComEstado>);
        await waitFor(() => expect(document.querySelector(t.pronta)).not.toBeNull());
        const tecla = (key: string, keyCode: number) => act(() => { fireEvent.keyDown(document, { key, keyCode }); });
        tecla('ArrowUp', 38);
        tecla('ArrowUp', 38);
        tecla('ArrowLeft', 37);
        tecla('ArrowLeft', 37);
        await waitFor(() => expect(document.querySelectorAll('.tv-focused')).toHaveLength(0));
    });
});
