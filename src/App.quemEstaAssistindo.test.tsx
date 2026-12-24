// @vitest-environment jsdom
//
// 👥 Ao ligar a TV o último perfil entrava direto, mesmo com perfil de outra
// pessoa (ou com PIN) na lista. Agora pergunta "Quem está assistindo?", mas só
// quando há o que escolher: o app cria Principal + Kids sozinho, e perguntar
// a todo mundo toda noite seria ruído.
//
// Monta o App de verdade, com o ProfileManager e o profileService de verdade,
// e dirige pelo teclado.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { api } from './services/api';
import { profileService } from './services/profileService';
import { escolhaDePerfil } from './services/escolhaDePerfil';
import type { AuthResponse } from './types';
import App from './App';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

vi.mock('./pages/Welcome', () => ({ Welcome: () => null }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Login', () => ({ Login: () => null }));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./pages/Home', () => ({ Home: () => <div data-testid="pagina-home" /> }));
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => <div data-testid="pagina-live" /> }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({ Sidebar: () => <nav data-testid="sidebar" /> }));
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
    // Perguntar ou não: espera o boot terminar de um jeito ou de outro
    await vi.waitFor(() => {
        expect(screen.queryByTestId('pagina-home') ?? screen.queryByText('Quem está assistindo?')).not.toBeNull();
    });
    await esvaziarEfeitos();
}

/** Principal (ativo) + Kids + Ana: um perfil além do par automático. */
async function comTerceiroPerfil(pin?: string): Promise<void> {
    profileService.initialize();
    await profileService.createProfile({ name: 'Ana', avatar: '👩', pin });
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    contaSalva();
    vi.spyOn(api, 'authenticate').mockResolvedValue(OK);
    vi.spyOn(console, 'error').mockImplementation(() => { /* nada */ });
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe('Quem está assistindo? ao ligar', () => {
    it('só o par Principal + Kids, sem PIN: entra direto, sem tela nova', async () => {
        await montar();

        expect(screen.getByTestId('pagina-home')).toBeTruthy();
        expect(screen.queryByText('Quem está assistindo?')).toBeNull();
    });

    it('com um perfil além do par: pergunta antes da Home, com o foco no último perfil usado', async () => {
        await comTerceiroPerfil();
        profileService.setActiveProfile((profileService.getAllProfiles().find(p => p.name === 'Ana'))!.id);
        await montar();

        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();
        expect(screen.queryByTestId('pagina-home')).toBeNull();
        expect(document.querySelector('.pm-profile-card.focused')?.textContent).toContain('Ana');
        // Só escolhe: nada de gerenciar por aqui
        expect(screen.queryByText('Adicionar Perfil')).toBeNull();
        expect(screen.queryByText('Excluir')).toBeNull();
    });

    it('um OK entra no perfil focado e abre a Home', async () => {
        await comTerceiroPerfil();
        await montar();

        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(screen.queryByText('Quem está assistindo?')).toBeNull();
        expect(profileService.getActiveProfile()?.name).toBe('Principal');
    });

    it('escolher outro perfil troca o perfil ativo', async () => {
        await comTerceiroPerfil();
        await montar();

        tecla('ArrowRight', 39);
        tecla('ArrowRight', 39);
        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(profileService.getActiveProfile()?.name).toBe('Ana');
    });

    it('perfil com PIN pede o PIN antes de entrar, inclusive o último usado', async () => {
        profileService.initialize();
        await profileService.updateProfile('default', { pin: '1234' });
        await montar();

        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();
        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(document.querySelector('.pin-title')?.textContent).toContain('Digite o PIN');
        expect(screen.queryByTestId('pagina-home')).toBeNull();
    });

    it('Voltar não entra no último perfil (pularia o PIN dele)', async () => {
        await comTerceiroPerfil('1234');
        await montar();

        tecla('Escape', 10009);
        await esvaziarEfeitos();

        expect(screen.queryByTestId('pagina-home')).toBeNull();
        expect(screen.getByText('Quem está assistindo?')).toBeTruthy();
    });

    it('com a opção desligada nas Configurações, entra direto mesmo com vários perfis', async () => {
        await comTerceiroPerfil();
        escolhaDePerfil.set(false);
        await montar();

        expect(screen.getByTestId('pagina-home')).toBeTruthy();
        expect(screen.queryByText('Quem está assistindo?')).toBeNull();
    });

    it('"Ligar direto no último canal" só vale depois da escolha', async () => {
        await comTerceiroPerfil();
        localStorage.setItem('neostream_boot_last_channel', 'on');
        localStorage.setItem('neostream_last_channel', '1');
        const spy = vi.spyOn(Storage.prototype, 'setItem');
        await montar();

        expect(screen.queryByTestId('pagina-live')).toBeNull();
        expect(sessionStorage.getItem('neostream_autoplay_last')).toBeNull();

        tecla('Enter', 13);
        await esvaziarEfeitos();

        expect(await screen.findByTestId('pagina-live')).toBeTruthy();
        spy.mockRestore();
    });
});
