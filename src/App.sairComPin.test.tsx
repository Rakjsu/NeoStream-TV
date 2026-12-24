// @vitest-environment jsdom
//
// 🔒 Sair da conta e "Usar outro login" sem PIN derrubavam o controle parental.
//
// Dois OK em "Sair" apagam a conta e as playlists; quem entrava depois com
// QUALQUER conta válida abria Configurações → "Esqueci o PIN" e digitava a
// senha da conta nova, que passava a ser a resgatadora: o PIN sumia e o Kids
// ficava sem porta. O mesmo valia para "Usar outro login" da tela sem conexão.
// Com PIN definido, em qualquer perfil, os dois agora pedem o PIN.
//
// Monta o App de verdade (Sidebar incluída) e dirige pelo teclado.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen, fireEvent } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { api, ErroDeLogin } from './services/api';
import { reminderService } from './services/reminderService';
import { parentalService } from './services/parentalService';
import type { AuthResponse } from './types';
import App from './App';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

vi.mock('./pages/Welcome', () => ({ Welcome: () => <div data-testid="pagina-boas-vindas" /> }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Login', () => ({ Login: () => <div data-testid="pagina-login" /> }));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
// A Home entrega o foco à sidebar, como quem apertou ← na borda da página
vi.mock('./pages/Home', async () => {
    const { useEffect } = await import('react');
    const { useFocusZone } = await import('./contexts/FocusContext');
    return {
        Home: () => {
            const { setFocusZone } = useFocusZone();
            useEffect(() => setFocusZone('sidebar'), [setFocusZone]);
            return <div data-testid="pagina-home" />;
        },
    };
});
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => null }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/ProfileManager', () => ({ ProfileManager: () => null }));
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
    localStorage.setItem('neostream_playlists', JSON.stringify({
        activeId: 'a',
        playlists: [{ id: 'a', alias: 'A', url: 'http://a.invalid:8080', username: 'ua', password: 'pa', addedAt: 1 }],
    }));
}

function tecla(key: string): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}
async function digitar(pin: string): Promise<void> {
    for (const d of pin) tecla(d);
    await esvaziarEfeitos();
    await esvaziarEfeitos();
}

