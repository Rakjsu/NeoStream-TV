// @vitest-environment jsdom
//
// #94/#46/#95 — o que a revisão achou no retrato da Home: carga em voo na
// troca de perfil, lista que falha ou trava com o retrato na tela, foco que
// seguia o índice, capa que não era tentada de novo, Top 10 do retrato depois
// de apagar o histórico, selo que voltava e quota cheia.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import type { LiveStream, Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { newEpisodes } from '../services/catalogExtras';
import { usageStats } from '../services/usageStats';
import { resetGroup } from '../services/dataReset';
import { homeSnapshot } from '../services/homeSnapshot';
import { Home } from './Home';

vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: ({ contentType, contentData }: { contentType: string; contentData: { name: string; plot?: string } }) => (
        <div className="ficha-falsa" data-tipo={contentType}>{contentData.name}|{contentData.plot ?? ''}</div>
    ),
}));

const tecla = (keyCode: number) => act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
});
const BAIXO = 40;
const DIREITA = 39;

const canais = [{ stream_id: 1, name: 'Canal', category_id: '1' }] as unknown as LiveStream[];
const filmesDe = (n: number, ate = 0, icone = (i: number) => `f${i}.jpg`) => Array.from({ length: n }, (_, k) => {
    const i = k + 1 + ate;
    return { stream_id: i, name: `Filme ${i}`, stream_icon: icone(i), category_id: '1', added: String(1000 + i), plot: `sinopse ${i}` };
}) as unknown as VODStream[];
const serieDe = (lm: string) => ({
    series_id: 901, name: 'Série 901', cover: 's.jpg', category_id: '2', last_modified: lm, plot: 'sinopse s',
}) as unknown as Series;

const nomes = (secao: string) => Array.from(document.querySelectorAll(`#${secao} .card-title`)).map(t => t.textContent);
const contadores = () => Array.from(document.querySelectorAll('.stat-card .stat-value')).map(t => t.textContent);
const focados = () => Array.from(document.querySelectorAll('.tv-focused')).map(e => e.querySelector('.card-title')?.textContent ?? e.textContent);
const chavesGravadas = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);
const guardadoTudo = () => chavesGravadas().map(k => localStorage.getItem(k)).join('');
const montar = () => render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
const pendente = <T,>() => { let ok!: (v: T) => void; const p = new Promise<T>(r => { ok = r; }); return { p, ok }; };
const espera = (ms = 0) => act(() => new Promise<void>(r => setTimeout(r, ms)));

function gravarPerfis(ativo: string) {
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [
            { id: 'default', name: 'A', isKids: false, avatar: 'a', createdAt: '' },
            { id: 'kid', name: 'K', isKids: true, avatar: 'k', createdAt: '' },
        ],
        activeProfileId: ativo,
    }));
}
async function abrirUmaVez() {
    const r = montar();
    await waitFor(() => expect(chavesGravadas().some(k => k.startsWith('neostream_catalog_cache_home'))).toBe(true));
    r.unmount();
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmesDe(6));
    vi.spyOn(api, 'getSeries').mockResolvedValue([serieDe('100')]);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('Home — troca de perfil com a carga em voo', () => {
    it('a Home adulta que desmonta não grava catálogo sem filtro no retrato do Kids', async () => {
        gravarPerfis('default');
        const lenta = pendente<VODStream[]>();
        vi.spyOn(api, 'getVODStreams').mockReturnValue(lenta.p);
        const adulta = montar();
        adulta.unmount();
        gravarPerfis('kid');
        vi.spyOn(api, 'getVodCategories').mockReturnValue(new Promise<never>(() => {}));
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
        montar();
        lenta.ok(filmesDe(6).map(f => ({ ...f, name: `ADULTO ${f.stream_id}` })));
        await espera(20);
        expect(guardadoTudo()).not.toContain('ADULTO');
        cleanup();
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<never>(() => {}));
        montar();
        expect(nomes('home-movies')).toEqual([]);
    });
});

