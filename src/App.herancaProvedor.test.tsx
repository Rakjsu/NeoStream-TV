// @vitest-environment jsdom
//
// Item 18 no App: a pergunta "Trazer favoritos e progresso?" aparece no boot e
// no login, é a única dona das teclas, e trocar de provedor sem recarregar a
// página não deixa o lembrete do antigo disparar no novo.
//
// O App é montado DE VERDADE (páginas pesadas viram dublês que ouvem o D-pad
// como as de verdade: só com a zona 'content'); os serviços são os reais.
import { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { api } from './services/api';
import { storage } from './services/storage';
import { playlistService } from './services/playlistService';
import { progressService } from './services/progressService';
import { reminderService } from './services/reminderService';
import { garantirDonoDosDados, scopedKey } from './services/profileScope';
import { useFocusZone } from './contexts/FocusContext';
import { useTVNavigation } from './hooks/useTVNavigation';
import type { AuthResponse } from './types';
import App from './App';

const teclasDaPagina: string[] = [];

vi.mock('./pages/Home', () => ({
    Home: () => {
        const { focusZone } = useFocusZone();
        useTVNavigation({ enabled: focusZone === 'content', onNavigate: dir => { teclasDaPagina.push(`home:${dir}`); } });
        // A Home de verdade lê o progresso uma vez, ao montar
        const [continuar] = useState(() => progressService.getContinueWatching().length);
        return (
            <>
                <div data-testid="zona">{focusZone}</div>
                <div data-testid="continuar">{continuar}</div>
            </>
        );
    },
}));
vi.mock('./pages/LiveTV', () => ({
    LiveTV: () => {
        const { focusZone } = useFocusZone();
        useTVNavigation({ enabled: focusZone === 'content', onNavigate: dir => { teclasDaPagina.push(`live:${dir}`); } });
        return <div data-testid="zona">{focusZone}</div>;
    },
}));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./pages/Settings', () => ({
    Settings: ({ onAddPlaylist }: { onAddPlaylist: () => void }) => <button data-testid="mais" onClick={onAddPlaylist} />,
}));
vi.mock('./pages/Login', () => ({
    Login: ({ onLoginSuccess }: { onLoginSuccess: () => void }) => (
        <button data-testid="entrar-b" onClick={() => {
            storage.saveCredentials(B);
            playlistService.registerFromLogin(B);
            onLoginSuccess();
        }} />
    ),
}));
vi.mock('./components/Sidebar', () => ({
    Sidebar: ({ onItemSelect }: { onItemSelect: (p: string) => void }) => (
        <button data-testid="ir-config" onClick={() => onItemSelect('settings')} />
    ),
}));
vi.mock('./components/ProfileManager', () => ({ ProfileManager: () => null }));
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

/** A TV com o A usado (favorito e filme parado) e o B ativo e vazio: o caso da pergunta. */
function tvComOADoA() {
    entrar(A);
    garantirDonoDosDados();
    storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
    progressService.saveMovie({ id: '500', name: 'Filme', time: 4320, duration: 7200 });
    entrar(B);
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    teclasDaPagina.length = 0;
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    vi.spyOn(api, 'authenticate').mockResolvedValue(RESPOSTA);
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

async function montar() {
    render(<App />);
    await screen.findByTestId('zona');
    await act(async () => { await Promise.resolve(); });
}

function tecla(key: string, keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));
    });
}
const esquerda = () => tecla('ArrowLeft', 37);
const ok = () => tecla('Enter', 13);
const voltar = () => tecla('XF86Back', 10009);
const pergunta = () => screen.queryByText('Trazer favoritos e progresso?');
const zona = () => screen.getByTestId('zona').textContent;
const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;

