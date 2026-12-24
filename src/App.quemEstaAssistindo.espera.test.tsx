// @vitest-environment jsdom
//
// 👥 Segunda revisão da pergunta "Quem está assistindo?":
//  - lembrete que começa durante a espera longa, vence com a escolha na tela ou
//    com o boot sem conexão não pode sumir (OK no mesmo perfil);
//  - tela escura na volta da espera: o primeiro OK entra;
//  - login em outro provedor não liga o último canal do provedor anterior;
//  - o que estava aberto antes da noite não volta por cima da Home.
// (cabeçalho anterior:)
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
import { scopedKey, garantirDonoDosDados } from './services/profileScope';
import { playlistService } from './services/playlistService';
import type { AuthResponse } from './types';
import App from './App';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

vi.mock('./pages/Welcome', () => ({ Welcome: () => null }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
// O Login de verdade registra a playlist antes de avisar o App (o último canal
// de cada provedor fica guardado à parte)
vi.mock('./pages/Login', async () => {
    const { playlistService } = await import('./services/playlistService');
    const { storage } = await import('./services/storage');
    return {
        Login: ({ onLoginSuccess }: { onLoginSuccess: () => void }) => (
            <button
                data-testid="entrar"
                onClick={() => {
                    // Como o Login de verdade: grava a credencial e depois registra
                    const nova = { url: 'http://novo.invalid', username: 'n', password: 'p' };
                    storage.saveCredentials(nova);
                    playlistService.registerFromLogin(nova);
                    onLoginSuccess();
                }}
            />
        ),
    };
});
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./pages/Home', () => ({ Home: () => <div data-testid="pagina-home" /> }));
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => null }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({
    Sidebar: ({ onProfileClick }: { onProfileClick: () => void }) => <nav><button data-testid="abrir-gerenciador" onClick={onProfileClick} /></nav>,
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

import { storage } from './services/storage';
import { burnIn } from './services/burnIn';
import { reminderService } from './services/reminderService';

const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;
const lista = () => JSON.parse(localStorage.getItem(scopedKey('neostream_reminders')) ?? '[]') as unknown[];
function lembrete(emMs: number, titulo: string): void {
    localStorage.setItem(scopedKey('neostream_reminders'), JSON.stringify([
        { id: `7|${Date.now() + emMs}`, streamId: 7, channelName: 'Canal 7', programTitle: titulo, startMs: Date.now() + emMs },
    ]));
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    contaSalva();
    vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
    vi.spyOn(console, 'error').mockImplementation(() => { /* nada */ });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => {
    cleanup();
    burnIn.uninstall();
    document.documentElement.classList.remove('app-dimmed');
    document.documentElement.removeAttribute('data-playing');
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

/** Desliga a TV e liga `horas` depois (o app fica vivo, como na espera do Tizen). */
function dormirE_voltar(horas: number, relogio: ReturnType<typeof vi.spyOn>, agora: number): void {
    let estado: DocumentVisibilityState = 'hidden';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    estado = 'visible';
    relogio.mockReturnValue(agora + horas * 3_600_000);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

describe('lembrete e a escolha', () => {
    it('(a) começou durante a espera longa: OK no mesmo perfil avisa "já começou"', async () => {
        await comTerceiroPerfil();
        await montar();
        tecla('Enter', 13);
        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        lembrete(8 * 3_600_000, 'Jogo');
        reminderService.reset();

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        dormirE_voltar(8, relogio, agora);
        relogio.mockReturnValue(agora + 8 * 3_600_000 + 120_000);
        await esvaziarEfeitos();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();

        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(aviso()).toContain('Jogo');
        expect(aviso()).toContain('já começou');
    });

    it('(b) o timer vence com a escolha na tela: o aviso espera e aparece na Home', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        await comTerceiroPerfil();
        await montar();
        tecla('Enter', 13);
        await vi.advanceTimersByTimeAsync(10);
        expect(screen.queryByTestId('pagina-home')).not.toBeNull();
        lembrete(8 * 3_600_000, 'Jogo');
        reminderService.reset();

        // volta 90 s antes do início: o timer (que dispararia aos 60 s) está armado
        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        let estado: DocumentVisibilityState = 'hidden';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        estado = 'visible';
        relogio.mockReturnValue(agora + 8 * 3_600_000 - 90_000);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(screen.queryByText('Quem está assistindo?')).not.toBeNull();

        // 8 h de timers falsos: o do lembrete dispara com a escolha na tela
        // (a proteção de tela, que escureceria a tecla, fica de fora deste caso)
        burnIn.uninstall();
        relogio.mockReturnValue(agora + 8 * 3_600_000 - 5_000);
        await vi.advanceTimersByTimeAsync(8 * 3_600_000);
        await esvaziarEfeitos();
        tecla('Enter', 13);
        await vi.advanceTimersByTimeAsync(10);

        expect(screen.queryByTestId('pagina-home')).not.toBeNull();
        expect(aviso()).toContain('Jogo');
    });

    it('(c) boot sem conexão, tentar de novo, escolha: o lembrete aparece na Home', async () => {
        await comTerceiroPerfil();
        const falha = vi.spyOn(api, 'authenticate').mockRejectedValueOnce(new Error('timeout'));
        lembrete(30_000, 'Jogo do boot');
        render(<App />);
        await vi.waitFor(() => expect(screen.queryByText(/Tentar novamente/)).not.toBeNull());
        expect(falha).toHaveBeenCalledTimes(1);
        // com a escolha ainda por vir, nada pode ter saído da lista
        expect(lista()).toHaveLength(1);
        act(() => { screen.getByText(/Tentar novamente/).click(); });
        await vi.waitFor(() => expect(screen.queryByText('Quem está assistindo?')).not.toBeNull());

        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(aviso()).toContain('Jogo do boot');
    });
});

describe('tela escura na volta da espera', () => {
    it('a escolha nasce acesa e o primeiro OK entra', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        await comTerceiroPerfil();
        await montar();
        tecla('Enter', 13);
        await vi.advanceTimersByTimeAsync(10);
        expect(screen.queryByTestId('pagina-home')).not.toBeNull();

        // vídeo tocando: a classe entra, o data-playing a neutraliza no CSS
        document.documentElement.setAttribute('data-playing', '1');
        await vi.advanceTimersByTimeAsync(6 * 60_000);
        expect(document.documentElement.classList.contains('app-dimmed')).toBe(true);

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        let estado: DocumentVisibilityState = 'hidden';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        estado = 'visible';
        relogio.mockReturnValue(agora + 8 * 3_600_000);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        // o player saiu junto com a árvore principal
        document.documentElement.removeAttribute('data-playing');
        expect(screen.queryByText('Quem está assistindo?')).not.toBeNull();
        expect(document.documentElement.classList.contains('app-dimmed')).toBe(false);

        await esvaziarEfeitos();
        tecla('Enter', 13);
        await vi.advanceTimersByTimeAsync(10);
        expect(screen.queryByTestId('pagina-home')).not.toBeNull();
    });
});

describe('o que estava aberto antes da noite', () => {
    it('não volta por cima da Home depois da escolha', async () => {
        await comTerceiroPerfil();
        await montar();
        tecla('Enter', 13);
        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        act(() => { screen.getByTestId('abrir-gerenciador').click(); });
        expect(document.querySelector('.pm-overlay')).not.toBeNull();

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        dormirE_voltar(8, relogio, agora);
        await esvaziarEfeitos();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();

        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(document.querySelector('.pm-overlay')).toBeNull();
    });
});

describe('login novo e último canal', () => {
    it('depois do login a escolha não liga o último canal do provedor anterior', async () => {
        await comTerceiroPerfil();
        localStorage.setItem('neostream_boot_last_channel', 'on');
        // O provedor de antes existe de verdade: o canal 123 é dele, guardado POR
        // provedor (o novo não o enxerga, e o antigo o reencontra ao voltar)
        const antigo = { url: 'http://a.invalid:8080', username: 'ua', password: 'pa' };
        storage.saveCredentials(antigo);
        playlistService.registerFromLogin(antigo);
        garantirDonoDosDados();
        storage.setLastChannel(123);
        vi.spyOn(api, 'authenticate').mockRejectedValue(new Error('timeout'));
        render(<App />);
        await vi.waitFor(() => expect(screen.queryByText(/Usar outro login/)).not.toBeNull());
        act(() => { screen.getByText(/Usar outro login/).click(); });
        await vi.waitFor(() => expect(screen.queryByTestId('entrar')).not.toBeNull());
        act(() => { screen.getByTestId('entrar').click(); });
        await esvaziarEfeitos();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();

        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(sessionStorage.getItem('neostream_autoplay_last')).toBeNull();
        expect(storage.getLastChannel()).toBeNull();
        // voltar ao provedor antigo reencontra o canal dele
        const idAntigo = playlistService.list().find(p => p.url.includes('a.invalid'))!.id;
        expect(playlistService.setActive(idAntigo)).toBe(true);
        expect(storage.getLastChannel()).toBe(123);
    });
});