describe('Home — lista que falha ou trava com o retrato na tela', () => {
    it('as três falhando: contadores e fileiras do retrato ficam, só o aviso aparece', async () => {
        await abrirUmaVez();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        for (const f of ['getLiveStreams', 'getVODStreams', 'getSeries'] as const) {
            vi.spyOn(api, f).mockRejectedValue(new Error('rede caiu'));
        }
        montar();
        expect(contadores()).toEqual(['1', '6', '1']);
        await waitFor(() => expect(document.querySelector('.home-load-error')).not.toBeNull());
        expect(contadores()).toEqual(['1', '6', '1']);
        expect(nomes('home-movies')).toHaveLength(6);
        expect(nomes('home-series')).toHaveLength(1);
    });

    it('só as séries falhando: o contador e a fileira de séries do retrato ficam', async () => {
        await abrirUmaVez();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(api, 'getSeries').mockRejectedValue(new Error('falhou'));
        montar();
        await waitFor(() => expect(document.querySelector('.home-load-error')).not.toBeNull());
        expect(contadores()).toEqual(['1', '6', '1']);
        expect(nomes('home-series')).toEqual(['Série 901']);
    });

    it('uma lista que trava não segura as outras: canais e filmes aparecem na hora', async () => {
        vi.spyOn(api, 'getSeries').mockReturnValue(new Promise<never>(() => {}));
        montar();
        await waitFor(() => expect(contadores().slice(0, 2)).toEqual(['1', '6']));
        expect(contadores()[2]).toBe('...');
        expect(nomes('home-movies')).toHaveLength(6);
    });
});

describe('Home — foco ao trocar o retrato pela lista', () => {
    async function comRetratoFocadoEmFilmes(indice: number) {
        await abrirUmaVez();
        const nova = pendente<VODStream[]>();
        vi.spyOn(api, 'getVODStreams').mockReturnValue(nova.p);
        montar();
        // stats -> recommendations -> series -> movies (a ordem das fileiras do retrato)
        await waitFor(() => expect(nomes('home-movies')).toHaveLength(6));
        const secoes = Array.from(document.querySelectorAll('#home-movies, #home-series, #home-recommendations, #home-seed, #home-top10, #home-newepisodes')).map(e => e.id);
        for (let i = 0; i < secoes.length; i++) tecla(BAIXO);
        for (let i = 0; i < indice; i++) tecla(DIREITA);
        return nova;
    }

    it('filme novo no topo: o foco segue o mesmo título', async () => {
        const nova = await comRetratoFocadoEmFilmes(0);
        expect(focados()).toEqual(['Filme 6']);
        await act(async () => { nova.ok([...filmesDe(6), ...filmesDe(2, 6)]); });
        await waitFor(() => expect(nomes('home-movies')[0]).toBe('Filme 8'));
        expect(focados()).toEqual(['Filme 6']);
    });

    it('fileira que encolhe: o foco cai no último card, não some', async () => {
        const nova = await comRetratoFocadoEmFilmes(5);
        expect(focados()).toEqual(['Filme 1']);
        await act(async () => { nova.ok(filmesDe(3, 3)); });
        await waitFor(() => expect(nomes('home-movies')).toHaveLength(3));
        // o Filme 1 saiu: o foco fica no novo fim da fileira
        expect(focados()).toEqual(['Filme 4']);
    });

    it('fileira que some: o foco vai para a seção que ocupa o lugar e o OK segue funcionando', async () => {
        const nova = await comRetratoFocadoEmFilmes(2);
        await act(async () => { nova.ok([]); });
        await waitFor(() => expect(document.querySelector('#home-movies')).toBeNull());
        expect(focados()).toHaveLength(1);
        expect(focados()[0]).toContain('TV ao Vivo');
    });
});

