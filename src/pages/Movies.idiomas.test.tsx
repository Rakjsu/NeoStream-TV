// @vitest-environment jsdom
//
// Filmes fala o idioma da pessoa: a tela de carga, a barra de botões, o selo de
// versões do card (que é React.memo), as dicas do rodapé e o aviso de grade
// vazia (que não é da primeira pintura) saem em inglês e em alemão e trocam com
// a tela aberta, sem remontar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import '../testing/idiomasCarregados';
import { api } from '../services/api';
import type { VODStream, Category } from '../types';
import { Movies } from './Movies';

function filme(id: number, nome: string): VODStream {
    return {
        num: id, name: nome, stream_type: 'movie', stream_id: id, stream_icon: 'capa.jpg',
        container_extension: 'mp4', custom_sid: '', direct_source: '', added: '0', category_id: '1',
        rating: '', rating_5based: 0, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
        cover: '', plot: '', cast: '',
    } as unknown as VODStream;
}

const categorias: Category[] = [{ category_id: '1', category_name: 'Filmes', parent_id: 0 } as Category];

const idioma = (language: string) => {
    localStorage.setItem('neostream_settings', JSON.stringify({ language }));
};
const trocarIdioma = (language: string) => act(() => {
    idioma(language);
    window.dispatchEvent(new Event('neostream-lang-change'));
});

const textos = (seletor: string) => Array.from(document.querySelectorAll(seletor)).map(el => el.textContent);
const texto = (seletor: string) => document.querySelector(seletor)?.textContent ?? null;

async function abrir(): Promise<HTMLInputElement> {
    render(<Movies />);
    await waitFor(() => expect(document.querySelector('.search-input')).not.toBeNull());
    return document.querySelector('.search-input') as HTMLInputElement;
}

beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    // "Alfa" tem duas versões (selo no card); "Beta" fica sozinho
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([filme(1, 'Alfa DUB'), filme(2, 'Alfa LEG'), filme(3, 'Beta')]);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(categorias);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('Filmes em outros idiomas', () => {
    it('inglês: carga, barra de botões, selo de versões e dicas do rodapé', async () => {
        idioma('en');
        render(<Movies />);
        expect(texto('.catalog-loading-text')).toBe('Loading movies');
        cleanup();

        const busca = await abrir();
        expect(busca.placeholder).toBe('Search movies...');
        expect(textos('.toolbar-btn')).toEqual(['↕ Default', '🙈 Watched', '🏷 Tags', '📅 Decade', '⭐ Rating']);
        expect(textos('.version-badge')).toEqual(['2 versions']);
        expect(textos('.movies-hints span')).toEqual(['↑↓←→ Navigate', 'OK Select', '← Back', '🟡 Actions', 'CH± Page']);
    });

    it('alemão: o mesmo, e o aviso de grade vazia depois de uma busca sem resultado', async () => {
        idioma('de');
        const busca = await abrir();
        expect(busca.placeholder).toBe('Filme suchen...');
        expect(textos('.toolbar-btn')).toEqual(['↕ Standard', '🙈 Gesehen', '🏷 Tags', '📅 Jahrzehnt', '⭐ Bewertung']);
        expect(textos('.version-badge')).toEqual(['2 Versionen']);

        act(() => { fireEvent.change(busca, { target: { value: 'zzzz' } }); });
        await waitFor(() => expect(texto('.no-results p')).toBe('Keine Filme gefunden'));
        expect(texto('.no-results span')).toBe('Filter aktiv: Suche "zzzz"');
        expect(textos('.movies-hints span')).toContain('🔵 Suche löschen');
    });

    it('troca de idioma com a tela aberta: card memoizado, barra e aviso acompanham', async () => {
        idioma('en');
        const busca = await abrir();
        expect(textos('.version-badge')).toEqual(['2 versions']);

        trocarIdioma('de');
        expect(textos('.version-badge')).toEqual(['2 Versionen']);
        expect(textos('.toolbar-btn')[0]).toBe('↕ Standard');

        act(() => { fireEvent.change(busca, { target: { value: 'zzzz' } }); });
        await waitFor(() => expect(texto('.no-results p')).toBe('Keine Filme gefunden'));

        trocarIdioma('en');
        expect(texto('.no-results p')).toBe('No movies found');
        expect(texto('.no-results span')).toBe('Filters on: search "zzzz"');
        expect(busca.placeholder).toBe('Search movies...');

        trocarIdioma('es');
        expect(texto('.no-results p')).toBe('Ninguna película encontrada');
        expect(textos('.toolbar-btn')[1]).toBe('🙈 Vistos');
    });
});
