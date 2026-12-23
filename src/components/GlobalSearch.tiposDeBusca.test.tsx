// @vitest-environment jsdom
//
// Busca global: o palpite de erro de digitação só entra quando NENHUMA das três
// listas (canais, filmes, séries) achou algo, e 'x men' não vira letras soltas.
// Antes, cada lista fazia o palpite sozinha e os parecidos errados (de canais)
// ficavam ACIMA do resultado certo (de filmes).
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import type { LiveStream, VODStream, Series, Category } from '../types';
import { GlobalSearch } from './GlobalSearch';

const canal = (name: string, i: number) => ({ name, stream_id: i, stream_icon: '', category_id: '1', direct_source: '' }) as unknown as LiveStream;
const filme = (name: string, i: number) => ({ name, stream_id: i, stream_icon: '', category_id: '1', container_extension: 'mp4' }) as unknown as VODStream;
const serie = (name: string, i: number) => ({ name, series_id: i, cover: '', category_id: '1' }) as unknown as Series;
const categorias: Category[] = [{ category_id: '1', category_name: 'Geral', parent_id: 0 } as Category];

beforeEach(() => {
    localStorage.clear();
    clearSearchCatalogCache();
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([
        canal('Globo SP', 1), canal('Hulu TV', 2), canal('FOX Entertainment', 3), canal('MAX Documentarios', 4),
    ]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([
        filme('The Last Samurai', 1), filme('Post Mortem', 2), filme('O Incrível Hulk', 3),
        filme('X-Men: Apocalipse', 4), filme('Vingadores: Ultimato', 5),
    ]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([serie('Lost', 1), serie('Max Experimento', 2)]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearSearchCatalogCache();
    localStorage.clear();
});

async function buscar(texto: string): Promise<string[]> {
    render(<GlobalSearch onClose={() => { /* fechar não importa aqui */ }} />);
    await waitFor(() => { expect(document.body.textContent).toContain('Digite pelo menos 2 letras.'); });
    const input = document.querySelector('.gs-input') as HTMLInputElement;
    act(() => { fireEvent.change(input, { target: { value: texto } }); });
    return Array.from(document.querySelectorAll('.gs-result-name')).map(el => el.textContent || '');
}

describe('GlobalSearch — erro de digitação só quando nada casou', () => {
    it('"lost" mostra só a série, sem parecidos de filmes e canais', async () => {
        expect(await buscar('lost')).toEqual(['Lost']);
    });

    it('"hulk" mostra só o filme, sem o canal Hulu', async () => {
        expect(await buscar('hulk')).toEqual(['O Incrível Hulk']);
    });

    it('"x men" mostra só o X-Men, sem FOX e Max soltos', async () => {
        expect(await buscar('x men')).toEqual(['X-Men: Apocalipse']);
    });

    it('"vingadres" (nada casa) ainda acha Vingadores', async () => {
        expect(await buscar('vingadres')).toEqual(['Vingadores: Ultimato']);
    });
});
