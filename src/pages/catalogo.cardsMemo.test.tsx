// @vitest-environment jsdom
//
// T022: cada seta do D-pad re-renderizava TODOS os cards montados (até 96) e
// cada um refazia as regex de tag; em Séries, ainda relia o localStorage por
// card. Agora o card é React.memo e só `focado` muda: numa seta renderizam os
// DOIS cards que mudaram de foco, não a grade.
//
// O contador está na moldura da capa (PosterPreguicoso): ela é filha do card, e
// só renderiza quando o card renderiza. Tudo pelo controle; só a rede é dublê.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { installFakeStorage } from '../testing/fakeStorage';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import * as vodVariants from '../services/vodVariants';
import { newEpisodes } from '../services/catalogExtras';
import { storage } from '../services/storage';
import type { Category, LiveStream, Series as SeriesType, VODStream } from '../types';

let moldurasRenderizadas = 0;
vi.mock('../components/PosterPreguicoso', () => ({
    PosterPreguicoso: (props: { className: string; children?: React.ReactNode }) => {
        moldurasRenderizadas++;
        return <div className={props.className}>{props.children}</div>;
    },
}));

import { Movies } from './Movies';
import { Series } from './Series';
import { LiveTV } from './LiveTV';

const TOTAL = 40;
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }];
const nome = (i: number) => `Titulo ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} DUB`;

const filme = (i: number) => ({
    num: i, name: nome(i), stream_type: 'movie', stream_id: i + 1, stream_icon: '', container_extension: 'mp4', custom_sid: '',
    direct_source: '', added: '0', category_id: '1', rating: '7', rating_5based: 3.5, backdrop_path: [],
    youtube_trailer: '', episode_run_time: '', cover: '', plot: '', cast: '',
}) as unknown as VODStream;
const serie = (i: number): SeriesType => ({
    num: i, name: nome(i), series_id: i + 1, cover: '', plot: '', cast: '', director: '', genre: '', release_date: '2021-01-01',
    last_modified: '5000', rating: '7', rating_5based: 3.5, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
    category_id: '1', tmdb_id: '',
});
const canal = (i: number): LiveStream => ({
    num: i, name: nome(i), stream_type: 'live', stream_id: i + 1, stream_icon: '', epg_channel_id: '', added: '', category_id: '1',
    custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
});
const lista = <T,>(f: (i: number) => T) => Array.from({ length: TOTAL }, (_, i) => f(i));

const TELAS = [
    { nome: 'Filmes', ui: () => <Movies />, card: '.movie-card', prepara: () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(lista(filme));
        vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    } },
    { nome: 'Séries', ui: () => <Series />, card: '.series-card', prepara: () => {
        vi.spyOn(api, 'getSeries').mockResolvedValue(lista(serie));
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
        // Séries seguidas, com baseline: cada uma custava uma leitura do localStorage por card
        for (let i = 0; i < 10; i++) storage.addFavorite({ id: String(i + 1), type: 'series', title: nome(i) });
        newEpisodes.seed(lista(serie).map(s => ({ seriesId: String(s.series_id), lastModified: '1000' })));
    } },
    { nome: 'TV ao vivo', ui: () => <LiveTV />, card: '.channel-card', prepara: () => {
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue(lista(canal));
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
        vi.spyOn(api, 'getLiveStreamUrl').mockReturnValue('http://provedor.invalid/live/1.ts');
    } },
];

async function tecla(key: string) {
    await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await Promise.resolve();
    });
}

beforeEach(() => {
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
    installFakeStorage();
    sessionStorage.clear();
    moldurasRenderizadas = 0;
});
afterEach(async () => {
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

describe.each(TELAS)('$nome: uma seta re-renderiza só os cards que mudaram (T022)', (t) => {
    it('→ renderiza o card que perdeu o foco e o que ganhou, não a grade inteira', async () => {
        t.prepara();
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: vi.fn<(zone: FocusZone) => void>() }}>
                {t.ui()}
            </FocusContext.Provider>,
        );
        await waitFor(() => expect(document.querySelectorAll(t.card).length).toBeGreaterThan(10));
        await waitFor(() => expect(document.querySelector(`${t.card}.tv-focused`)).not.toBeNull());
        // a página assenta (cache, efeitos da carga) antes de medir
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
        const montados = document.querySelectorAll(t.card).length;

        const antes = moldurasRenderizadas;
        await tecla('ArrowRight');
        expect(document.querySelectorAll(`${t.card}.tv-focused`)).toHaveLength(1);
        expect(moldurasRenderizadas - antes, `renderizou ${moldurasRenderizadas - antes} de ${montados} cards`)
            .toBeLessThanOrEqual(2);
    });
});

describe('o que cada card refazia a cada seta', () => {
    it('Filmes: as regex de tag não rodam numa seta', async () => {
        TELAS[0].prepara();
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: vi.fn<(zone: FocusZone) => void>() }}>
                <Movies />
            </FocusContext.Provider>,
        );
        await waitFor(() => expect(document.querySelectorAll('.movie-card').length).toBeGreaterThan(10));
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
        const tagsOf = vi.spyOn(vodVariants, 'tagsOf');
        await tecla('ArrowRight');
        expect(tagsOf.mock.calls.length).toBeLessThanOrEqual(2);
    });

    it('Séries: o selo de episódios novos não relê o localStorage numa seta', async () => {
        TELAS[1].prepara();
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: vi.fn<(zone: FocusZone) => void>() }}>
                <Series />
            </FocusContext.Provider>,
        );
        await waitFor(() => expect(document.querySelectorAll('.series-card').length).toBeGreaterThan(10));
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
        const has = vi.spyOn(newEpisodes, 'has');
        await tecla('ArrowRight');
        expect(has).not.toHaveBeenCalled();
    });
});