describe('pergunta de herança no boot', () => {
    it('aparece, é a única dona das teclas e "Trazer tudo" refaz a Home com o Continuar Assistindo', async () => {
        tvComOADoA();
        await montar();
        expect(pergunta()).not.toBeNull();
        expect(zona()).toBe('overlay');

        esquerda();
        expect(teclasDaPagina, 'a página de baixo não pode ouvir a tecla da pergunta').toEqual([]);
        expect(screen.getByText('Trazer tudo').className).toContain('tv-focused');
        expect(screen.getByTestId('continuar').textContent).toBe('0');

        ok();
        expect(pergunta()).toBeNull();
        expect(zona()).toBe('content');
        expect(screen.getByTestId('continuar').textContent, 'a Home tem de reler o progresso trazido').toBe('1');
    });

    it('TV no formato antigo: o boot grava o dono e não pergunta nada', async () => {
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'x', playlists: [{ id: 'x', alias: 'a', addedAt: 1, url: 'http://painel-a.tv:8080/get.php?username=u&password=p', username: 'u', password: 'p' }],
        }));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '120', type: 'channel', title: 'Globo' }]));
        await montar();
        expect(localStorage.getItem('neostream_data_owner')).not.toBeNull();
        expect(pergunta()).toBeNull();
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    it('lembrete que dispara no boot, antes da pergunta: fechar o aviso devolve a zona à pergunta', async () => {
        tvComOADoA();
        localStorage.setItem(scopedKey('neostream_reminders'), JSON.stringify([
            { id: '9|1', streamId: 9, channelName: 'Canal 9', programTitle: 'Jogo', startMs: Date.now() + 30_000 },
        ]));
        await montar();
        expect(aviso()).toContain('Jogo');
        expect(pergunta()).not.toBeNull();

        voltar();
        expect(aviso()).toBeNull();
        expect(zona()).toBe('overlay');
        esquerda();
        expect(teclasDaPagina).toEqual([]);
    });

    it('"Assistir agora" num lembrete fecha a pergunta: ela volta na próxima abertura, sem ter sido respondida', async () => {
        tvComOADoA();
        await montar();
        act(() => {
            reminderService.toggle({ streamId: 9, channelName: 'Canal 9', programTitle: 'Jogo', startMs: Date.now() + 30_000 });
        });
        expect(aviso()).toContain('Jogo');

        ok(); // Assistir agora
        expect(pergunta()).toBeNull();
        expect(zona()).toBe('content');
        esquerda();
        expect(teclasDaPagina).toEqual(['live:left']);
        expect(storage.getFavorites()).toEqual([]);
        expect(localStorage.getItem('neostream_heranca_perguntada')).toBeNull();
    });
});

describe('➕ Adicionar playlist', () => {
    it('o login do B mostra a pergunta do que o A deixou', async () => {
        entrar(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        await montar();
        expect(pergunta()).toBeNull();

        act(() => { screen.getByTestId('ir-config').click(); });
        act(() => { screen.getByTestId('mais').click(); });
        act(() => { screen.getByTestId('entrar-b').click(); });
        expect(pergunta()).not.toBeNull();
    });

    it('o lembrete do A não avisa dentro do B', async () => {
        entrar(A);
        garantirDonoDosDados();
        await montar();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const agora = Date.now();
        let deslocamento = 0;
        vi.spyOn(Date, 'now').mockImplementation(() => agora + deslocamento);
        act(() => {
            reminderService.toggle({ streamId: 120, channelName: 'Globo A', programTitle: 'Jogo do A', startMs: agora + 5 * 60_000 });
        });

        act(() => { screen.getByTestId('ir-config').click(); });
        act(() => { screen.getByTestId('mais').click(); });
        act(() => { screen.getByTestId('entrar-b').click(); });

        deslocamento = 4.5 * 60_000;
        act(() => { vi.advanceTimersByTime(4.5 * 60_000); });
        expect(aviso(), 'o aviso do provedor antigo não pode subir no novo').toBeNull();
    });
});

describe('tela sem conexão: "Usar" outra playlist', () => {
    it('o lembrete do provedor que caiu não avisa dentro do que foi escolhido', async () => {
        entrar(A);
        garantirDonoDosDados();
        entrar(B);
        const idA = playlistService.list().find(p => p.url.includes('painel-a'))!.id;
        playlistService.setActive(idA);
        vi.spyOn(api, 'authenticate').mockImplementation(async (url: string) => {
            if (url.includes('painel-a')) throw new Error('Failed to fetch');
            return RESPOSTA;
        });
        render(<App />);
        await screen.findByText(/Usar B|Usar painel-b/);

        // Avisa 1 min antes: começa em 1 min + 1,5 s, então o aviso sobe em ~1,5 s reais
        act(() => {
            reminderService.toggle({ streamId: 120, channelName: 'Globo A', programTitle: 'Jogo do A', startMs: Date.now() + 61_500 });
        });

        tecla('ArrowDown', 40);
        tecla('ArrowDown', 40);
        ok();
        await screen.findByTestId('zona');

        await act(async () => { await new Promise(r => setTimeout(r, 2200)); });
        expect(aviso(), 'o aviso do provedor antigo não pode subir no novo').toBeNull();
    });
});
