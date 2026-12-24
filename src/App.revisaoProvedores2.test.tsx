// @vitest-environment jsdom
//
// Segunda revisão dos provedores e do aviso de lembrete:
//  - assistente de primeira configuração + lembrete que vence na hora de entrar: o Voltar
//    do aviso devolve a zona ao assistente, não ao conteúdo (senão uma tecla faz duas ações);
//  - recarregar o app (trocar de playlist) não abre o player sozinho em "Ligar e assistir";
//  - o OK que fecha o teclado da TV num campo de texto não é "Assistir agora" do aviso.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { useState } from 'react';
import { api } from './services/api';
import { storage } from './services/storage';
import { profileService } from './services/profileService';
import { reminderService } from './services/reminderService';
import { useFocusZone } from './contexts/FocusContext';
import type { AuthResponse } from './types';
import App from './App';

vi.mock('./pages/Welcome', () => ({
    Welcome: ({ onGoToLogin }: { onGoToLogin: () => void }) => <button data-testid="ir-login" onClick={onGoToLogin} />,
}));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Login', () => ({
    Login: ({ onLoginSuccess }: { onLoginSuccess: () => void }) => <button data-testid="entrar" onClick={onLoginSuccess} />,
}));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./pages/Home', () => ({
    Home: () => {
        const { focusZone } = useFocusZone();
        return <div data-testid="zona">{focusZone}</div>;
    },
}));
vi.mock('./pages/LiveTV', () => ({
    LiveTV: () => {
        const [tocando] = useState(() => {
            const quer = sessionStorage.getItem('neostream_autoplay_last') === '1';
            sessionStorage.removeItem('neostream_autoplay_last');
            return quer;
        });
        const { focusZone } = useFocusZone();
        return <div data-testid="pagina-live" data-zona={focusZone}>{tocando ? 'tocando' : 'grade'}</div>;
    },
}));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({
    Sidebar: function SidebarFalsa({ onItemSelect, onLogout }: { onItemSelect: (p: string) => void; onLogout: () => void }) {
        const { setFocusZone } = useFocusZone();
        return (
            <>
                <button data-testid="abrir-busca" onClick={() => onItemSelect('search')} />
                <button data-testid="sair-pela-barra" onClick={() => { setFocusZone('sidebar'); onLogout(); }} />
            </>
        );
    },
}));
vi.mock('./components/GlobalSearch', () => ({
    GlobalSearch: () => <input data-testid="campo-busca" />,
}));
vi.mock('./components/SetupWizard', () => ({ SetupWizard: () => <div data-testid="assistente" /> }));

const OK = {
    user_info: { username: 'u', status: 'Active', auth: 1 },
    server_info: { url: 'x', timezone: 'America/Sao_Paulo' },
} as unknown as AuthResponse;
const CRED = { url: 'http://a.invalid:8080', username: 'ua', password: 'pa' };

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_credentials', JSON.stringify(CRED));
    localStorage.setItem('neostream_playlists', JSON.stringify({
        activeId: 'a', playlists: [{ id: 'a', alias: 'A', addedAt: 1, ...CRED }],
    }));
    vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

