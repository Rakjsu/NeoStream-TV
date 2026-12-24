// @vitest-environment jsdom
//
// Busca global: cada grupo para em 8 resultados e a tela tem de dizer que há
// mais; e as cópias DUB/LEG/4K do mesmo filme não podem gastar as vagas (nem
// aparecer como três filmes). A tela de verdade, só o api é dublê.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import type { LiveStream, VODStream, Category } from '../types';
import { GlobalSearch } from './GlobalSearch';

const canais = Array.from({ length: 11 }, (_, i) => ({
    name: `Globo Esporte ${i + 1}`, stream_id: i + 1, stream_icon: '', category_id: '1', direct_source: '',
})) as unknown as LiveStream[];
const filmes = [
    { name: 'Duna DUB', stream_id: 1, category_id: '1', container_extension: 'mp4' },
    { name: 'Duna LEG', stream_id: 2, category_id: '1', container_extension: 'mp4' },
    { name: 'Duna 4K', stream_id: 3, category_id: '1', container_extension: 'mp4' },
    { name: 'Homem-Aranha: Sem Volta para Casa', stream_id: 4, category_id: '1', container_extension: 'mp4' },
] as unknown as VODStream[];
const categorias = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }] as Category[];

async function buscar(texto: string) {
    render(<GlobalSearch onClose={() => { /* não interessa */ }} />);
    await waitFor(() => expect(document.body.textContent).toContain('Digite pelo menos 2 letras.'));
    act(() => { fireEvent.change(document.querySelector('.gs-input')!, { target: { value: texto } }); });
}
const linhas = () => Array.from(document.querySelectorAll('.gs-result')).map(el => el.textContent);

beforeEach(() => {
    localStorage.clear();
    clearSearchCatalogCache();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(categorias);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); clearSearchCatalogCache(); });

describe('busca global: sobra e versões', () => {
    it('com 11 canais batendo, mostra 8 e avisa que há mais 3', async () => {
        await buscar('globo');
        expect(document.querySelectorAll('.gs-result').length).toBe(8);
        expect(document.querySelector('.gs-more')?.textContent).toContain('3 resultados em canais');
    });

    it('sem sobra, não há aviso', async () => {
        await buscar('duna');
        expect(document.querySelector('.gs-more')).toBeNull();
    });

    it('Duna DUB, LEG e 4K viram um resultado só, o da melhor qualidade', async () => {
        await buscar('duna');
        expect(linhas()).toEqual(['🎬Duna 4KFilme']);
    });
});
