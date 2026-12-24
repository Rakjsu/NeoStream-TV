// @vitest-environment jsdom
//
// Ajustes da revisão da integração (provedores + "Quem está assistindo?"):
//  - lembrete que vence perto da escolha de perfil sobe na Home, não some;
//  - aviso que disparou ao acordar (programa recente) sobrevive à escolha;
//  - Sair com "Esqueci o PIN" aberto: a espera não deixa o resgate pendurado;
//  - "Trazer tudo" não desliga o canal aberto por "Ligar e assistir";
//  - uma noite na tela de Login do ➕ pergunta "Quem está assistindo?" na volta;
//  - gerenciador de perfis aberto: o aviso de lembrete é o único dono das teclas.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { useState } from 'react';
import { webcrypto } from 'node:crypto';
import { api } from './services/api';
import { storage } from './services/storage';
import { profileService } from './services/profileService';
import { parentalService } from './services/parentalService';
import { playlistService } from './services/playlistService';
import { reminderService } from './services/reminderService';
import { garantirDonoDosDados, scopedKey } from './services/profileScope';
import { burnIn } from './services/burnIn';
import type { AuthResponse } from './types';
import App from './App';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

vi.mock('./pages/Welcome', () => ({ Welcome: () => <div data-testid="boas-vindas" /> }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Login', () => ({
    Login: ({ onLoginSuccess, onBack }: { onLoginSuccess: () => void; onBack: () => void }) => (
        <>
            <button data-testid="entrar" onClick={onLoginSuccess} />
            <button data-testid="voltar-login" onClick={onBack} />
        </>
    ),
}));
vi.mock('./pages/Settings', () => ({
    Settings: ({ onAddPlaylist }: { onAddPlaylist: () => void }) => <button data-testid="mais" onClick={onAddPlaylist} />,
}));
vi.mock('./pages/Home', () => ({ Home: () => <div data-testid="pagina-home" /> }));
// A TV ao vivo de verdade consome a flag de autoplay ao montar e abre tocando
vi.mock('./pages/LiveTV', () => ({
    LiveTV: () => {
        const [tocando] = useState(() => {
            const quer = sessionStorage.getItem('neostream_autoplay_last') === '1';
            sessionStorage.removeItem('neostream_autoplay_last');
            return quer;
        });
        return <div data-testid="pagina-live">{tocando ? 'tocando' : 'grade'}</div>;
    },
}));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({
    Sidebar: ({ onProfileClick, onLogout, onItemSelect }: { onProfileClick: () => void; onLogout: () => void; onItemSelect: (p: string) => void }) => (
        <nav>
            <button data-testid="ir-config" onClick={() => onItemSelect('settings')} />
            <button data-testid="ir-live" onClick={() => onItemSelect('live')} />
            <button data-testid="abrir-gerenciador" onClick={onProfileClick} />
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

const A = { id: 'a', alias: 'Provedor A', url: 'http://a.invalid:8080', username: 'ua', password: 'pa', addedAt: 1 };
const B = { id: 'b', alias: 'Provedor B', url: 'http://b.invalid:8080', username: 'ub', password: 'pb', addedAt: 2 };

function base(): void {
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
}
function contaSalva(): void {
    base();
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: A.url, username: A.username, password: A.password }));
    localStorage.setItem('neostream_playlists', JSON.stringify({ activeId: 'a', playlists: [A] }));
}
/** B é a dona dos dados (a que o usuário usava) e A a ativa: os lembretes de B moram nas chaves originais. */
function ativaAcomBdona(): void {
    base();
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: B.url, username: B.username, password: B.password }));
    localStorage.setItem('neostream_playlists', JSON.stringify({ activeId: 'b', playlists: [A, B] }));
    garantirDonoDosDados();
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: A.url, username: A.username, password: A.password }));
    localStorage.setItem('neostream_playlists', JSON.stringify({ activeId: 'a', playlists: [A, B] }));
}

