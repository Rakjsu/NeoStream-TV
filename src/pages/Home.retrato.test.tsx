// @vitest-environment jsdom
//
// #94 — a Home esperava baixar canais, filmes e séries inteiros para mostrar
// as fileiras, a cada abertura do app (as outras telas já abrem com a lista
// guardada). Agora a Home guarda o que desenhou e abre com isso na hora.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import type { LiveStream, Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { profileService } from '../services/profileService';
import { Home } from './Home';

const canais = [{ stream_id: 1, name: 'Canal', category_id: '1' }] as unknown as LiveStream[];
const filmes = Array.from({ length: 6 }, (_, i) => ({
    stream_id: i + 1, name: `Filme ${i + 1}`, stream_icon: `f${i + 1}.jpg`, category_id: '1',
    added: String(1000 + i), plot: 'sinopse longa',
})) as unknown as VODStream[];
const series = [{ series_id: 1, name: 'Série', cover: 's.jpg', category_id: '2', last_modified: '5' }] as unknown as Series[];

const nomes = (secao: string) => Array.from(document.querySelectorAll(`#${secao} .card-title`)).map(t => t.textContent);
const contador = () => document.querySelector('.stat-card-vod .stat-value')?.textContent;

function montar() {
    render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
}
/** Primeira abertura (rede boa): grava o retrato. */
async function abrirUmaVez() {
    montar();
    await waitFor(() => expect(contador()).toBe('6'));
    await waitFor(() => expect(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).some(k => k?.startsWith('neostream_catalog_cache_home'))).toBe(true));
    cleanup();
    await new Promise(r => setTimeout(r, 0));
}
function redeTravada() {
    const travada = new Promise<never>(() => {});
    vi.spyOn(api, 'getLiveStreams').mockReturnValue(travada);
    vi.spyOn(api, 'getVODStreams').mockReturnValue(travada);
    vi.spyOn(api, 'getSeries').mockReturnValue(travada);
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeries').mockResolvedValue(series);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('Home — retrato da última vez', () => {
    it('abre com as fileiras e os contadores guardados, sem esperar a rede', async () => {
        await abrirUmaVez();
        redeTravada();
        montar();
        expect(contador()).toBe('6');
        expect(nomes('home-movies')).toHaveLength(6);
        expect(nomes('home-movies')[0]).toBe('Filme 6');
        // o catálogo completo NÃO foi guardado: só o que a Home desenha (sem sinopse)
        const guardado = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join('');
        expect(guardado).not.toContain('sinopse longa');
    });

    it('o que já foi assistido desde então sai das recomendações do retrato', async () => {
        await abrirUmaVez();
        redeTravada();
        progressService.saveMovie({ id: '6', name: 'Filme 6', poster: '', time: 600, duration: 7200 });
        montar();
        expect(nomes('home-recommendations')).not.toContain('Filme 6');
    });

    it('perfil que virou Kids não abre com o retrato adulto', async () => {
        await abrirUmaVez();
        redeTravada();
        vi.spyOn(profileService, 'getActiveProfile').mockReturnValue({ id: 'k', name: 'K', isKids: true } as never);
        for (const f of ['getLiveCategories', 'getVodCategories', 'getSeriesCategories'] as const) {
            vi.spyOn(api, f).mockReturnValue(new Promise<never>(() => {}));
        }
        montar();
        expect(contador()).toBe('...');
        expect(document.querySelector('#home-movies')).toBeNull();
    });

    it('perfil Kids nunca grava o retrato sem passar pelo filtro', async () => {
        vi.spyOn(profileService, 'getActiveProfile').mockReturnValue({ id: 'k', name: 'K', isKids: true } as never);
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([]);
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([{ category_id: '1', category_name: 'ADULTOS' }] as never);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
        montar();
        await waitFor(() => expect(contador()).toBe('0'));
        await new Promise(r => setTimeout(r, 10));
        const guardado = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join('');
        expect(guardado).not.toContain('Filme 1');
    });

    it('as recomendações do retrato não são sorteadas de novo quando a lista chega', async () => {
        await abrirUmaVez();
        let chegar!: (v: VODStream[]) => void;
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<VODStream[]>(r => { chegar = r; }));
        montar();
        const antes = nomes('home-recommendations');
        expect(antes.length).toBeGreaterThan(0);
        chegar(filmes);
        await waitFor(() => expect(document.querySelector('.stat-card-vod .stat-value')?.textContent).toBe('6'));
        expect(nomes('home-recommendations')).toEqual(antes);
    });
});
