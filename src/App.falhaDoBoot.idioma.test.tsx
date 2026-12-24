// @vitest-environment jsdom
//
// A tela "sem conexão" do boot falava só português e escolhia o motivo lendo
// palavras da mensagem (um 401 do painel virava "sem conexão"). Agora decide
// pelo código do erro e traduz. Credencial nunca é apagada aqui.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import { api, ErroDeLogin } from './services/api';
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


const A = { url: 'http://a.invalid:8080', username: 'ua', password: 'pa' };

function contaSalva(idioma: string): void {
    localStorage.setItem('neostream_settings', JSON.stringify({ language: idioma, autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    localStorage.setItem('neostream_credentials', JSON.stringify(A));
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

describe('tela de falha do boot no idioma do app, decidida pelo código do erro', () => {
    it('painel recusa com HTTP 401: em inglês diz "refused", não "sem conexão", e a credencial fica', async () => {
        contaSalva('en');
        vi.spyOn(api, 'authenticate').mockRejectedValue(new ErroDeLogin('credencial', 'HTTP 401: Unauthorized', 401));
        render(<App />);
        await screen.findByText('Username or password refused');
        expect(screen.queryByText(/No connection/)).toBeNull();
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
    });

    it('403 em espanhol: culpa o proveedor, com o HTTP, e mantém o acceso', async () => {
        contaSalva('es');
        vi.spyOn(api, 'authenticate').mockRejectedValue(new ErroDeLogin('recusado', 'HTTP 403: Forbidden', 403));
        render(<App />);
        await screen.findByText('El proveedor no responde bien');
        expect(screen.getByText(/HTTP 403/)).toBeTruthy();
        expect(localStorage.getItem('neostream_credentials')).toContain('ua');
    });

    it('a mensagem não decide nada: texto em português sem código cai em sem conexão', async () => {
        contaSalva('en');
        vi.spyOn(api, 'authenticate').mockRejectedValue(new Error('Usuário ou senha incorretos'));
        render(<App />);
        await screen.findByText('No connection to the server');
    });
});