async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}
function tecla(key: string, keyCode = 0): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}
const ok = () => tecla('Enter', 13);
const voltar = () => tecla('XF86Back', 10009);
const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;
const lista = () => JSON.parse(localStorage.getItem(scopedKey('neostream_reminders')) ?? '[]') as unknown[];
function lembrete(emMs: number, titulo: string): void {
    localStorage.setItem(scopedKey('neostream_reminders'), JSON.stringify([
        { id: `7|${Date.now() + emMs}`, streamId: 7, channelName: 'Canal 7', programTitle: titulo, startMs: Date.now() + emMs },
    ]));
}
async function comTerceiroPerfil(): Promise<void> {
    profileService.initialize();
    await profileService.createProfile({ name: 'Ana', avatar: '👩' });
}
/** A pergunta na tela COM os perfis carregados: antes disso o OK cairia em "Adicionar perfil" */
async function escolhaPronta(): Promise<void> {
    await vi.waitFor(() => {
        expect(screen.queryByText('Quem está assistindo?')).not.toBeNull();
        expect(document.querySelector('.pm-profile-card')).not.toBeNull();
    });
}
function dormir(horas: number, relogio: ReturnType<typeof vi.spyOn>, agora: number): void {
    let estado: DocumentVisibilityState = 'hidden';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    estado = 'visible';
    relogio.mockReturnValue(agora + horas * 3_600_000);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
    vi.spyOn(console, 'error').mockImplementation(() => { /* o boot loga a falha */ });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => {
    cleanup();
    reminderService.reset();
    burnIn.uninstall();
    document.documentElement.classList.remove('app-dimmed');
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe('lembrete que vence perto da escolha de perfil', () => {
    it('tela sem conexão, "Usar outra playlist": o lembrete da nova sobe na Home depois da escolha', async () => {
        ativaAcomBdona();
        await comTerceiroPerfil();
        vi.mocked(api.authenticate).mockImplementation(async (url: string) => {
            if (url.includes('a.invalid')) throw new Error('timeout');
            return OK;
        });
        // o lembrete é de B, a dona dos dados: precisa estar na chave do perfil Principal
        profileService.setActiveProfile('default');
        localStorage.setItem('neostream_reminders', JSON.stringify([
            { id: '7|x', streamId: 7, channelName: 'Canal 7', programTitle: 'JogoB', startMs: Date.now() + 30_000 },
        ]));
        render(<App />);
        await screen.findByText(/Usar Provedor B/);
        await esvaziarEfeitos();
        act(() => { screen.getByText(/Usar Provedor B/).click(); });
        await escolhaPronta();
        // com a escolha na tela ninguém vê o aviso: ele não pode ter saído da lista
        expect(JSON.parse(localStorage.getItem('neostream_reminders') ?? '[]')).toHaveLength(1);

        ok();
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(aviso()).toContain('JogoB');
    });

    it('tela sem conexão, "Usar outro login": o lembrete sobe na Home depois da escolha', async () => {
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        vi.mocked(api.authenticate).mockRejectedValueOnce(new Error('timeout'));
        lembrete(30_000, 'JogoLogin');
        render(<App />);
        await screen.findByText(/Usar outro login/);
        act(() => { screen.getByText(/Usar outro login/).click(); });
        await screen.findByTestId('entrar');
        act(() => { screen.getByTestId('entrar').click(); });
        await escolhaPronta();
        expect(lista()).toHaveLength(1);
        await esvaziarEfeitos();

        ok();
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(aviso()).toContain('JogoLogin');
    });

    it('aviso que disparou ao acordar (começou há 1 min) sobrevive à escolha de perfil', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        render(<App />);
        await escolhaPronta();
        await esvaziarEfeitos();
        ok();
        await vi.advanceTimersByTimeAsync(10);
        expect(screen.queryByTestId('pagina-home')).not.toBeNull();
        lembrete(8 * 3_600_000, 'JogoNoite');
        reminderService.reset();

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        let estado: DocumentVisibilityState = 'hidden';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        // o timer vencido roda ao acordar, ANTES do visibilitychange
        relogio.mockReturnValue(agora + 8 * 3_600_000 + 60_000);
        burnIn.uninstall();
        await act(async () => { await vi.advanceTimersByTimeAsync(8 * 3_600_000); });
        expect(aviso()).toContain('já começou');
        estado = 'visible';
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(screen.queryByText('Quem está assistindo?')).not.toBeNull();

        await esvaziarEfeitos();
        ok();
        await vi.advanceTimersByTimeAsync(10);

        expect(screen.queryByTestId('pagina-home')).not.toBeNull();
        expect(aviso()).toContain('JogoNoite');
    });

    it('aviso da véspera (começou há horas) não sobe depois da escolha', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        render(<App />);
        await escolhaPronta();
        await esvaziarEfeitos();
        ok();
        await vi.advanceTimersByTimeAsync(10);
        expect(screen.queryByTestId('pagina-home')).not.toBeNull();
        act(() => {
            reminderService.toggle({ streamId: 1, channelName: 'Canal 1', programTitle: 'Antigo', startMs: Date.now() + 1000 });
        });
        await vi.advanceTimersByTimeAsync(10);
        expect(aviso()).toContain('Antigo');

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        dormir(8, relogio, agora);
        expect(screen.queryByText('Quem está assistindo?')).not.toBeNull();
        await esvaziarEfeitos();
        ok();
        await vi.advanceTimersByTimeAsync(10);

        expect(screen.queryByTestId('pagina-home')).not.toBeNull();
        expect(aviso()).toBeNull();
    });
});

describe('Sair com "Esqueci o PIN" e a espera longa', () => {
    it('depois da noite o Sair volta a pedir o PIN, não o resgate', async () => {
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        await parentalService.set('1234');
        render(<App />);
        await screen.findByText('Quem está assistindo?').catch(() => null);
        if (screen.queryByText('Quem está assistindo?')) ok();
        await screen.findByTestId('pagina-home');
        await esvaziarEfeitos();

        act(() => { screen.getByTestId('sair').click(); });
        await esvaziarEfeitos();
        expect(screen.getByText(/PIN parental para sair/)).toBeTruthy();
        for (let i = 0; i < 6; i++) tecla('ArrowDown');
        tecla('Enter');
        await esvaziarEfeitos();
        expect(screen.getByText(/senha da sua conta IPTV/)).toBeTruthy();

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        dormir(8, relogio, agora);
        await esvaziarEfeitos();
        ok();
        await esvaziarEfeitos();
        await screen.findByTestId('pagina-home');

        act(() => { screen.getByTestId('sair').click(); });
        await esvaziarEfeitos();
        expect(screen.getByText(/PIN parental para sair/)).toBeTruthy();
        expect(screen.queryByText(/senha da sua conta IPTV/)).toBeNull();
    });
});

