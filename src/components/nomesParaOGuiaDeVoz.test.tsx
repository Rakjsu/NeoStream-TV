// @vitest-environment jsdom
//
// #97 (resto) — o Guia de Voz da Samsung lê o NOME do botão. Botões só de
// ícone (perfil e Sair do menu, ♥ da ficha, 🗑️ e ▶ da Minha Lista) ficavam
// mudos, e o ✓/+ da ficha era lido junto do texto ("mais Assistir Depois").
// O nome é o que o leitor de tela calcula, não o texto do arquivo.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, screen, act, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { storage } from '../services/storage';
import { FocusContext } from '../contexts/FocusContext';
import { Sidebar } from './Sidebar';
import { ContentDetailModal } from './ContentDetailModal';
import { MyList } from '../pages/MyList';
import { Favorites } from '../pages/Favorites';

vi.mock('../services/tmdb', async (importOriginal) => {
    const original = await importOriginal<typeof import('../services/tmdb')>();
    return {
        ...original,
        searchMovieByName: vi.fn(async () => null),
        searchSeriesByName: vi.fn(async () => null),
        fetchSeriesDetails: vi.fn(async () => null),
        fetchMovieDetails: vi.fn(async () => null),
        fetchColecao: vi.fn(async () => null),
    };
});

const foco = { focusZone: 'content' as const, setFocusZone: () => { /* não interessa */ } };

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(console, 'error').mockImplementation(() => { /* ruído de rede */ });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('nomes dos botões de ícone para o Guia de Voz', () => {
    it('menu lateral: perfil e Sair têm nome', () => {
        render(
            <FocusContext.Provider value={{ focusZone: 'sidebar', setFocusZone: vi.fn() }}>
                <Sidebar activeItem="home" onItemSelect={vi.fn()} onLogout={vi.fn()} onProfileClick={vi.fn()} focused />
            </FocusContext.Provider>
        );
        const nomes = screen.getAllByRole('button', { hidden: true })
            .filter(b => b.classList.contains('profile-btn') || b.classList.contains('logout-btn'))
            .map(b => b.getAttribute('aria-label'));
        expect(nomes).toEqual(['Perfil', 'Sair']);
    });

    it('ficha: ✓/+ não entra no nome e o coração tem nome', () => {
        storage.toggleWatchLater({ id: '5', type: 'movie', title: 'F' });
        render(
            <ContentDetailModal
                isOpen onClose={() => { /* */ }} contentId="5" contentType="movie"
                contentData={{ name: 'F', cover: '' }} onPlay={() => { /* */ }}
            />
        );
        expect(screen.getByRole('button', { name: 'Salvo' })).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Assistir Filme' })).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Adicionar aos Favoritos' })).not.toBeNull();
    });

    it('Minha Lista: 🗑️ e ▶ do card dizem o que fazem e em qual título', () => {
        storage.addWatchLater({ id: '9', type: 'movie', title: 'Duna' });
        render(<FocusContext.Provider value={foco}><MyList /></FocusContext.Provider>);
        expect(screen.getByRole('button', { name: 'Remover Duna da lista', hidden: true })).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Assistir Duna', hidden: true })).not.toBeNull();
    });
});

// O que a TV FALA não é o nome calculado pelo jsdom: o Guia de Voz lê o
// aria-label do elemento em foco ou, na falta, o texto visível dele.
describe('o que o Guia de Voz fala', () => {
    const fala = () => document.getElementById('ns-guia-de-voz')?.textContent ?? '';
    const tecla = (keyCode: number) => act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
    });

    beforeEach(() => {
        (window as unknown as { webapis: unknown }).webapis = {
            tvinfo: { TvInfoMenuKey: { VOICE_GUIDE_KEY: 'vg' }, getMenuValue: () => 'on' },
        };
    });
    afterEach(() => {
        delete (window as unknown as { webapis?: unknown }).webapis;
        document.getElementById('ns-guia-de-voz')?.remove();
    });

    it('ficha: no "Assistir Depois" não lê o + do ícone', async () => {
        render(
            <ContentDetailModal
                isOpen onClose={() => { /* */ }} contentId="5" contentType="movie"
                contentData={{ name: 'F', cover: '' }} onPlay={() => { /* */ }}
            />
        );
        tecla(39); // → do Assistir para o Assistir Depois
        await waitFor(() => expect(fala()).not.toBe(''));
        expect(fala()).toBe('Assistir Depois');
    });

    it('Minha Lista: o card em foco fala título, ano e tipo, sem os emojis do overlay', async () => {
        storage.addWatchLater({ id: '9', type: 'movie', title: 'Duna', year: '2021' });
        render(<FocusContext.Provider value={foco}><MyList /></FocusContext.Provider>);
        tecla(40); // ↓ da barra de ações para o primeiro card
        await waitFor(() => expect(fala()).not.toBe(''));
        expect(fala()).toBe('Duna, 2021, filme');
    });

    it('Favoritos: o card em foco fala título, ano e tipo, sem os emojis do overlay', async () => {
        storage.addFavorite({ id: '9', type: 'movie', title: 'Duna', year: '2021' });
        render(<FocusContext.Provider value={foco}><Favorites /></FocusContext.Provider>);
        tecla(40); // ↓ da barra de ações para o primeiro card
        await waitFor(() => expect(fala()).not.toBe(''));
        expect(fala()).toBe('Duna, 2021, filme');
    });
});
