// @vitest-environment jsdom
//
// A abertura com as duas perguntas: "Quem está assistindo?" (escolha de perfil)
// e "Trazer favoritos e progresso?" (herança de provedor). As duas ouvem o
// D-pad inteiro e cobrem a tela: nunca podem aparecer juntas nem disputar a
// tecla. A de trazer dados só vem DEPOIS do perfil escolhido, e no Kids fica
// pendente para o adulto.
//
// App, ProfileManager, profileService e os serviços de dado são os de verdade;
// só as páginas pesadas viram dublês que ouvem o D-pad como as reais (só na
// zona 'content').
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { api } from './services/api';
import { storage } from './services/storage';
import { playlistService } from './services/playlistService';
import { progressService } from './services/progressService';
import { reminderService } from './services/reminderService';
import { profileService } from './services/profileService';
import { garantirDonoDosDados, devoOferecerHeranca } from './services/profileScope';
import { useFocusZone } from './contexts/FocusContext';
import { useTVNavigation } from './hooks/useTVNavigation';
import type { AuthResponse } from './types';
import App from './App';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

const teclasDaPagina: string[] = [];

vi.mock('./pages/Home', () => ({
    Home: () => {
        const { focusZone } = useFocusZone();
        useTVNavigation({ enabled: focusZone === 'content', onNavigate: dir => { teclasDaPagina.push(`home:${dir}`); } });
        return <div data-testid="pagina-home" data-zona={focusZone} />;
    },
}));
vi.mock('./pages/LiveTV', () => ({
    LiveTV: () => {
        const { focusZone } = useFocusZone();
        useTVNavigation({ enabled: focusZone === 'content', onNavigate: dir => { teclasDaPagina.push(`live:${dir}`); } });
        return <div data-testid="pagina-live" data-zona={focusZone} />;
    },
}));
vi.mock('./pages/Welcome', () => ({ Welcome: () => null }));
vi.mock('./pages/LanguageSelection', () => ({ LanguageSelection: () => null }));
vi.mock('./pages/Login', () => ({ Login: () => null }));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./components/Sidebar', () => ({ Sidebar: () => <nav data-testid="sidebar" /> }));
vi.mock('./components/GlobalSearch', () => ({ GlobalSearch: () => null }));
vi.mock('./components/SetupWizard', () => ({ SetupWizard: () => null }));

const A = { url: 'http://painel-a.tv', username: 'u', password: 'p' };
const B = { url: 'http://painel-b.tv', username: 'u', password: 'p' };
const RESPOSTA = {
    user_info: { username: 'u', status: 'Active', auth: 1 },
    server_info: { url: 'x', timezone: 'America/Sao_Paulo' },
} as unknown as AuthResponse;

function entrar(c: typeof A) {
    storage.saveCredentials(c);
    playlistService.registerFromLogin(c);
}

/** A TV com o A usado pelo Principal (favorito e filme parado), o B ativo e vazio, e um terceiro perfil (obriga a escolha). */
async function tvComOADoAEVariosPerfis() {
    profileService.initialize();
    entrar(A);
    garantirDonoDosDados();
    storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
    progressService.saveMovie({ id: '500', name: 'Filme', time: 4320, duration: 7200 });
    entrar(B);
    await profileService.createProfile({ name: 'Ana', avatar: '👩' });
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    teclasDaPagina.length = 0;
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    vi.spyOn(api, 'authenticate').mockResolvedValue(RESPOSTA);
    vi.spyOn(console, 'error').mockImplementation(() => { /* nada */ });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

afterEach(() => {
    cleanup();
    reminderService.reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

async function esvaziar() {
    await act(async () => { await Promise.resolve(); });
}
function tecla(key: string, keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));
    });
}
const direita = () => tecla('ArrowRight', 39);
const esquerda = () => tecla('ArrowLeft', 37);
const ok = () => tecla('Enter', 13);
const escolha = () => screen.queryByText('Quem está assistindo?');
const pergunta = () => screen.queryByText('Trazer favoritos e progresso?');
const focadoDoPerfil = () => document.querySelector('.pm-profile-card.focused')?.textContent ?? '';

async function montarNaEscolha() {
    render(<App />);
    await vi.waitFor(() => expect(escolha()).not.toBeNull());
    await esvaziar();
}

describe('escolha de perfil e depois a pergunta de trazer dados', () => {
    it('a escolha vem sozinha na tela; o OK no perfil abre a Home e só então a pergunta, dona das teclas', async () => {
        await tvComOADoAEVariosPerfis();
        await montarNaEscolha();

        // Escolhendo: nada da pergunta, nem a Home
        expect(pergunta()).toBeNull();
        expect(screen.queryByTestId('pagina-home')).toBeNull();
        expect(focadoDoPerfil()).toContain('Principal');

        ok();
        await esvaziar();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(escolha()).toBeNull();
        expect(pergunta()).not.toBeNull();
        expect(screen.getByTestId('pagina-home').getAttribute('data-zona')).toBe('overlay');

        // A tecla é só da pergunta
        esquerda();
        expect(teclasDaPagina).toEqual([]);
        expect(screen.getByText('Trazer tudo').className).toContain('tv-focused');

        ok(); // Trazer tudo
        expect(pergunta()).toBeNull();
        expect(screen.getByTestId('pagina-home').getAttribute('data-zona')).toBe('content');
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
        esquerda();
        expect(teclasDaPagina).toEqual(['home:left']);
    });

    it('um OK na escolha não responde a pergunta: ela nasce depois, com o foco em "Trazer tudo"', async () => {
        await tvComOADoAEVariosPerfis();
        await montarNaEscolha();

        ok();
        await esvaziar();

        // Uma tecla só, uma ação só: o OK entrou no perfil e NÃO gravou resposta
        expect(pergunta()).not.toBeNull();
        expect(localStorage.getItem('neostream_heranca_perguntada')).toBeNull();
        expect(storage.getFavorites()).toEqual([]);
    });
});

