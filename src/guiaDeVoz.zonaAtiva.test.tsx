// @vitest-environment jsdom
//
// 🔊 O Guia de Voz falava o item errado: lia o ÚLTIMO `.tv-focused` do
// documento, e o último quase nunca é o da zona ativa. Com o foco no menu
// lateral a página guarda o card velho com a classe (a Sidebar vem antes do
// <main>); com a ficha aberta o cartão de trás continua marcado; e as telas
// que marcam o foco só com `.focused` (Configurações, perfis, Login, player)
// ficavam mudas.
//
// Monta a Sidebar, as Configurações e a ficha de verdade.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

vi.mock('./services/tmdb', async (importOriginal) => {
    const original = await importOriginal<typeof import('./services/tmdb')>();
    return {
        ...original,
        searchMovieByName: vi.fn(async () => null),
        searchSeriesByName: vi.fn(async () => null),
        fetchSeriesDetails: vi.fn(async () => null),
        fetchMovieDetails: vi.fn(async () => null),
        fetchColecao: vi.fn(async () => null),
    };
});

import { Sidebar } from './components/Sidebar';
import { Settings } from './pages/Settings';
import { ContentDetailModal } from './components/ContentDetailModal';
import { ProfileManager } from './components/ProfileManager';
import { profileService } from './services/profileService';

function guiaDeVozLigado(): void {
    (window as unknown as { webapis?: unknown }).webapis = {
        tvinfo: {
            TvInfoMenuKey: { VOICE_GUIDE_KEY: 'VOICE_GUIDE_KEY' },
            getMenuValue: () => '1',
        },
    };
}

const regiao = () => document.getElementById('ns-guia-de-voz');

function tecla(key: string, keyCode: number): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}
function falado(): string {
    act(() => { vi.advanceTimersByTime(200); });
    return regiao()?.textContent ?? '';
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
    guiaDeVozLigado();
});
afterEach(() => {
    cleanup();
    regiao()?.remove();
    (window as unknown as { webapis?: unknown }).webapis = undefined;
    vi.useRealTimers();
    localStorage.clear();
});

describe('Guia de Voz: fala o item da zona ativa', () => {
    it('no menu lateral fala o item do menu, não o card parado da página', () => {
        render(
            <>
                <Sidebar activeItem="home" onItemSelect={() => { /* nada */ }} onLogout={() => { /* nada */ }} onProfileClick={() => { /* nada */ }} focused />
                <main><div className="stat-card tv-focused">Canais</div></main>
            </>,
        );

        tecla('ArrowDown', 40);

        const fala = falado();
        expect(fala).not.toContain('Canais');
        expect(fala).not.toBe('');
    });

    it('com a ficha aberta fala o botão da ficha, não o cartão de trás', async () => {
        render(
            <>
                <main><div className="card tv-focused">Filme Alfa</div></main>
                <ContentDetailModal
                    isOpen
                    onClose={() => { /* nada */ }}
                    contentId="42"
                    contentType="movie"
                    contentData={{ name: 'Filme Alfa', cover: '' }}
                    onPlay={() => { /* nada */ }}
                />
            </>,
        );
        await act(async () => { await Promise.resolve(); });

        tecla('ArrowDown', 40);

        const fala = falado();
        expect(fala).not.toBe('');
        const foco = document.querySelector('.modal-container .focused');
        expect(foco).not.toBeNull();
        expect(fala).toContain((foco!.textContent ?? '').replace(/[^\p{L}]+/gu, ' ').trim().split(' ')[0]);
        expect(fala).not.toBe('Filme Alfa');
    });

    it('o X da ficha, marcado só com .focused, é falado pelo aria-label', async () => {
        render(
            <ContentDetailModal
                isOpen
                onClose={() => { /* nada */ }}
                contentId="42"
                contentType="movie"
                contentData={{ name: 'Filme Alfa', cover: '' }}
                onPlay={() => { /* nada */ }}
            />,
        );
        await act(async () => { await Promise.resolve(); });

        // Sobe até o X
        for (let i = 0; i < 4 && !document.querySelector('.modal-close-btn.focused'); i++) tecla('ArrowUp', 38);

        expect(document.querySelector('.modal-close-btn.focused')).not.toBeNull();
        expect(falado()).toBe('Fechar');
    });

    it('em Configurações lê a linha inteira (rótulo e valor), sem deixar o texto velho', async () => {
        render(<Settings />);
        await act(async () => { await Promise.resolve(); });
        regiao()?.remove();

        tecla('ArrowDown', 40);
        tecla('ArrowDown', 40);

        const foco = document.querySelector<HTMLElement>('.settings-value.focused, .settings-option.focused, .settings-accent.focused, .settings-button.focused');
        expect(foco).not.toBeNull();
        const fala = falado();
        expect(fala).not.toBe('');
        const linha = foco!.closest('.settings-row');
        if (linha) expect(fala).toBe((linha.textContent ?? '').replace(/\s+/g, ' ').trim());
    });

    it('nos perfis (Quem está assistindo) fala o cartão focado, marcado só com .focused', async () => {
        profileService.initialize();
        render(<ProfileManager onClose={() => { /* nada */ }} escolher={{ onVoltar: () => { /* nada */ } }} />);
        await act(async () => { await Promise.resolve(); });

        tecla('ArrowRight', 39);

        const cartao = document.querySelector('.pm-profile-card.focused');
        expect(cartao).not.toBeNull();
        const fala = falado();
        expect(fala).toContain((cartao!.querySelector('.pm-profile-name')!.textContent ?? '').replace('Kids', '').trim());
    });
});
