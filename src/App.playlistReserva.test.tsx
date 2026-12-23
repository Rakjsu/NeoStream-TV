// @vitest-environment jsdom
//
// Item 15: com o provedor ativo fora do ar (ou recusando a senha), as outras
// playlists salvas na TV ficavam inacessíveis: era redigitar servidor, usuário
// e senha no D-pad. E o "senha recusada" APAGAVA a credencial.
//
// Monta o App de verdade com duas playlists salvas e dirige pelo teclado.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { api } from './services/api';
import { playlistService } from './services/playlistService';
import { parentalService } from './services/parentalService';
import type { AuthResponse } from './types';
import App from './App';

vi.mock('./pages/Welcome', () => ({ Welcome: () => <div data-testid="pagina-boas-vindas" /> }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./pages/Home', () => ({ Home: () => <div data-testid="pagina-home" /> }));
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => null }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({ Sidebar: () => <nav data-testid="sidebar" /> }));
vi.mock('./components/ProfileManager', () => ({ ProfileManager: () => null }));
vi.mock('./components/GlobalSearch', () => ({ GlobalSearch: () => null }));
vi.mock('./components/SetupWizard', () => ({ SetupWizard: () => null }));

const OK = {
    user_info: { username: 'u', status: 'Active', auth: 1 },
    server_info: { url: 'x', timezone: 'America/Sao_Paulo' },
} as unknown as AuthResponse;

const A = { id: 'a', alias: 'Provedor A', url: 'http://a.invalid:8080', username: 'ua', password: 'pa', addedAt: 1 };
const B = { id: 'b', alias: 'Provedor B', url: 'http://b.invalid:8080', username: 'ub', password: 'pb', addedAt: 2 };

function duasPlaylists(): void {
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: A.url, username: A.username, password: A.password }));
    localStorage.setItem('neostream_playlists', JSON.stringify({ activeId: 'a', playlists: [A, B] }));
}

/** O provedor A falha como pedido; o B responde. */
function providerAFalha(erro: Error): void {
    vi.spyOn(api, 'authenticate').mockImplementation(async (url: string) => {
        if (url.includes('a.invalid')) throw erro;
        return OK;
    });
}

function tecla(key: string): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.spyOn(console, 'error').mockImplementation(() => { /* o boot loga a falha */ });
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe('tela sem conexão com outras playlists salvas', () => {
    it('provedor ativo respondeu 403: diz o motivo real e OK em "Usar B" entra no app com a B', async () => {
        duasPlaylists();
        providerAFalha(new Error('HTTP 403: Forbidden'));
        render(<App />);

        await screen.findByText('Sem conexão com o servidor');
        expect(screen.getByText(/HTTP 403/)).toBeTruthy();
        expect(screen.queryByText(/Verifique a rede da TV/)).toBeNull();
        expect(screen.getByText(/Usar Provedor B/)).toBeTruthy();
        expect(screen.queryByText(/Usar Provedor A/), 'a ativa não é oferecida').toBeNull();
        await esvaziarEfeitos();

        tecla('ArrowDown'); tecla('ArrowDown'); // Tentar → Outro login → Usar B
        tecla('Enter');

        await screen.findByTestId('pagina-home');
        expect(playlistService.getActiveId()).toBe('b');
        expect(JSON.parse(localStorage.getItem('neostream_credentials') ?? '{}').username).toBe('ub');
    });

    it('senha recusada: NÃO apaga a credencial nem as playlists, e oferece a outra', async () => {
        duasPlaylists();
        providerAFalha(new Error('Usuário ou senha incorretos'));
        render(<App />);

        await screen.findByText('Sem conexão com o servidor');
        expect(screen.getByText(/recusou o usuário ou a senha/)).toBeTruthy();
        expect(screen.getByText(/Usar Provedor B/)).toBeTruthy();
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
        expect(playlistService.list()).toHaveLength(2);
        expect(screen.queryByTestId('pagina-boas-vindas')).toBeNull();
    });

    it('senha recusada, "Usar outro login" abre o Login já preenchido e Voltar volta a esta tela', async () => {
        duasPlaylists();
        providerAFalha(new Error('Usuário ou senha incorretos'));
        render(<App />);
        await screen.findByText('Sem conexão com o servidor');
        await esvaziarEfeitos();

        tecla('ArrowDown');
        tecla('Enter');
        await esvaziarEfeitos();
        const campos = Array.from(document.querySelectorAll('.login-container input')) as HTMLInputElement[];
        expect(campos[0].value).toBe(A.url);
        expect(campos[1].value).toBe(A.username);

        tecla('XF86Back');
        await esvaziarEfeitos();
        expect(screen.getByText('Sem conexão com o servidor')).toBeTruthy();
    });

    it('memória cheia: avisa na tela e não tenta de novo a mesma conta', async () => {
        duasPlaylists();
        providerAFalha(new Error('Failed to fetch'));
        vi.spyOn(playlistService, 'setActive').mockReturnValue(false);
        render(<App />);
        await screen.findByText('Sem conexão com o servidor');
        await esvaziarEfeitos();
        const chamadas = vi.mocked(api.authenticate).mock.calls.length;

        tecla('ArrowDown'); tecla('ArrowDown'); tecla('Enter');
        await esvaziarEfeitos();

        expect(screen.getByRole('alert').textContent).toMatch(/memória da TV está cheia/);
        expect(vi.mocked(api.authenticate).mock.calls.length).toBe(chamadas);
        expect(screen.getByText('Sem conexão com o servidor')).toBeTruthy();
    });

    it('com PIN parental nas Configurações, trocar de playlist pede o PIN antes', async () => {
        duasPlaylists();
        providerAFalha(new Error('Tempo esgotado. O servidor demorou muito para responder.'));
        vi.spyOn(parentalService, 'requires').mockReturnValue(true);
        const trocar = vi.spyOn(playlistService, 'setActive');
        render(<App />);
        await screen.findByText(/Tempo esgotado: o provedor demorou/);
        await esvaziarEfeitos();

        tecla('ArrowDown'); tecla('ArrowDown'); tecla('Enter');
        await esvaziarEfeitos();

        expect(screen.getByText(/Trocar de playlist/)).toBeTruthy();
        expect(trocar).not.toHaveBeenCalled();
        expect(playlistService.getActiveId()).toBe('a');
    });

    it('sem outras playlists a tela continua só com as duas saídas', async () => {
        duasPlaylists();
        localStorage.setItem('neostream_playlists', JSON.stringify({ activeId: 'a', playlists: [A] }));
        providerAFalha(new Error('Failed to fetch'));
        render(<App />);
        await screen.findByText('Sem conexão com o servidor');
        expect(screen.getByText(/Verifique a rede da TV/)).toBeTruthy();
        expect(document.querySelector('.app-offline-playlists')).toBeNull();
    });
});
