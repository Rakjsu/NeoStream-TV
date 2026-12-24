// @vitest-environment jsdom
//
// 👥 Ajustes da pergunta "Quem está assistindo?" depois da revisão:
//  - o lembrete que vence ao ligar (ou com a pergunta na tela) aparecia para
//    ninguém: a escolha o apagava;
//  - TV que volta de uma noite de espera com o app vivo seguia no perfil da véspera;
//  - "sem conexão" -> "Usar outro login" entrava no último perfil sem PIN;
//  - Voltar + seta + Voltar fechava o app, e o aviso de saída ficava atrás da tela.
//
// Monta o App com o ProfileManager e o profileService de verdade.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { api } from './services/api';
import { profileService } from './services/profileService';
import { scopedKey } from './services/profileScope';
import type { AuthResponse } from './types';
import App from './App';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

vi.mock('./pages/Welcome', () => ({ Welcome: () => null }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Login', () => ({
    Login: ({ onLoginSuccess }: { onLoginSuccess: () => void }) => <button data-testid="entrar" onClick={onLoginSuccess} />,
}));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./pages/Home', () => ({ Home: () => <div data-testid="pagina-home" /> }));
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => null }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({ Sidebar: () => <nav /> }));
vi.mock('./components/GlobalSearch', () => ({ GlobalSearch: () => null }));
vi.mock('./components/SetupWizard', () => ({ SetupWizard: () => null }));

const OK = {
    user_info: { username: 'u', status: 'Active', auth: 1 },
    server_info: { url: 'x', timezone: 'America/Sao_Paulo' },
} as unknown as AuthResponse;

function contaSalva(): void {
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: 'http://a.invalid:8080', username: 'ua', password: 'pa' }));
}

async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}
function tecla(key: string, keyCode = 0): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}
async function montar(): Promise<void> {
    render(<App />);
    await vi.waitFor(() => {
        expect(screen.queryByTestId('pagina-home') ?? screen.queryByText('Quem está assistindo?')
            ?? document.querySelector('.offline-retry, [data-testid="entrar"]')).not.toBeNull();
    });
    await esvaziarEfeitos();
}
async function comTerceiroPerfil(pin?: string): Promise<void> {
    profileService.initialize();
    await profileService.createProfile({ name: 'Ana', avatar: '👩', pin });
}
const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;

let saidas = 0;
beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    contaSalva();
    saidas = 0;
    (window as unknown as { tizen?: unknown }).tizen = {
        application: { getCurrentApplication: () => ({ exit: () => { saidas++; } }) },
    };
    vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
    vi.spyOn(console, 'error').mockImplementation(() => { /* nada */ });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window as unknown as { tizen?: unknown }).tizen = undefined;
    localStorage.clear();
    sessionStorage.clear();
});

describe('lembrete que vence ao ligar', () => {
    it('com a pergunta na tela, OK no mesmo perfil leva o aviso para a Home', async () => {
        await comTerceiroPerfil();
        localStorage.setItem(scopedKey('neostream_reminders'), JSON.stringify([
            { id: `7|${Date.now() + 30_000}`, streamId: 7, channelName: 'Canal 7', programTitle: 'Jogo do boot', startMs: Date.now() + 30_000 },
        ]));
        await montar();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();

        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(aviso()).toContain('Jogo do boot');
    });
});

describe('volta de uma espera', () => {
    it('uma noite depois (app vivo) pergunta de novo; um intervalo curto não', async () => {
        await comTerceiroPerfil('1234');
        await montar();
        tecla('Enter', 13);
        await esvaziarEfeitos();
        expect(await screen.findByTestId('pagina-home')).toBeTruthy();

        let estado: DocumentVisibilityState = 'hidden';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado);
        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        estado = 'visible';
        relogio.mockReturnValue(agora + 10 * 60_000);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(screen.queryByText('Quem está assistindo?')).toBeNull();
        expect(screen.getByTestId('pagina-home')).toBeTruthy();

        estado = 'hidden';
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        estado = 'visible';
        relogio.mockReturnValue(agora + 10 * 60_000 + 10 * 3_600_000);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        await esvaziarEfeitos();

        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();
        expect(screen.queryByTestId('pagina-home')).toBeNull();
    });
});

describe('sem conexão e "Usar outro login"', () => {
    it('depois do login a escolha aparece antes da Home (o PIN do último perfil não é pulado)', async () => {
        await comTerceiroPerfil('1234');
        vi.spyOn(api, 'authenticate').mockRejectedValue(new Error('timeout'));
        render(<App />);
        // Sem conexão: tela de tentar de novo / outro login
        await vi.waitFor(() => expect(screen.queryByText(/Usar outro login/)).not.toBeNull());
        act(() => { screen.getByText(/Usar outro login/).click(); });
        await vi.waitFor(() => expect(screen.queryByTestId('entrar')).not.toBeNull());

        act(() => { screen.getByTestId('entrar').click(); });
        await esvaziarEfeitos();

        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();
        expect(screen.queryByTestId('pagina-home')).toBeNull();
    });
});

describe('Voltar na escolha', () => {
    it('Voltar, seta, Voltar não fecha o app (andar desarma a saída)', async () => {
        await comTerceiroPerfil();
        await montar();

        tecla('Escape', 10009);
        tecla('ArrowRight', 39);
        tecla('Escape', 10009);

        expect(saidas).toBe(0);
    });

    it('o aviso "Pressione Voltar de novo" fica acima da tela de escolha', async () => {
        await comTerceiroPerfil();
        await montar();

        tecla('Escape', 10009);

        const toast = document.querySelector<HTMLElement>('.app-exit-toast');
        expect(toast).not.toBeNull();
        // O gerenciador cobre tudo com z-index 10000: o aviso tem de passar dele
        expect(toast!.classList.contains('app-exit-toast-sobre-tela')).toBe(true);
    });
});
