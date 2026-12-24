// @vitest-environment jsdom
//
// A marca "esta abertura veio da troca de playlist" (a recarga que abre na Home,
// não no canal) só era gasta em entrarNoApp. Playlist nova fora do ar + "Usar
// outro login" entrava sem passar por entrarNoApp, e a marca sobrava: na primeira
// noite de espera seguinte o "Ligar e assistir" abria a Home em vez do canal.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { useState } from 'react';
import { webcrypto } from 'node:crypto';
import { api } from './services/api';
import { storage } from './services/storage';
import { profileService } from './services/profileService';
import { reminderService } from './services/reminderService';
import { burnIn } from './services/burnIn';
import { bootLastChannel } from './services/liveExtras';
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

function base(): void {
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
}
function contaSalva(): void {
    base();
    localStorage.setItem('neostream_credentials', JSON.stringify({ url: A.url, username: A.username, password: A.password }));
    localStorage.setItem('neostream_playlists', JSON.stringify({ activeId: 'a', playlists: [A] }));
}
async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}
function tecla(key: string, keyCode = 0): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}
const ok = () => tecla('Enter', 13);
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


describe('"Ligar e assistir" depois de uma troca de playlist que caiu no "Usar outro login"', () => {
    it('a noite de espera seguinte abre o canal, não a Home', async () => {
        contaSalva();
        await comTerceiroPerfil();
        profileService.setActiveProfile('default');
        bootLastChannel.set(true);
        storage.setLastChannel(122);
        // o boot veio da troca de playlist, e a playlist escolhida está fora do ar
        sessionStorage.setItem('neostream_reload_switch_playlist', '1');
        sessionStorage.setItem('neostream_reload_keep_profile', '1');
        vi.mocked(api.authenticate).mockRejectedValueOnce(new Error('timeout'));

        render(<App />);
        await screen.findByText(/Usar outro login/);
        act(() => { screen.getByText(/Usar outro login/).click(); });
        await screen.findByTestId('entrar');
        act(() => { screen.getByTestId('entrar').click(); });
        await screen.findByTestId('pagina-home');
        await esvaziarEfeitos();

        const agora = Date.now();
        const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora);
        dormir(9, relogio, agora);
        await escolhaPronta();
        await esvaziarEfeitos();
        ok();
        await esvaziarEfeitos();

        const live = await screen.findByTestId('pagina-live');
        expect(live.textContent).toBe('tocando');
    });
});