describe('Ligar e assistir com as duas perguntas', () => {
    it('depois da escolha o canal toca e a pergunta abre ACIMA do player, com as teclas só dela', async () => {
        await tvComOADoAEVariosPerfis();
        localStorage.setItem('neostream_boot_last_channel', 'on');
        storage.setLastChannel(123);
        await montarNaEscolha();

        // O canal não liga antes da escolha
        expect(screen.queryByTestId('pagina-live')).toBeNull();
        expect(sessionStorage.getItem('neostream_autoplay_last')).toBeNull();

        ok();
        await esvaziar();

        expect(await screen.findByTestId('pagina-live')).toBeTruthy();
        expect(sessionStorage.getItem('neostream_autoplay_last')).toBe('1');
        expect(pergunta()).not.toBeNull();
        // Camada própria acima do player (o CSS dá 11000 a esta classe)
        const camada = document.querySelector('.sysov-overlay');
        expect(camada?.className).toContain('sysov-overlay-acima');
        expect(screen.getByTestId('pagina-live').getAttribute('data-zona')).toBe('overlay');

        esquerda();
        expect(teclasDaPagina).toEqual([]);
        // O primeiro OK responde a pergunta que a pessoa está vendo
        ok();
        expect(pergunta()).toBeNull();
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });
});

describe('Kids escolhido e depois o adulto', () => {
    it('no Kids a pergunta não abre e fica pendente; na abertura seguinte, no Principal, ela vem', async () => {
        await tvComOADoAEVariosPerfis();
        await montarNaEscolha();

        direita(); // Kids
        expect(focadoDoPerfil()).toContain('Kids');
        ok();
        await esvaziar();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(profileService.getActiveProfile()?.isKids).toBe(true);
        expect(pergunta()).toBeNull();
        expect(screen.getByTestId('pagina-home').getAttribute('data-zona')).toBe('content');
        // A criança assistir um minuto no provedor novo não apaga a pergunta do adulto
        progressService.saveMovie({ id: '900', name: 'Desenho', time: 60, duration: 7200 });
        expect(devoOferecerHeranca()).toBe(true);

        // Próxima abertura do app: a escolha abre no Kids; troca para o Principal
        cleanup();
        teclasDaPagina.length = 0;
        sessionStorage.clear();
        await montarNaEscolha();
        expect(focadoDoPerfil()).toContain('Kids');
        esquerda();
        expect(focadoDoPerfil()).toContain('Principal');
        ok();
        await esvaziar();

        expect(await screen.findByTestId('pagina-home')).toBeTruthy();
        expect(pergunta()).not.toBeNull();
        expect(screen.getByTestId('pagina-home').getAttribute('data-zona')).toBe('overlay');
    });
});

describe('espera longa com a pergunta aberta', () => {
    const NOITE = 5 * 60 * 60 * 1000;

    function sairEVoltarDaEspera() {
        vi.useFakeTimers({ toFake: ['Date'] });
        const t0 = Date.now();
        vi.setSystemTime(t0);
        const estado = vi.spyOn(document, 'visibilityState', 'get');
        estado.mockReturnValue('hidden');
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        vi.setSystemTime(t0 + NOITE);
        estado.mockReturnValue('visible');
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    }

    it('a escolha reabre sem a pergunta por cima; ao escolher de novo a pergunta volta dona das teclas', async () => {
        await tvComOADoAEVariosPerfis();
        await montarNaEscolha();
        ok();
        await esvaziar();
        expect(pergunta()).not.toBeNull();

        sairEVoltarDaEspera();
        await esvaziar();

        // Só a escolha na tela
        expect(escolha()).not.toBeNull();
        expect(pergunta()).toBeNull();

        ok(); // volta ao Principal
        await esvaziar();
        expect(pergunta()).not.toBeNull();
        expect(screen.getByTestId('pagina-home').getAttribute('data-zona')).toBe('overlay');
        esquerda();
        expect(teclasDaPagina).toEqual([]);
        expect(localStorage.getItem('neostream_heranca_perguntada')).toBeNull();
    });

    it('se a escolha cair no Kids, a pergunta aberta fecha, fica pendente e a página volta a ouvir', async () => {
        await tvComOADoAEVariosPerfis();
        await montarNaEscolha();
        ok();
        await esvaziar();
        expect(pergunta()).not.toBeNull();

        sairEVoltarDaEspera();
        await esvaziar();
        direita(); // Kids
        ok();
        await esvaziar();

        expect(pergunta()).toBeNull();
        expect(screen.getByTestId('pagina-home').getAttribute('data-zona')).toBe('content');
        esquerda();
        expect(teclasDaPagina).toEqual(['home:left']);
        expect(devoOferecerHeranca()).toBe(true);
    });

    it('o aviso de lembrete segue acima de tudo, também com a pergunta aberta', async () => {
        await tvComOADoAEVariosPerfis();
        await montarNaEscolha();
        ok();
        await esvaziar();
        expect(pergunta()).not.toBeNull();

        act(() => {
            reminderService.toggle({ streamId: 9, channelName: 'Canal 9', programTitle: 'Jogo', startMs: Date.now() + 30_000 });
        });
        expect(document.querySelector('.reminder-toast-text')?.textContent).toContain('Jogo');

        // A tecla é do aviso: a pergunta não responde
        ok();
        expect(localStorage.getItem('neostream_heranca_perguntada')).toBeNull();
        expect(storage.getFavorites()).toEqual([]);
    });
});
