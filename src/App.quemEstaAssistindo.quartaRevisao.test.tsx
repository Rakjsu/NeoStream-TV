// @vitest-environment jsdom
//
// 👥 Quarta revisão da pergunta "Quem está assistindo?":
//  - aviso do outro perfil herdado na volta da espera não deixa a zona sem dono;
//  - o aviso que dispara junto do visibilitychange não se perde;
//  - o aviso disparado com o login do ➕ aberto não fica guardado por horas;
//  - o PIN do perfil só é recarimbado com o perfil aberto (conta nova não resgata);
//  - o reload do próprio app não pergunta o perfil de novo;
//  - o Voltar do ➕ sem o que perguntar marca a abertura como decidida.
//
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { api } from './services/api';
import { profileService } from './services/profileService';
import { escolhaDePerfil } from './services/escolhaDePerfil';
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

describe('aviso aberto na volta da espera e a troca de perfil', () => {
    it('entrar em outro perfil com o mesmo lembrete: Voltar no aviso devolve o OK à Home', async () => {
        profileService.initialize();
        const ana = await profileService.createProfile({ name: 'Ana', avatar: '👩' });
        const inicio = Date.now();
        const jogo = { streamId: 7, channelName: 'Canal 7', programTitle: 'Jogo', startMs: inicio + 8 * 3_600_000 + 30_000 };
        profileService.setActiveProfile(ana!.id);
        reminderService.toggle(jogo);
        profileService.setActiveProfile('default');
        reminderService.toggle(jogo);

        render(<App />);
        await screen.findByText('Quem está assistindo?');
        await esvaziarEfeitos();
        tecla('Enter', 13);
        await screen.findByTestId('pagina-home');
        await esvaziarEfeitos();

        const { agora, relogio, estado } = relogioDaTv();
        desligar(relogio, estado);
        relogio.mockReturnValue(agora + 8 * 3_600_000);
        act(() => { reminderService.reset(); });
        expect(aviso()).toContain('Jogo');
        ligar(relogio, estado, agora + 8 * 3_600_000);
        await esvaziarEfeitos();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();

        tecla('ArrowRight', 39);
        tecla('ArrowRight', 39);
        tecla('Enter', 13);
        await esvaziarEfeitos();
        await screen.findByTestId('pagina-home');
        expect(profileService.getActiveProfile()?.id).toBe(ana!.id);
        expect(aviso()).toContain('Jogo');

        tecla('Escape', 10009);
        await esvaziarEfeitos();
        expect(aviso()).toBeNull();
        casa.enters = 0;
        tecla('Enter', 13);
        await esvaziarEfeitos();
        expect(casa.enters).toBe(1);
    });

    it('o aviso que dispara no mesmo ato do visibilitychange não se perde', async () => {
        await entrarNaHome();
        const { agora, relogio, estado } = relogioDaTv();
        desligar(relogio, estado);
        relogio.mockReturnValue(agora + 8 * 3_600_000);
        estado.v = 'visible';
        // disparo e volta no MESMO act: o React ainda não renderizou o aviso
        act(() => {
            reminderService.toggle({ streamId: 7, channelName: 'Canal 7', programTitle: 'Jogo', startMs: agora + 8 * 3_600_000 + 30_000 });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await esvaziarEfeitos();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();
        tecla('Enter', 13);
        await esvaziarEfeitos();
        await screen.findByTestId('pagina-home');
        expect(aviso()).toContain('Jogo');
    });
});

describe('aviso disparado com o login do ➕ aberto', () => {
    it('depois de horas, o Voltar do login não mostra "começa já" de um programa que acabou', async () => {
        await entrarNaHome();
        const { agora, relogio, estado } = relogioDaTv();
        await irParaConfiguracoes();
        act(() => { screen.getByTestId('adicionar').click(); });
        await screen.findByTestId('voltar-login');
        marcar('Jogo', 7, 30_000);
        desligar(relogio, estado);
        ligar(relogio, estado, agora + 3 * 3_600_000);
        await esvaziarEfeitos();

        act(() => { screen.getByTestId('voltar-login').click(); });
        await esvaziarEfeitos();

        expect(aviso()).toBeNull();
    });
});

describe('PIN do perfil e a conta nova', () => {
    async function anaComPin(): Promise<string> {
        profileService.initialize();
        const ana = await profileService.createProfile({ name: 'Ana', avatar: '👩', pin: '4321' });
        profileService.setActiveProfile(ana!.id);
        return ana!.id;
    }
    function trocarConta(): void {
        localStorage.setItem('neostream_credentials', JSON.stringify({ url: 'http://b.invalid:8080', username: 'ub', password: 'senhanova' }));
    }

    it('na pergunta, a conta nova não vira dona do PIN do último perfil', async () => {
        const id = await anaComPin();
        trocarConta();
        render(<App />);
        await screen.findByText('Quem está assistindo?');
        await esvaziarEfeitos();
        expect(profileService.podeResgatarPin(id)).toBe(false);
    });

    it('sem pergunta (opção desligada), o perfil aberto recarimba e o resgate segue valendo', async () => {
        const id = await anaComPin();
        escolhaDePerfil.set(false);
        trocarConta();
        render(<App />);
        await screen.findByTestId('pagina-home');
        await esvaziarEfeitos();
        expect(profileService.podeResgatarPin(id)).toBe(true);
    });
});

describe('reload do próprio app', () => {
    it('com a marca de recarga, o boot entra no app sem perguntar o perfil', async () => {
        profileService.initialize();
        await profileService.createProfile({ name: 'Ana', avatar: '👩' });
        sessionStorage.setItem('neostream_reload_keep_profile', '1');
        render(<App />);
        await screen.findByTestId('pagina-home');
        expect(screen.queryByText('Quem está assistindo?')).toBeNull();
        // a marca vale uma vez só
        expect(sessionStorage.getItem('neostream_reload_keep_profile')).toBeNull();
    });

    it('sem a marca (app fechado e aberto), pergunta', async () => {
        profileService.initialize();
        await profileService.createProfile({ name: 'Ana', avatar: '👩' });
        render(<App />);
        expect(await screen.findByText('Quem está assistindo?')).toBeTruthy();
    });

    it('recarregar() deixa a marca antes de recarregar', () => {
        const reload = vi.fn();
        vi.stubGlobal('location', { ...window.location, reload });
        escolhaDePerfil.recarregar();
        expect(reload).toHaveBeenCalled();
        expect(escolhaDePerfil.veioDeRecarga()).toBe(true);
        vi.unstubAllGlobals();
    });
});

describe('Voltar do login do ➕ sem o que perguntar', () => {
    it('depois de criar PIN, o ➕ e o Voltar na hora não perguntam do nada', async () => {
        profileService.initialize();
        render(<App />);
        await screen.findByTestId('pagina-home');
        await esvaziarEfeitos();
        const { agora, relogio, estado } = relogioDaTv();
        await irParaConfiguracoes();
        act(() => { screen.getByTestId('adicionar').click(); });
        await screen.findByTestId('voltar-login');
        desligar(relogio, estado);
        ligar(relogio, estado, agora + 10 * 3_600_000);
        await esvaziarEfeitos();
        act(() => { screen.getByTestId('voltar-login').click(); });
        await esvaziarEfeitos();
        expect(screen.queryByText('Quem está assistindo?')).toBeNull();

        await profileService.updateProfile('default', { pin: '1234' });
        await irParaConfiguracoes();
        act(() => { screen.getByTestId('adicionar').click(); });
        await screen.findByTestId('voltar-login');
        act(() => { screen.getByTestId('voltar-login').click(); });
        await esvaziarEfeitos();

        expect(screen.queryByText('Quem está assistindo?')).toBeNull();
    });
});
