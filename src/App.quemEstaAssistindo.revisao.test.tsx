// @vitest-environment jsdom
//
// 👥 Terceira revisão da pergunta "Quem está assistindo?" e da espera longa:
//  - aviso de lembrete aberto quando a TV desliga: a volta não pode devolver
//    o D-pad à página por baixo (um OK = duas ações) nem manter texto de
//    ontem na tela;
//  - noite de espera na tela de login do ➕: o perfil com PIN pergunta de novo;
//  - noite de espera na tela de login do ➕: o lembrete não se perde;
//  - Guia de Voz fala o aviso que assume a vez do primeiro;
//  - a volta da espera fecha também o "Esqueci o PIN" do Sair.
//
// Monta o App com Sidebar, ProfileManager e serviços de verdade.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { api } from './services/api';
import { profileService } from './services/profileService';
import { parentalService } from './services/parentalService';
import { reminderService } from './services/reminderService';
import { burnIn } from './services/burnIn';
import type { AuthResponse } from './types';
import App from './App';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

const casa = vi.hoisted(() => ({ enters: 0 }));

vi.mock('./pages/Welcome', () => ({ Welcome: () => null }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Login', () => ({
    Login: ({ onBack }: { onBack: () => void }) => <button data-testid="voltar-login" onClick={onBack} />,
}));
vi.mock('./pages/Settings', () => ({
    Settings: ({ onAddPlaylist }: { onAddPlaylist: () => void }) => <button data-testid="adicionar" onClick={onAddPlaylist} />,
}));
// A Home escuta OK só com a zona 'content', como as páginas de verdade
vi.mock('./pages/Home', async () => {
    const { useFocusZone } = await import('./contexts/FocusContext');
    const { useTVNavigation } = await import('./hooks/useTVNavigation');
    return {
        Home: () => {
            const { focusZone } = useFocusZone();
            useTVNavigation({ onEnter: () => { casa.enters++; }, enabled: focusZone === 'content' });
            return <div data-testid="pagina-home" />;
        },
    };
});
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => null }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({
    Sidebar: ({ onItemSelect, onLogout }: { onItemSelect: (p: string) => void; onLogout: () => void }) => (
        <nav>
            <button data-testid="ir-config" onClick={() => onItemSelect('settings')} />
            <button data-testid="sair" onClick={onLogout} />
        </nav>
    ),
}));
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

async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}
function tecla(key: string, keyCode = 0): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}
const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;

/** Boot, escolha (OK no primeiro perfil) e Home na tela. */
async function entrarNaHome(): Promise<void> {
    profileService.initialize();
    await profileService.createProfile({ name: 'Ana', avatar: '👩' });
    render(<App />);
    await screen.findByText('Quem está assistindo?');
    await esvaziarEfeitos();
    tecla('Enter', 13);
    await screen.findByTestId('pagina-home');
    await esvaziarEfeitos();
}

function desligar(relogio: ReturnType<typeof vi.spyOn>, estado: { v: DocumentVisibilityState }): void {
    estado.v = 'hidden';
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    void relogio;
}
function ligar(relogio: ReturnType<typeof vi.spyOn>, estado: { v: DocumentVisibilityState }, quando: number): void {
    estado.v = 'visible';
    relogio.mockReturnValue(quando);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}