describe('Home — capa e Recomendados', () => {
    it('a capa que falhou volta quando a lista traz outro endereço', async () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmesDe(6, 0, i => `http://velho/f${i}.jpg`));
        await abrirUmaVez();
        const nova = pendente<VODStream[]>();
        vi.spyOn(api, 'getVODStreams').mockReturnValue(nova.p);
        montar();
        const imgs = Array.from(document.querySelectorAll('#home-movies img'));
        expect(imgs).toHaveLength(6);
        act(() => { imgs.forEach(i => i.dispatchEvent(new Event('error'))); });
        expect(document.querySelectorAll('#home-movies img')).toHaveLength(0);
        await act(async () => { nova.ok(filmesDe(6, 0, i => `http://novo/f${i}.jpg`)); });
        await waitFor(() => expect(document.querySelectorAll('#home-movies img')).toHaveLength(6));
    });

    it('depois que a lista chega, a ficha de um Recomendado tem a sinopse', async () => {
        progressService.saveMovie({ id: '1', name: 'Filme 1', poster: '', time: 600, duration: 7200 });
        await abrirUmaVez();
        montar();
        await waitFor(() => expect(contadores()[1]).toBe('6'));
        await espera(10);
        const primeiro = document.querySelector('#home-recommendations .content-card') as HTMLElement;
        expect(primeiro).not.toBeNull();
        act(() => primeiro.click());
        expect(document.querySelector('.ficha-falsa')?.textContent).toMatch(/\|sinopse \d/);
    });
});

describe('Home — Top 10 e selo do retrato', () => {
    it('histórico apagado nas Configurações: o Top 10 antigo não volta', async () => {
        usageStats.record('movie', 'Filme 3', 600);
        await abrirUmaVez();
        cleanup();
        montar();
        await waitFor(() => expect(nomes('home-top10')).toEqual(['Filme 3']));
        cleanup();
        resetGroup('progresso');
        montar();
        await waitFor(() => expect(contadores()[1]).toBe('6'));
        await espera(10);
        expect(document.querySelector('#home-top10')).toBeNull();
    });

    it('série aberta pelo retrato: o selo não volta quando a lista traz um last_modified mais novo', async () => {
        progressService.saveSeries({
            seriesId: '901', seriesName: 'Série 901', poster: 's.jpg', season: 1, episode: 1,
            episodeId: '901-e1', time: 600, duration: 2700,
        });
        newEpisodes.seed([{ seriesId: '901', lastModified: '100' }]);
        vi.spyOn(api, 'getSeries').mockResolvedValue([serieDe('200')]);
        await abrirUmaVez();
        const nova = pendente<Series[]>();
        vi.spyOn(api, 'getSeries').mockReturnValue(nova.p);
        montar();
        const card = document.querySelector('#home-newepisodes .content-card') as HTMLElement;
        expect(card).not.toBeNull();
        act(() => card.click());
        await act(async () => { nova.ok([serieDe('300')]); });
        await espera(10);
        expect(newEpisodes.has('901', '300')).toBe(false);
    });

    it('abrir a ficha pelo retrato não recua a marca já gravada', async () => {
        newEpisodes.seed([{ seriesId: '901', lastModified: '200' }]);
        vi.spyOn(api, 'getSeries').mockResolvedValue([serieDe('100')]);
        progressService.saveSeries({
            seriesId: '901', seriesName: 'Série 901', poster: 's.jpg', season: 1, episode: 1,
            episodeId: '901-e1', time: 600, duration: 2700,
        });
        await abrirUmaVez();
        const nova = pendente<Series[]>();
        vi.spyOn(api, 'getSeries').mockReturnValue(nova.p);
        montar();
        const card = document.querySelector('#home-series .content-card') as HTMLElement;
        act(() => card.click());
        await act(async () => { nova.ok([serieDe('200')]); });
        await espera(10);
        expect(newEpisodes.has('901', '200')).toBe(false);
    });
});

describe('homeSnapshot — quota', () => {
    it('sem espaço, não apaga o catálogo guardado da TV ao vivo para guardar o retrato', () => {
        const fake = installFakeStorage(4000);
        localStorage.setItem('neostream_catalog_cache_live', 'x'.repeat(1500));
        // sobra pouco: o retrato (dezenas de cards) não cabe
        localStorage.setItem('enchimento', 'y'.repeat(4000 / 2 - fake.used() / 2 - 60));
        homeSnapshot.write({
            kids: false, tv: true, vod: true, counts: { live: 1, vod: 1, series: 1 },
            recentMovies: filmesDe(30), recentSeries: [], recommendations: [], seedRow: null, topItems: [], newEpisodesList: [],
        });
        expect(localStorage.getItem('neostream_catalog_cache_live')).not.toBeNull();
        expect(localStorage.getItem('neostream_catalog_cache_home_default')).toBeNull();
    });
});
