// @vitest-environment jsdom
//
// Item 15: com o provedor ativo fora do ar (ou recusando a senha), as outras
// playlists salvas na TV ficavam inacessíveis: era redigitar servidor, usuário
// e senha no D-pad. E o "senha recusada" APAGAVA a credencial.
//
// Monta o App de verdade com duas playlists salvas e dirige pelo teclado.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { api, ErroDeLogin } from './services/api';
import { scopedKey } from './services/profileScope';
import { playlistService } from './services/playlistService';
import { parentalService } from './services/parentalService';
import * as tizenApp from './services/tizenApp';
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
        providerAFalha(new ErroDeLogin('recusado', 'HTTP 403: Forbidden', 403));
        render(<App />);

        await screen.findByText('O provedor não está respondendo direito');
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
        providerAFalha(new ErroDeLogin('credencial', 'Usuário ou senha incorretos'));
        render(<App />);

        await screen.findByText('Usuário ou senha recusados');
        expect(screen.queryByText('Sem conexão com o servidor')).toBeNull();
        expect(screen.getByText(/recusou o usuário ou a senha/)).toBeTruthy();
        expect(screen.getByText(/Usar Provedor B/)).toBeTruthy();
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
        expect(playlistService.list()).toHaveLength(2);
        expect(screen.queryByTestId('pagina-boas-vindas')).toBeNull();
    });

    it('senha recusada, "Usar outro login" abre o Login já preenchido e Voltar volta a esta tela', async () => {
        duasPlaylists();
        providerAFalha(new ErroDeLogin('credencial', 'Usuário ou senha incorretos'));
        render(<App />);
        await screen.findByText('Usuário ou senha recusados');
        await esvaziarEfeitos();

        tecla('ArrowDown');
        tecla('Enter');
        await esvaziarEfeitos();
        const campos = Array.from(document.querySelectorAll('.login-container input')) as HTMLInputElement[];
        expect(campos[0].value).toBe(A.url);
        expect(campos[1].value).toBe(A.username);

        tecla('XF86Back');
        await esvaziarEfeitos();
        expect(screen.getByText('Usuário ou senha recusados')).toBeTruthy();
    });

    it('memória cheia: avisa na tela e não tenta de novo a mesma conta', async () => {
        duasPlaylists();
        providerAFalha(new ErroDeLogin('rede', 'Erro de conexão.'));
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
        providerAFalha(new ErroDeLogin('tempo', 'Tempo esgotado.'));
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
        providerAFalha(new ErroDeLogin('rede', 'Erro de conexão.'));
        render(<App />);
        await screen.findByText('Sem conexão com o servidor');
        expect(screen.getByText(/Verifique a rede da TV/)).toBeTruthy();
        expect(document.querySelector('.app-offline-playlists')).toBeNull();
    });

    it.each([
        ['corpo vazio', 'Servidor retornou resposta vazia. Verifique a URL do servidor.'],
        ['corpo que não é JSON', 'Resposta inválida do servidor (não é JSON)'],
        ['JSON sem user_info', 'Resposta inválida do servidor'],
    ])('provedor respondeu %s: não manda verificar a rede da TV', async (_nome, erro) => {
        duasPlaylists();
        providerAFalha(new ErroDeLogin('resposta', erro));
        render(<App />);
        await screen.findByText('O provedor não está respondendo direito');
        expect(screen.getByText(/respondeu, mas sem os dados da conta/)).toBeTruthy();
        expect(screen.queryByText(/Verifique a rede da TV/)).toBeNull();
    });

    it('Voltar na tela sem conexão fecha o app (dois toques), em vez de ficar alternando com o Login', async () => {
        duasPlaylists();
        providerAFalha(new ErroDeLogin('rede', 'Erro de conexão.'));
        const sair = vi.spyOn(tizenApp, 'exitApp').mockReturnValue(true);
        render(<App />);
        await screen.findByText('Sem conexão com o servidor');
        await esvaziarEfeitos();

        tecla('XF86Back');
        await esvaziarEfeitos();
        expect(screen.getByText(/Pressione Voltar de novo para sair/)).toBeTruthy();
        expect(sair).not.toHaveBeenCalled();
        tecla('XF86Back');
        expect(sair).toHaveBeenCalledTimes(1);
    });

    it('Voltar do Login, que veio da tela sem conexão, volta a ela e o Voltar seguinte ainda sai', async () => {
        duasPlaylists();
        providerAFalha(new ErroDeLogin('rede', 'Erro de conexão.'));
        const sair = vi.spyOn(tizenApp, 'exitApp').mockReturnValue(true);
        render(<App />);
        await screen.findByText('Sem conexão com o servidor');
        await esvaziarEfeitos();

        tecla('ArrowDown'); tecla('Enter'); // Usar outro login
        await esvaziarEfeitos();
        tecla('XF86Back'); // Login -> sem conexão
        await esvaziarEfeitos();
        expect(screen.getByText('Sem conexão com o servidor')).toBeTruthy();
        tecla('XF86Back'); tecla('XF86Back');
        expect(sair).toHaveBeenCalledTimes(1);
    });

    it('dado gravado pela versão antiga (playlists A e B, sem credencial): abre na ativa e, se ela falha, oferece a outra', async () => {
        duasPlaylists();
        localStorage.removeItem('neostream_credentials');
        providerAFalha(new ErroDeLogin('credencial', 'Usuário ou senha incorretos'));
        render(<App />);

        await screen.findByText('Usuário ou senha recusados');
        expect(screen.queryByTestId('pagina-boas-vindas')).toBeNull();
        expect(screen.getByText(/Usar Provedor B/)).toBeTruthy();
        expect(playlistService.getActiveId()).toBe('a');
        expect(playlistService.list()).toHaveLength(2);
    });

    it('dado antigo com o provedor ativo no ar: entra no app sem passar pelas boas-vindas', async () => {
        duasPlaylists();
        localStorage.removeItem('neostream_credentials');
        // É o MESMO provedor de antes: o último canal continua valendo
        localStorage.setItem(scopedKey('neostream_last_channel'), '900');
        vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
        render(<App />);
        await screen.findByTestId('pagina-home');
        expect(localStorage.getItem(scopedKey('neostream_last_channel'))).toBe('900');
        expect(JSON.parse(localStorage.getItem('neostream_credentials') ?? '{}').username).toBe('ua');
    });
});
