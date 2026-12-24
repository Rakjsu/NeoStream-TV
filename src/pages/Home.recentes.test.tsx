// @vitest-environment jsdom
//
// #47 — "Séries Recentes" mostrava as 15 PRIMEIRAS do catálogo. A chave era
// `new Date(last_modified)`, que dá NaN para o epoch em texto ("1723900000",
// o formato comum do Xtream): todas empatavam e ficava a ordem do painel.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import type { Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { Home } from './Home';

const serie = (id: number, lastModified: string): Series => ({
    series_id: id, name: `Série ${id}`, cover: `s${id}.jpg`, category_id: '2',
    last_modified: lastModified, plot: '', genre: '', rating: '', release_date: '',
} as unknown as Series);
const filme = (id: number, added: string): VODStream => ({
    stream_id: id, name: `Filme ${id}`, stream_icon: `f${id}.jpg`, category_id: '1', added,
} as unknown as VODStream);

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    // 30 séries na ordem do painel; a mais recente é a ÚLTIMA, e uma delas
    // vem como data ISO para provar que os dois formatos convivem
    vi.spyOn(api, 'getSeries').mockResolvedValue([
        ...Array.from({ length: 29 }, (_, i) => serie(i + 1, String(1_700_000_000 + i * 1000))),
        serie(30, '2026-08-10 14:22:00'),
    ]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(
        Array.from({ length: 30 }, (_, i) => filme(i + 1, String(1_700_000_000 + i * 1000))),
    );
});

afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

const nomes = (secao: string) =>
    Array.from(document.querySelectorAll(`#${secao} .card-title`)).map(t => t.textContent);

describe('Home — fileiras recentes', () => {
    it('Séries Recentes traz as mais novas (epoch em texto e data ISO), não as primeiras do painel', async () => {
        render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
        await waitFor(() => expect(nomes('home-series')).toHaveLength(15));
        // 30 é a ISO de 2026 (a mais nova), depois 29, 28, ... 16
        expect(nomes('home-series')).toEqual(
            ['Série 30', ...Array.from({ length: 14 }, (_, i) => `Série ${29 - i}`)]
        );
    });

    it('Filmes Recentes segue o mesmo critério', async () => {
        render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
        await waitFor(() => expect(nomes('home-movies')).toHaveLength(15));
        expect(nomes('home-movies')[0]).toBe('Filme 30');
    });
});