describe('uma noite na tela de Login do ➕ Adicionar playlist', () => {
    it('Voltar pergunta "Quem está assistindo?" antes de abrir o perfil da véspera', async () => {
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        render(<App />);
        await escolhaPronta();
        await esvaziarEfeitos();
        ok();
        await screen.findByTestId('pagina-home');
        act(() => { screen.getByTestId('ir-config').click(); });
        act(() => { screen.getByTestId('mais').click(); });
        await screen.findByTestId('voltar-login');

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        dormir(8, relogio, agora);
        await esvaziarEfeitos();
        // o formulário continua onde estava
        expect(screen.queryByTestId('voltar-login')).not.toBeNull();

        act(() => { screen.getByTestId('voltar-login').click(); });
        await esvaziarEfeitos();
        expect(screen.queryByText('Quem está assistindo?')).not.toBeNull();
        ok();
        await esvaziarEfeitos();
        expect(screen.queryByTestId('pagina-home') ?? screen.queryByTestId('mais')).not.toBeNull();
    });

    it('espera curta no Login: Voltar entra direto, sem perguntar', async () => {
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        render(<App />);
        await escolhaPronta();
        await esvaziarEfeitos();
        ok();
        await screen.findByTestId('pagina-home');
        act(() => { screen.getByTestId('ir-config').click(); });
        act(() => { screen.getByTestId('mais').click(); });
        await screen.findByTestId('voltar-login');

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        dormir(1, relogio, agora);
        act(() => { screen.getByTestId('voltar-login').click(); });
        await esvaziarEfeitos();
        expect(screen.queryByText('Quem está assistindo?')).toBeNull();
        expect(screen.queryByTestId('mais')).not.toBeNull();
    });
});

describe('"Trazer tudo" com o último canal aberto por "Ligar e assistir"', () => {
    function tvComPerguntaEcanal(): void {
        const entrar = (c: { url: string; username: string; password: string }) => {
            storage.saveCredentials(c);
            playlistService.registerFromLogin(c);
        };
        base();
        entrar({ url: A.url, username: 'u', password: 'p' });
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        entrar({ url: B.url, username: 'u', password: 'p' });
        localStorage.setItem('neostream_boot_last_channel', 'on');
        storage.setLastChannel(123);
    }

    it('o canal continua tocando depois de "Trazer tudo"', async () => {
        tvComPerguntaEcanal();
        render(<App />);
        await vi.waitFor(() => expect(screen.queryByText('Trazer favoritos e progresso?')).not.toBeNull());
        expect((await screen.findByTestId('pagina-live')).textContent).toBe('tocando');
        await esvaziarEfeitos();

        tecla('ArrowLeft', 37); // o foco nasce em "Não trazer"
        ok();
        await esvaziarEfeitos();

        expect(screen.queryByText('Trazer favoritos e progresso?')).toBeNull();
        expect(screen.getByTestId('pagina-live').textContent).toBe('tocando');
    });
});

describe('gerenciador de perfis aberto e aviso de lembrete', () => {
    it('Voltar dispensa o aviso e o gerenciador continua aberto', async () => {
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        render(<App />);
        await escolhaPronta();
        await esvaziarEfeitos();
        ok();
        await screen.findByTestId('pagina-home');
        act(() => { screen.getByTestId('abrir-gerenciador').click(); });
        expect(document.querySelector('.pm-overlay')).not.toBeNull();

        act(() => {
            reminderService.toggle({ streamId: 1, channelName: 'Canal 1', programTitle: 'Jogo', startMs: Date.now() + 1000 });
        });
        await screen.findByText(/começa já em/);
        voltar();
        await esvaziarEfeitos();

        expect(aviso()).toBeNull();
        expect(document.querySelector('.pm-overlay'), 'o mesmo Voltar não pode fechar o gerenciador').not.toBeNull();
    });

    it('OK em "Assistir agora" não troca o perfil focado atrás do aviso', async () => {
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        render(<App />);
        await escolhaPronta();
        await esvaziarEfeitos();
        ok();
        await screen.findByTestId('pagina-home');
        act(() => { screen.getByTestId('abrir-gerenciador').click(); });
        tecla('ArrowRight', 39); // foca a Ana
        const antes = profileService.getActiveProfile()?.id;

        act(() => {
            reminderService.toggle({ streamId: 1, channelName: 'Canal 1', programTitle: 'Jogo', startMs: Date.now() + 1000 });
        });
        await screen.findByText(/começa já em/);
        ok();
        await esvaziarEfeitos();

        expect(profileService.getActiveProfile()?.id).toBe(antes);
    });
});
