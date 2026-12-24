// @vitest-environment jsdom
//
// O menu de contexto (🟡) de Filmes e de Séries é um componente só (item 88):
// as duas telas precisam continuar abrindo, andando com ↑↓, fechando com ← e
// Voltar, e executando com OK. A página roda de verdade e tudo sai pelo controle.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { installFakeStorage } from '../testing/fakeStorage';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import type { Category, Series as SeriesType, VODStream } from '../types';
import { Movies } from './Movies';
import { Series } from './Series';

const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }];
const filme = {
    num: 1, name: 'Alfa', stream_type: 'movie', stream_id: 1, stream_icon: '', container_extension: 'mp4', custom_sid: '',
    direct_source: '', added: '0', category_id: '1', rating: '7', rating_5based: 3.5, backdrop_path: [],
    youtube_trailer: '', episode_run_time: '', cover: '', plot: '', cast: '',
} as unknown as VODStream;
const serie: SeriesType = {
    num: 1, name: 'Alfa', series_id: 1, cover: '', plot: '', cast: '', director: '', genre: '', release_date: '2021-01-01',
    last_modified: '0', rating: '7', rating_5based: 3.5, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
    category_id: '1', tmdb_id: '',
};

const TELAS = [
    { nome: 'Filmes', ui: () => <Movies />, card: '.movie-card', tipo: 'movie' as const, acoes: 3, prepara: () => {
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([filme]);
        vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    } },
    { nome: 'Séries', ui: () => <Series />, card: '.series-card', tipo: 'series' as const, acoes: 2, prepara: () => {
        vi.spyOn(api, 'getSeries').mockResolvedValue([serie]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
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
});
afterEach(async () => {
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

describe.each(TELAS)('$nome: menu de contexto pelo controle', (t) => {
    const itens = () => Array.from(document.querySelectorAll('.context-item')).map(el => el.textContent);
    const focado = () => document.querySelector('.context-item.tv-focused')?.textContent ?? null;

    async function montarEAbrir() {
        t.prepara();
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: vi.fn<(zone: FocusZone) => void>() }}>
                {t.ui()}
            </FocusContext.Provider>,
        );
        await waitFor(() => expect(document.querySelector(`${t.card}.tv-focused`)).not.toBeNull());
        await tecla('ColorF2Yellow');
        expect(document.querySelector('.context-title')?.textContent).toBe('Alfa');
    }

    it('🟡 abre no primeiro item, ↑↓ andam e param nas pontas', async () => {
        await montarEAbrir();
        expect(itens()).toHaveLength(t.acoes);
        expect(focado()).toBe(itens()[0]);
        await tecla('ArrowUp');
        expect(focado()).toBe(itens()[0]);
        for (let i = 0; i < t.acoes + 1; i++) await tecla('ArrowDown');
        expect(focado()).toBe(itens()[t.acoes - 1]);
    });

    it('← e Voltar fecham sem executar nada', async () => {
        await montarEAbrir();
        await tecla('ArrowLeft');
        expect(document.querySelector('.context-menu')).toBeNull();
        await tecla('ColorF2Yellow');
        expect(document.querySelector('.context-menu')).not.toBeNull();
        await tecla('XF86Back');
        expect(document.querySelector('.context-menu')).toBeNull();
        expect(storage.isFavorite('1', t.tipo)).toBe(false);
    });

    it('OK executa a ação do foco e fecha; ao reabrir o foco volta ao primeiro item', async () => {
        await montarEAbrir();
        await tecla('Enter'); // ❤️ Favoritar
        expect(document.querySelector('.context-menu')).toBeNull();
        expect(storage.isFavorite('1', t.tipo)).toBe(true);
        await tecla('ColorF2Yellow');
        expect(itens()[0]).toContain('Remover dos favoritos');
        expect(focado()).toBe(itens()[0]);
    });
});