/** Da sidebar até o último botão (Sair) e dois OK. */
async function sairDaConta(): Promise<void> {
    await screen.findByTestId('pagina-home');
    await esvaziarEfeitos();
    for (let i = 0; i < 20; i++) tecla('ArrowDown');
    tecla('Enter');
    tecla('Enter');
    await esvaziarEfeitos();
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

async function irParaEsqueci(): Promise<void> {
    // O teclado do PIN tem 12 teclas em 3 colunas; "Esqueci o PIN" fica abaixo
    for (let i = 0; i < 6; i++) tecla('ArrowDown');
    await esvaziarEfeitos();
    expect(document.querySelector('.pin-forgot.tv-focused')).toBeTruthy();
    tecla('Enter');
    await esvaziarEfeitos();
    expect(screen.getByText(/senha da sua conta IPTV/)).toBeTruthy();
}
async function digitarSenhaDaConta(senha: string): Promise<void> {
    tecla('Enter'); // campo vazio: abre o teclado do campo
    const campo = screen.getByLabelText('Senha da conta IPTV') as HTMLInputElement;
    await act(async () => {
        campo.focus();
        fireEvent.change(campo, { target: { value: senha } });
    });
    await act(async () => {
        campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await esvaziarEfeitos();
}

describe('Sair da conta com PIN parental', () => {
    it('com PIN definido, dois OK em Sair NÃO apagam nada: pedem o PIN', async () => {
        contaSalva();
        vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
        await parentalService.set('1234');
        render(<App />);
        await sairDaConta();

        expect(screen.getByText(/PIN parental para sair/)).toBeTruthy();
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
        expect(JSON.parse(localStorage.getItem('neostream_playlists') ?? '{}').playlists).toHaveLength(1);
        expect(screen.queryByTestId('pagina-boas-vindas')).toBeNull();
    });

    it('PIN errado não sai; PIN certo sai e apaga a conta', async () => {
        contaSalva();
        vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
        await parentalService.set('1234');
        render(<App />);
        await sairDaConta();

        await digitar('9999');
        // O digest do PIN é assíncrono de verdade: espera o veredito, não um número fixo de voltas
        await screen.findByText(/PIN incorreto/);
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
        expect(screen.queryByTestId('pagina-boas-vindas')).toBeNull();

        await digitar('1234');
        await screen.findByTestId('pagina-boas-vindas');
        expect(localStorage.getItem('neostream_credentials')).toBeNull();
    });

    it('Voltar no PIN desiste: a conta fica', async () => {
        contaSalva();
        vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
        await parentalService.set('1234');
        render(<App />);
        await sairDaConta();

        tecla('XF86Back');
        await esvaziarEfeitos();
        expect(screen.queryByText(/PIN parental para sair/)).toBeNull();
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
    });

    it('Esqueci o PIN: a senha da conta remove o PIN e a saída segue', async () => {
        contaSalva();
        vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
        await parentalService.set('1234');
        render(<App />);
        await sairDaConta();

        await irParaEsqueci();
        // O Sair apaga a conta depois da senha: o texto não pode prometer o contrário
        expect(screen.queryByText(/nada mais é apagado/)).toBeNull();
        expect(screen.getByText(/a conta e as playlists desta TV são apagadas/)).toBeTruthy();
        await digitarSenhaDaConta('pa');
        await screen.findByTestId('pagina-boas-vindas');
        expect(localStorage.getItem('neostream_credentials')).toBeNull();
        expect(parentalService.isSet()).toBe(false);
    });

    it('lembrete que dispara com o PIN aberto: Assistir fecha o PIN e o OK não digita nele', async () => {
        contaSalva();
        vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
        await parentalService.set('1234');
        render(<App />);
        await sairDaConta();
        expect(screen.getByText(/PIN parental para sair/)).toBeTruthy();

        act(() => {
            reminderService.toggle({ streamId: 1, channelName: 'Canal 1', programTitle: 'Jogo', startMs: Date.now() + 1000 });
        });
        await screen.findByText(/começa já em/);
        // O OK do aviso não pode virar o dígito 1 do PIN por baixo
        tecla('1');
        tecla('ArrowRight');
        await esvaziarEfeitos();
        expect(document.querySelectorAll('.pin-dot.filled, .pin-dot-filled').length).toBe(0);
        // Voltar dispensa o aviso; o PIN volta a responder
        tecla('Backspace');
        await esvaziarEfeitos();
        expect(screen.queryByText(/começa já em/)).toBeNull();
        tecla('1');
        await esvaziarEfeitos();
        expect(document.querySelectorAll('.pin-dot.filled, .pin-dot-filled').length).toBe(1);
        // Assistir fecha o PIN
        act(() => {
            reminderService.toggle({ streamId: 2, channelName: 'Canal 2', programTitle: 'Jogo 2', startMs: Date.now() + 1000 });
        });
        await screen.findByText(/começa já em/);
        tecla('Enter');
        await esvaziarEfeitos();
        expect(screen.queryByText(/PIN parental para sair/)).toBeNull();
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
    });

    it('sem PIN, continua saindo com os dois OK', async () => {
        contaSalva();
        vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
        render(<App />);
        await sairDaConta();

        await screen.findByTestId('pagina-boas-vindas');
        expect(localStorage.getItem('neostream_credentials')).toBeNull();
    });
});

describe('"Usar outro login" da tela sem conexão com PIN parental', () => {
    async function telaSemConexao(): Promise<void> {
        contaSalva();
        vi.spyOn(api, 'authenticate').mockRejectedValue(new ErroDeLogin('recusado', 'HTTP 403: Forbidden', 403));
        render(<App />);
        await screen.findByText('O provedor não está respondendo direito');
        await esvaziarEfeitos();
        tecla('ArrowDown'); // Tentar novamente → Usar outro login
        tecla('Enter');
        await esvaziarEfeitos();
    }

    it('com PIN, pede o PIN antes de abrir o Login', async () => {
        await parentalService.set('1234');
        await telaSemConexao();
        expect(screen.getByText(/PIN parental para entrar com outra conta/)).toBeTruthy();
        expect(screen.queryByTestId('pagina-login')).toBeNull();

        await digitar('1234');
        await screen.findByTestId('pagina-login');
    });

    it('Esqueci o PIN: sem provedor, a senha salva da conta leva ao Login (sem beco sem saída)', async () => {
        await parentalService.set('1234');
        await telaSemConexao();
        expect(screen.queryByTestId('pagina-login')).toBeNull();

        await irParaEsqueci();
        await digitarSenhaDaConta('pa');
        await screen.findByTestId('pagina-login');
        expect(parentalService.isSet()).toBe(false);
    });

    it('sem PIN, abre o Login direto', async () => {
        await telaSemConexao();
        await screen.findByTestId('pagina-login');
    });
});