function relogioDaTv() {
    const agora = Date.now();
    const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
    const estado = { v: 'visible' as DocumentVisibilityState };
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado.v);
    return { agora, relogio, estado };
}
function marcar(titulo: string, id: number, emMs: number): void {
    act(() => {
        reminderService.toggle({ streamId: id, channelName: `Canal ${id}`, programTitle: titulo, startMs: Date.now() + emMs });
    });
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    casa.enters = 0;
    contaSalva();
    vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
    vi.spyOn(console, 'error').mockImplementation(() => { /* nada */ });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => {
    cleanup();
    burnIn.uninstall();
    document.getElementById('ns-guia-de-voz')?.remove();
    (window as unknown as { webapis?: unknown }).webapis = undefined;
    document.documentElement.classList.remove('app-dimmed');
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

async function irParaConfiguracoes(): Promise<void> {
    act(() => { screen.getByTestId('ir-config').click(); });
    await esvaziarEfeitos();
}

describe('aviso aberto quando a TV desliga', () => {
    it('o aviso que dispara com a TV escondida segue dono do OK: a Home por baixo não recebe', async () => {
        await entrarNaHome();
        const { agora, relogio, estado } = relogioDaTv();
        desligar(relogio, estado);
        relogio.mockReturnValue(agora + 8 * 3_600_000);
        marcar('Jogo', 7, 30_000);
        expect(aviso()).toContain('Jogo');
        ligar(relogio, estado, agora + 8 * 3_600_000);
        await esvaziarEfeitos();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();

        tecla('Enter', 13);
        await esvaziarEfeitos();
        await screen.findByTestId('pagina-home');
        expect(aviso()).toContain('Jogo');

        casa.enters = 0;
        tecla('Enter', 13);
        await esvaziarEfeitos();
        expect(casa.enters).toBe(0);
    });

    it('o aviso de ontem não reaparece com texto velho depois da noite', async () => {
        await entrarNaHome();
        const { agora, relogio, estado } = relogioDaTv();
        marcar('Jogo', 7, 30_000);
        expect(aviso()).toContain('começa já');
        desligar(relogio, estado);
        ligar(relogio, estado, agora + 8 * 3_600_000);
        await esvaziarEfeitos();

        tecla('Enter', 13);
        await esvaziarEfeitos();
        await screen.findByTestId('pagina-home');
        expect(aviso()).toBeNull();
        casa.enters = 0;
        tecla('Enter', 13);
        expect(casa.enters).toBe(1);
    });
});

describe('noite de espera na tela de login do ➕', () => {
    it('perfil com PIN: o Voltar do login pergunta de novo em vez de abrir o app', async () => {
        await entrarNaHome();
        const { agora, relogio, estado } = relogioDaTv();
        await irParaConfiguracoes();
        act(() => { screen.getByTestId('adicionar').click(); });
        await screen.findByTestId('voltar-login');
        desligar(relogio, estado);
        ligar(relogio, estado, agora + 10 * 3_600_000);
        await esvaziarEfeitos();

        act(() => { screen.getByTestId('voltar-login').click(); });
        await esvaziarEfeitos();

        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();
    });

    it('o lembrete que venceu durante a espera avisa quando o Voltar leva ao app', async () => {
        await entrarNaHome();
        const { agora, relogio, estado } = relogioDaTv();
        marcar('Jogo', 7, 2 * 3_600_000 + 30_000);
        expect(aviso()).toBeNull();
        await irParaConfiguracoes();
        act(() => { screen.getByTestId('adicionar').click(); });
        await screen.findByTestId('voltar-login');
        desligar(relogio, estado);
        ligar(relogio, estado, agora + 2 * 3_600_000);
        await esvaziarEfeitos();

        act(() => { screen.getByTestId('voltar-login').click(); });
        await esvaziarEfeitos();

        expect(aviso()).toContain('Jogo começa já em Canal 7');
    });
});

describe('Guia de Voz e o segundo aviso', () => {
    it('o aviso que assume a vez do primeiro é falado', async () => {
        (window as unknown as { webapis?: unknown }).webapis = {
            tvinfo: { TvInfoMenuKey: { VOICE_GUIDE_KEY: 'VOICE_GUIDE_KEY' }, getMenuValue: () => '1' },
        };
        await entrarNaHome();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        marcar('Jogo 0', 0, 30_000);
        marcar('Jogo 1', 1, 31_000);
        expect(aviso()).toContain('Jogo 0');
        act(() => { vi.advanceTimersByTime(45_000); });
        expect(aviso()).toContain('Jogo 1');
        act(() => { vi.advanceTimersByTime(300); });
        expect(document.getElementById('ns-guia-de-voz')?.textContent ?? '').toContain('Jogo 1');
    });
});

describe('Esqueci o PIN do Sair e a noite de espera', () => {
    it('depois da volta o Sair abre o teclado do PIN, não o pedido da senha da conta', async () => {
        await parentalService.set('1234');
        await entrarNaHome();
        const { agora, relogio, estado } = relogioDaTv();
        act(() => { screen.getByTestId('sair').click(); });
        await esvaziarEfeitos();
        for (let i = 0; i < 6; i++) tecla('ArrowDown');
        await esvaziarEfeitos();
        tecla('Enter');
        await esvaziarEfeitos();
        expect(screen.getByText(/senha da sua conta IPTV/)).toBeTruthy();

        desligar(relogio, estado);
        ligar(relogio, estado, agora + 8 * 3_600_000);
        await esvaziarEfeitos();
        tecla('Enter', 13);
        await esvaziarEfeitos();
        await screen.findByTestId('pagina-home');

        act(() => { screen.getByTestId('sair').click(); });
        await esvaziarEfeitos();
        expect(screen.getByText(/PIN parental para sair/)).toBeTruthy();
        expect(screen.queryByText(/senha da sua conta IPTV/)).toBeNull();
    });
});
