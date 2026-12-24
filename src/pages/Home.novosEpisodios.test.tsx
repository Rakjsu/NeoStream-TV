// @vitest-environment jsdom
//
// #95 — o selo NOVOS EPS: (1) a chave era do aparelho, então um perfil abrir
// a ficha apagava o aviso dos outros; (2) só abrir pela fileira Novos
// Episódios limpava o selo, abrir a mesma série por outra fileira não; (3) ao
// voltar da ficha o card seguia com o selo até a Home ser remontada.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import type { Series } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { newEpisodes } from '../services/catalogExtras';
import { Home } from './Home';

vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: ({ contentType }: { contentType: string }) => <div className="ficha-falsa">{contentType}</div>,
}));

const tecla = (keyCode: number) => act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
});
const BAIXO = 40;
const OK = 13;

const SERIE = {
    series_id: 7, name: 'Série Seguida', cover: 'c.jpg', category_id: '2',
    last_modified: '200', plot: '', genre: '', rating: '', release_date: '',
} as unknown as Series;

function trocarPerfil(id: string): void {
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({ activeProfileId: id }));
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([SERIE]);
    progressService.saveSeries({
        seriesId: '7', seriesName: 'Série Seguida', poster: 'c.jpg', season: 1, episode: 1,
        episodeId: '7-e1', time: 600, duration: 2700,
    });
    newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('selo NOVOS EPS', () => {
    it('é por perfil: um perfil que abre a série não apaga o aviso do outro', () => {
        trocarPerfil('ana');
        newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);
        trocarPerfil('principal');
        newEpisodes.seed([{ seriesId: '7', lastModified: '100' }]);

        newEpisodes.markSeen('7', '200');

        expect(newEpisodes.has('7', '200')).toBe(false);
        trocarPerfil('ana');
        expect(newEpisodes.has('7', '200')).toBe(true);
    });

    it('o perfil padrão segue na chave de sempre: quem já tinha o aviso continua com ele', () => {
        // setado no beforeEach sem perfil algum = chave original
        expect(localStorage.getItem('neostream_series_lastmod')).not.toBeNull();
        expect(newEpisodes.has('7', '200')).toBe(true);
    });

    it('ao voltar da ficha aberta pela fileira, o card fica na fileira sem o selo', async () => {
        render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
        await waitFor(() => expect(document.querySelector('.new-episodes-badge')).not.toBeNull());
        // stats -> continue -> newepisodes
        tecla(BAIXO); tecla(BAIXO);
        tecla(OK);
        expect(document.querySelector('.ficha-falsa')).not.toBeNull();
        expect(document.querySelector('.new-episodes-badge')).toBeNull();
        expect(document.querySelectorAll('#home-newepisodes .content-card')).toHaveLength(1);
    });

    it('abrir a ficha da série por OUTRA fileira também limpa o selo', async () => {
        render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
        await waitFor(() => expect(document.querySelector('#home-series .content-card')).not.toBeNull());
        // stats -> continue -> newepisodes -> recommendations -> series
        for (let i = 0; i < 4; i++) tecla(BAIXO);
        tecla(OK);
        expect(document.querySelector('.ficha-falsa')?.textContent).toBe('series');
        expect(newEpisodes.has('7', '200')).toBe(false);
    });
});
