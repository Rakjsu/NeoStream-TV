// @vitest-environment jsdom
//
// 🌙 O lembrete que dispara com a tela escurecida: a captura do burnIn engolia
// o primeiro OK do aviso (só acendia a tela) e a pessoa precisava apertar duas
// vezes. A tela acende sozinha quando o aviso aparece.
//
// App de verdade (páginas e sidebar viram dublês); relógio falso só nos timers.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { api } from './services/api';
import { reminderService } from './services/reminderService';
import { burnIn } from './services/burnIn';
import type { AuthResponse } from './types';
import App from './App';

vi.mock('./pages/Home', () => ({ Home: () => <div data-testid="pagina-home" /> }));
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => <div data-testid="pagina-live" /> }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./components/Sidebar', () => ({ Sidebar: () => <nav /> }));
vi.mock('./components/GlobalSearch', () => ({ GlobalSearch: () => null }));
vi.mock('./components/SetupWizard', () => ({ SetupWizard: () => null }));

const RESPOSTA = {
    user_info: { username: 'teste', status: 'Active', auth: 1 },
    server_info: { url: 'servidor.exemplo', timezone: 'America/Sao_Paulo' },
} as unknown as AuthResponse;

const escura = () => document.documentElement.classList.contains('app-dimmed');
const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: 'http://servidor.exemplo:8080', username: 'teste', password: 'teste' }));
    vi.spyOn(api, 'authenticate').mockResolvedValue(RESPOSTA);
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => {
    cleanup();
    burnIn.uninstall();
    reminderService.reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe('lembrete com a tela escurecida', () => {
    it('o aviso acende a tela e o primeiro OK já assiste', async () => {
        render(<App />);
        await screen.findByTestId('pagina-home');
        await act(async () => { await Promise.resolve(); });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        // O burnIn armou o timer de 5 min antes do relógio falso: rearma dentro dele
        burnIn.uninstall();
        burnIn.install();
        act(() => { vi.advanceTimersByTime(5 * 60_000); });
        expect(escura()).toBe(true);

        act(() => {
            reminderService.toggle({ streamId: 3, channelName: 'Canal 3', programTitle: 'Jogo da noite', startMs: Date.now() + 30_000 });
        });

        expect(aviso()).toContain('Jogo da noite');
        expect(escura()).toBe(false);

        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })); });

        expect(aviso()).toBeNull();
    });
});