afterEach(() => {
    cleanup();
    reminderService.reset();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

const esvaziar = () => act(async () => { await Promise.resolve(); });
function tecla(key: string, keyCode = 0, alvo: EventTarget = window) {
    act(() => { alvo.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}
const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;
function lembrete(emMs: number, titulo: string) {
    localStorage.setItem('neostream_reminders', JSON.stringify([
        { id: `7|${Date.now() + emMs}`, streamId: 7, channelName: 'Canal 7', programTitle: titulo, startMs: Date.now() + emMs },
    ]));
}

describe('assistente de primeira configuração com lembrete na hora de entrar', () => {
    it('depois do Voltar no aviso a zona segue com o assistente, não com a página por baixo', async () => {
        // Como depois de "Apagar conta e perfis": sem conta, lembretes mantidos, login pelas boas-vindas
        localStorage.removeItem('neostream_credentials');
        localStorage.removeItem('neostream_playlists');
        lembrete(45_000, 'Jogo');
        render(<App />);
        const irLogin = await screen.findByTestId('ir-login');
        act(() => { irLogin.click(); });
        const entrar = await screen.findByTestId('entrar');
        act(() => { entrar.click(); });
        await screen.findByTestId('assistente');
        await esvaziar();
        await vi.waitFor(() => expect(aviso()).toContain('Jogo'));
        tecla('XF86Back', 10009);
        expect(aviso()).toBeNull();
        expect(screen.queryByTestId('assistente')).not.toBeNull();
        expect(screen.getByTestId('zona').textContent).toBe('overlay');
    });
});

describe('"Ligar direto no último canal" e o recarregar do app', () => {
    function tvComCanal() {
        localStorage.setItem('neostream_wizard_done', '1');
        localStorage.setItem('neostream_boot_last_channel', 'on');
        storage.setLastChannel(9);
    }

    it('ligar a TV abre tocando o último canal', async () => {
        tvComCanal();
        render(<App />);
        expect((await screen.findByTestId('pagina-live')).textContent).toBe('tocando');
    });

    it('depois da TROCA de playlist abre na Home, sem tocar', async () => {
        tvComCanal();
        sessionStorage.setItem('neostream_reload_keep_profile', '1');
        sessionStorage.setItem('neostream_reload_switch_playlist', '1');
        render(<App />);
        await screen.findByTestId('zona');
        expect(screen.queryByTestId('pagina-live')).toBeNull();
        expect(sessionStorage.getItem('neostream_autoplay_last')).toBeNull();
    });

    it('outra recarga ("Tentar novamente" da TV ao vivo) segue abrindo o último canal', async () => {
        tvComCanal();
        sessionStorage.setItem('neostream_reload_keep_profile', '1');
        render(<App />);
        expect((await screen.findByTestId('pagina-live')).textContent).toBe('tocando');
    });

    it('Sair pela barra, noite de espera e entrar de novo: o player que abre sozinho fica com a zona do conteúdo', async () => {
        localStorage.setItem('neostream_wizard_done', '1');
        profileService.initialize();
        await profileService.createProfile({ name: 'Ana', avatar: '👩' });
        render(<App />);
        // Três perfis: o boot pergunta quem está assistindo
        await screen.findByText('Quem está assistindo?');
        tecla('Enter', 13);
        await screen.findByTestId('zona');
        await esvaziar();
        act(() => { screen.getByTestId('sair-pela-barra').click(); });
        const irLogin = await screen.findByTestId('ir-login');
        // Noite parada nas boas-vindas
        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        let estado: DocumentVisibilityState = 'hidden';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => estado);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        estado = 'visible';
        relogio.mockReturnValue(agora + 8 * 3_600_000);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        act(() => { irLogin.click(); });
        // O Login de verdade grava a conta; o último canal volta com ela (cada provedor guarda o seu)
        localStorage.setItem('neostream_credentials', JSON.stringify(CRED));
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'a', playlists: [{ id: 'a', alias: 'A', addedAt: 1, ...CRED }],
        }));
        localStorage.setItem('neostream_boot_last_channel', 'on');
        storage.setLastChannel(9);
        act(() => { screen.getByTestId('entrar').click(); });
        await screen.findByText('Quem está assistindo?');
        tecla('Enter', 13);
        const live = await screen.findByTestId('pagina-live');
        expect(live.textContent).toBe('tocando');
        expect(live.getAttribute('data-zona')).toBe('content');
    });
});

describe('OK que fecha o teclado da TV com o aviso de lembrete no ar', () => {
    it('o OK dentro do campo de texto não assiste; o segundo OK assiste', async () => {
        localStorage.setItem('neostream_wizard_done', '1');
        render(<App />);
        await screen.findByTestId('zona');
        await esvaziar();
        act(() => { screen.getByTestId('abrir-busca').click(); });
        const campo = await screen.findByTestId('campo-busca');
        campo.focus();
        act(() => {
            reminderService.toggle({ streamId: 7, channelName: 'Canal 7', programTitle: 'Jogo', startMs: Date.now() + 1000 });
        });
        await vi.waitFor(() => expect(aviso()).toContain('Jogo'));

        tecla('Enter', 13, campo);
        expect(aviso()).toContain('Jogo');
        expect(screen.queryByTestId('pagina-live')).toBeNull();

        tecla('Enter', 13);
        expect(aviso()).toBeNull();
        expect(screen.queryByTestId('pagina-live')).not.toBeNull();
    });
});
