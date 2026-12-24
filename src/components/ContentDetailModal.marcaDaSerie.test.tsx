// @vitest-environment jsdom
//
// #95 (resto) — com a TV ligada há mais de 5 min a lista de séries já saiu da
// memória (Favoritos e Minha Lista não a recarregam). A ficha baixa o
// get_series_info de qualquer jeito, e o last_modified vem nele: abrir a série
// tem de tirar o selo NOVOS EPS mesmo sem a lista.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { newEpisodes } from '../services/catalogExtras';
import { ContentDetailModal } from './ContentDetailModal';
import type { SeriesInfo } from '../types';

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

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(console, 'error').mockImplementation(() => { /* ruído de rede */ });
    newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('ficha de série sem a lista de séries na memória', () => {
    it('o last_modified do get_series_info tira o selo NOVOS EPS', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue({
            info: { series_id: 7, name: 'S', last_modified: '200' },
            seasons: {},
            episodes: { '1': [{ id: '71', episode_num: 1, title: 'E1', container_extension: 'mp4', info: {} }] },
        } as unknown as SeriesInfo);
        expect(newEpisodes.has('7', '200')).toBe(true);
        render(
            <ContentDetailModal
                isOpen onClose={() => { /* */ }} contentId="7" contentType="series"
                contentData={{ name: 'S', cover: '' }} onPlay={() => { /* */ }}
            />
        );
        await waitFor(() => expect(newEpisodes.has('7', '200')).toBe(false));
    });
});
