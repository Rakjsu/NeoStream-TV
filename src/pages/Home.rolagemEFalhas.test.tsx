// @vitest-environment jsdom
//
// Ajustes da revisão (#94/#46/#95): fileira que entra ACIMA do card focado
// empurrava o realce para fora da tela; série aberta pelo retrato saía da
// fileira de Novos Episódios; resposta 200 que não é lista contava como sucesso.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import type { LiveStream, Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { newEpisodes } from '../services/catalogExtras';
import { Home } from './Home';

vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: ({ contentData }: { contentData: { name: string } }) => <div className="ficha-falsa">{contentData.name}</div>,
}));

const tecla = (keyCode: number) => act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
});
const BAIXO = 40;
const canais = [{ stream_id: 1, name: 'Canal', category_id: '1' }] as unknown as LiveStream[];
const filmes = Array.from({ length: 6 }, (_, k) => ({
    stream_id: k + 1, name: `Filme ${k + 1}`, stream_icon: 'f.jpg', category_id: '1', added: String(1000 + k),
})) as unknown as VODStream[];
const serie = (id: number, lm: string) => ({ series_id: id, name: `Série ${id}`, cover: 's.jpg', category_id: '2', last_modified: lm }) as unknown as Series;
const nomes = (secao: string) => Array.from(document.querySelectorAll(`#${secao} .card-title`)).map(t => t.textContent);
const contadores = () => Array.from(document.querySelectorAll('.stat-card .stat-value')).map(t => t.textContent);
const montar = () => render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
const pendente = <T,>() => { let ok!: (v: T) => void; const p = new Promise<T>(r => { ok = r; }); return { p, ok }; };
const espera = (ms = 0) => act(() => new Promise<void>(r => setTimeout(r, ms)));
const chaves = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);
async function abrirUmaVez() {
    const r = montar();
    await waitFor(() => expect(chaves().some(k => k.startsWith('neostream_catalog_cache_home'))).toBe(true));
    r.unmount();
}

let rolados: Element[];
beforeEach(() => {
    installFakeStorage();
    rolados = [];
    Element.prototype.scrollIntoView = function (this: Element) { rolados.push(this); };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeries').mockResolvedValue([serie(901, '100')]);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('Home — rolagem quando chegam fileiras acima do foco', () => {
    it('foco em Filmes Recentes, séries chegam depois: o card focado volta para a tela', async () => {
        const lenta = pendente<Series[]>();
        vi.spyOn(api, 'getSeries').mockReturnValue(lenta.p);
        montar();
        await waitFor(() => expect(nomes('home-movies')).toHaveLength(6));
        tecla(BAIXO); // stats -> movies
        const antes = rolados.length;
        await act(async () => { lenta.ok([serie(901, '100')]); });
        await waitFor(() => expect(nomes('home-series')).toHaveLength(1));
        const card = document.querySelector('.tv-focused') as HTMLElement;
        expect(card.closest('#home-movies')).not.toBeNull();
        expect(rolados.slice(antes)).toContain(card);
    });

    it('foco em Acesso Rápido, séries chegam depois: o card focado volta para a tela', async () => {
        const lenta = pendente<Series[]>();
        vi.spyOn(api, 'getSeries').mockReturnValue(lenta.p);
        montar();
        await waitFor(() => expect(nomes('home-movies')).toHaveLength(6));
        tecla(BAIXO); tecla(BAIXO); // stats -> movies -> quick
        const antes = rolados.length;
        await act(async () => { lenta.ok([serie(901, '100')]); });
        await waitFor(() => expect(nomes('home-series')).toHaveLength(1));
        const card = document.querySelector('.tv-focused') as HTMLElement;
        expect(card.closest('#home-quick')).not.toBeNull();
        expect(rolados.slice(antes)).toContain(card);
    });
});

describe('Home — resposta que não é lista', () => {
    it('séries null: aviso aparece e o retrato bom não é regravado', async () => {
        await abrirUmaVez();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(api, 'getSeries').mockResolvedValue(null as unknown as Series[]);
        montar();
        await waitFor(() => expect(document.querySelector('.home-load-error')).not.toBeNull());
        expect(contadores()).toEqual(['1', '6', '1']);
        cleanup();
        vi.spyOn(api, 'getSeries').mockReturnValue(new Promise<never>(() => {}));
        montar();
        expect(contadores()).toEqual(['1', '6', '1']);
        expect(nomes('home-series')).toEqual(['Série 901']);
    });

    it('canais devolvem objeto de erro: a Home não quebra e avisa', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue({ user_info: { auth: 0 } } as unknown as LiveStream[]);
        montar();
        await waitFor(() => expect(document.querySelector('.home-load-error')).not.toBeNull());
        expect(contadores()[1]).toBe('6');
    });
});

describe('Home — Novos Episódios com a ficha aberta pelo retrato', () => {
    it('a série aberta fica na fileira quando a lista chega', async () => {
        for (const id of [901, 902]) {
            progressService.saveSeries({
                seriesId: String(id), seriesName: `Série ${id}`, poster: 's.jpg', season: 1, episode: 1,
                episodeId: `${id}-e1`, time: 600, duration: 2700,
            });
        }
        newEpisodes.seed([{ seriesId: '901', lastModified: '100' }, { seriesId: '902', lastModified: '100' }]);
        vi.spyOn(api, 'getSeries').mockResolvedValue([serie(901, '200'), serie(902, '200')]);
        await abrirUmaVez();
        const nova = pendente<Series[]>();
        vi.spyOn(api, 'getSeries').mockReturnValue(nova.p);
        montar();
        expect(nomes('home-newepisodes')).toEqual(['Série 901', 'Série 902']);
        act(() => (document.querySelector('#home-newepisodes .content-card') as HTMLElement).click());
        await act(async () => { nova.ok([serie(901, '200'), serie(902, '200')]); });
        await espera(10);
        expect(nomes('home-newepisodes')).toEqual(['Série 901', 'Série 902']);
    });
});
