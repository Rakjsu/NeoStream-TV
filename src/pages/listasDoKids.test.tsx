// @vitest-environment jsdom
//
// #56 No Kids, Favoritos e Minha Lista abrem e mostram SÓ o que existe no
// catálogo já filtrado pelo adulto (a lista é do perfil, mas pode ter ids de
// antes da migração de escopo). Sem catálogo para conferir, não mostra nada.
// E o Continuar assistindo da Home do Kids segue a mesma regra.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { progressService } from '../services/progressService';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Series, VODStream, Category } from '../types';
import { Favorites } from './Favorites';
import { MyList } from './MyList';
import { Home } from './Home';

const cat = (id: string, name: string): Category => ({ category_id: id, category_name: name, parent_id: 0 });
const CATEGORIAS = [cat('1', 'INFANTIL'), cat('2', 'TERROR PESADO')];
const filmes = [
    { stream_id: 1, name: 'Desenho Bom', category_id: '1', container_extension: 'mp4' },
    { stream_id: 2, name: 'Filme Adulto', category_id: '2', container_extension: 'mp4' },
    { stream_id: 3, name: 'Outro Desenho', category_id: '1', container_extension: 'mp4' },
] as unknown as VODStream[];
const series = [
    { series_id: 7, name: 'Série Infantil', category_id: '1', cover: '', last_modified: '1' },
    { series_id: 8, name: 'Série Adulta', category_id: '2', cover: '', last_modified: '1' },
] as unknown as Series[];
const canais = [
    { stream_id: 10, name: 'Canal Kids', category_id: '1' },
    { stream_id: 11, name: 'Canal Adulto', category_id: '2' },
] as unknown as LiveStream[];

function tela(el: React.ReactElement) {
    return render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>{el}</FocusContext.Provider>
    );
}
const titulos = () => Array.from(document.querySelectorAll('.card-title')).map(t => t.textContent);
const espera = (ms = 0) => act(() => new Promise<void>(r => setTimeout(r, ms)));

beforeEach(() => {
    installFakeStorage();
    clearSearchCatalogCache();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [{ id: 'kid', name: 'K', isKids: true, avatar: 'k', createdAt: '' }], activeProfileId: 'kid',
    }));
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeries').mockResolvedValue(series);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
    storage.addFavorite({ id: '1', type: 'movie', title: 'Desenho Bom' });
    storage.addFavorite({ id: '2', type: 'movie', title: 'Filme Adulto' });
    storage.addFavorite({ id: '7', type: 'series', title: 'Série Infantil' });
    storage.addFavorite({ id: '8', type: 'series', title: 'Série Adulta' });
    storage.addFavorite({ id: '10', type: 'channel', title: 'Canal Kids' });
    storage.addFavorite({ id: '11', type: 'channel', title: 'Canal Adulto' });
    for (const [id, tipo, nome] of [['1', 'movie', 'Desenho Bom'], ['2', 'movie', 'Filme Adulto'], ['7', 'series', 'Série Infantil'], ['8', 'series', 'Série Adulta']] as const) {
        storage.addWatchLater({ id, type: tipo, title: nome });
    }
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('Kids: Favoritos e Minha Lista só com o que o catálogo filtrado tem (#56)', () => {
    it('Favoritos abre e mostra só filme, série e canal liberados', async () => {
        tela(<Favorites />);
        await waitFor(() => expect(titulos().length).toBeGreaterThan(0));
        expect(titulos().sort()).toEqual(['Canal Kids', 'Desenho Bom', 'Série Infantil']);
    });

    it('Minha Lista abre e mostra só o que o Kids pode ver', async () => {
        tela(<MyList />);
        await waitFor(() => expect(titulos().length).toBeGreaterThan(0));
        expect(titulos().sort()).toEqual(['Desenho Bom', 'Série Infantil']);
    });

    it('sem catálogo para conferir (provedor fora), não mostra nada', async () => {
        vi.spyOn(api, 'getVODStreams').mockRejectedValue(new Error('fora'));
        tela(<Favorites />);
        await espera(30);
        expect(titulos()).toEqual([]);
        expect(document.body.textContent).toContain('Não deu para conferir');
    });

    it('enquanto o catálogo não chega, não mostra nada e o 🔴 não apaga nada', async () => {
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<never>(() => { /* nunca chega */ }));
        tela(<Favorites />);
        await espera(10);
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ColorF0Red', bubbles: true })); });
        await espera(400);
        expect(titulos()).toEqual([]);
        expect(storage.getFavorites().length).toBe(6);
    });

    it('Continuar assistindo da Home do Kids traz só o que o catálogo tem', async () => {
        progressService.saveMovie({ id: '1', name: 'Desenho Bom', time: 100, duration: 1000 });
        progressService.saveMovie({ id: '2', name: 'Filme Adulto', time: 100, duration: 1000 });
        tela(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
        await waitFor(() => expect(document.querySelector('#home-continue')).not.toBeNull());
        const nomes = Array.from(document.querySelectorAll('#home-continue .card-title')).map(t => t.textContent);
        expect(nomes).toEqual(['Desenho Bom']);
    });

    it('🔴 na fileira Continuar Assistindo do Kids não traz de volta o título adulto guardado', async () => {
        progressService.saveMovie({ id: '2', name: 'Filme Adulto', time: 100, duration: 1000 });
        progressService.saveMovie({ id: '1', name: 'Desenho Bom', time: 100, duration: 1000 });
        progressService.saveMovie({ id: '3', name: 'Outro Desenho', time: 100, duration: 1000 });
        tela(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
        await waitFor(() => expect(document.querySelector('#home-continue')).not.toBeNull());
        const nomes = () => Array.from(document.querySelectorAll('#home-continue .card-title')).map(t => t.textContent);
        expect(nomes()).not.toContain('Filme Adulto');
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ColorF0Red', bubbles: true })); });
        await espera(10);
        expect(nomes().length).toBe(1);
        expect(nomes()).not.toContain('Filme Adulto');
    });

    it('Limpar Tudo no Kids apaga só o que a tela mostra, não o que ela esconde', async () => {
        tela(<Favorites />);
        await waitFor(() => expect(titulos().length).toBe(3));
        const tecla = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
        tecla('ArrowUp');
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        tecla('Enter');
        tecla('Enter');
        await espera(10);
        expect(storage.getFavorites().map(f => f.title).sort()).toEqual(['Canal Adulto', 'Filme Adulto', 'Série Adulta']);
    });

    it('Minha Lista do Kids abre com o foco no primeiro título, não na aba', async () => {
        tela(<MyList />);
        await waitFor(() => expect(titulos().length).toBeGreaterThan(0));
        expect(document.querySelector('.tv-focused')?.classList.contains('card')).toBe(true);
    });
});
