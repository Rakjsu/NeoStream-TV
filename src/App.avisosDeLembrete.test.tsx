// @vitest-environment jsdom
//
// 🔔 Dois lembretes próximos (item 31) e TV em espera (item 91).
//
// - O aviso era um valor só: o segundo SUBSTITUÍA o primeiro (que já tinha
//   saído da lista guardada: a pessoa nunca ficava sabendo dele) e guardava
//   'overlay' como "a zona de antes"; o Voltar devolvia o app a uma zona sem
//   dono e nenhuma tecla funcionava mais. Agora os avisos entram numa fila.
// - O aviso que chega depois da hora (TV acordando da espera) não pode dizer
//   "começa já".
//
// O App é montado DE VERDADE (páginas pesadas e sidebar viram dublês); os
// lembretes são os do reminderService de verdade e as teclas saem como a TV
// manda. A zona de foco é lida por um dublê da Home que mostra `focusZone`.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { api } from './services/api';
import { reminderService } from './services/reminderService';
import { useFocusZone } from './contexts/FocusContext';
import type { AuthResponse } from './types';
import App from './App';

vi.mock('./pages/Home', () => ({
    Home: () => {
        const { focusZone } = useFocusZone();
        return <div data-testid="zona">{focusZone}</div>;
    },
}));
vi.mock('./pages/LiveTV', () => ({ LiveTV: () => null }));
vi.mock('./pages/Movies', () => ({ Movies: () => null }));
vi.mock('./pages/Series', () => ({ Series: () => null }));
vi.mock('./pages/Favorites', () => ({ Favorites: () => null }));
vi.mock('./pages/MyList', () => ({ MyList: () => null }));
vi.mock('./pages/Settings', () => ({ Settings: () => null }));
vi.mock('./components/Sidebar', () => ({
    Sidebar: ({ onProfileClick, onItemSelect }: { onProfileClick: () => void; onItemSelect: (p: string) => void }) => (
        <>
            <button data-testid="abrir-perfis" onClick={onProfileClick} />
            <button data-testid="abrir-busca" onClick={() => onItemSelect('search')} />
        </>
    ),
}));
vi.mock('./components/ProfileManager', () => ({
    ProfileManager: ({ onProfileSwitched, onClose }: { onProfileSwitched: () => void; onClose: () => void }) => (
        <div>
            <button data-testid="trocar-perfil" onClick={onProfileSwitched} />
            <button data-testid="fechar-perfis" onClick={onClose} />
        </div>
    ),
}));
vi.mock('./components/GlobalSearch', () => ({
    GlobalSearch: ({ onClose }: { onClose: () => void }) => <button data-testid="fechar-busca" onClick={onClose} />,
}));
vi.mock('./components/SetupWizard', () => ({ SetupWizard: () => null }));

const MIN = 60_000;
const HORA = 60 * MIN;
const RESPOSTA = {
    user_info: { username: 'teste', status: 'Active', auth: 1 },
    server_info: { url: 'servidor.exemplo', timezone: 'America/Sao_Paulo' },
} as unknown as AuthResponse;

let agora = 0;

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    localStorage.setItem('neostream_credentials', JSON.stringify({
        url: 'http://servidor.exemplo:8080', username: 'teste', password: 'teste',
    }));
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
const voltar = () => tecla('XF86Back', 10009);
const zona = () => screen.getByTestId('zona').textContent;
const aviso = () => document.querySelector('.reminder-toast-text')?.textContent ?? null;

/** Marca um programa que começa em `emMs`: dentro do último minuto, o aviso sai na hora. */
function marcar(titulo: string, streamId: number, emMs: number) {
    act(() => {
        reminderService.toggle({ streamId, channelName: `Canal ${streamId}`, programTitle: titulo, startMs: Date.now() + emMs });
    });
}

describe('dois lembretes seguidos', () => {
    it('o segundo espera na fila: nenhum aviso se perde e o Voltar devolve a zona do conteúdo', async () => {
        await montar();
        expect(zona()).toBe('content');

        marcar('Jogo A', 1, 30_000);
        expect(aviso()).toContain('Jogo A');
        expect(zona()).toBe('overlay');

        // O segundo dispara com o primeiro ainda na tela
        marcar('Jogo B', 2, 40_000);
        expect(aviso()).toContain('Jogo A');

        voltar();
        expect(aviso()).toContain('Jogo B');
        expect(zona()).toBe('overlay');

        voltar();
        expect(aviso()).toBeNull();
        expect(zona()).toBe('content');
        // E as teclas voltaram a ter dono: Voltar de novo não deixa o app preso
        voltar();
        expect(zona()).not.toBe('overlay');
    });

    it('OK em "Assistir agora" no primeiro não joga o segundo fora: ele aparece por cima do player', async () => {
        await montar();
        marcar('Jogo A', 1, 30_000);
        marcar('Jogo B', 2, 40_000);
        expect(aviso()).toContain('Jogo A');

        tecla('Enter', 13);
        expect(aviso()).toContain('Jogo B');

        voltar();
        expect(aviso()).toBeNull();
    });

    it('o segundo da fila diz "já começou" se já está no ar quando o aviso dele aparece', async () => {
        await montar();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        agora = Date.now();
        vi.spyOn(Date, 'now').mockImplementation(() => agora);
        marcar('Jogo A', 1, 30_000);
        marcar('Jogo B', 2, 30_000);
        expect(aviso()).toContain('Jogo A começa já');

        agora += 46_000;
        act(() => { vi.advanceTimersByTime(46_000); });
        expect(aviso()).toContain('Jogo B já começou em Canal 2');
    });

    it('trocar de perfil esvazia a fila: o aviso do perfil antigo não aparece no novo', async () => {
        await montar();
        marcar('Jogo A', 1, 30_000);
        marcar('Jogo B', 2, 40_000);
        expect(aviso()).toContain('Jogo A');

        act(() => { screen.getByTestId('abrir-perfis').click(); });
        act(() => { screen.getByTestId('trocar-perfil').click(); });
        act(() => { screen.getByTestId('fechar-perfis').click(); });

        expect(aviso()).toBeNull();
    });
});

describe('lembrete do perfil novo no último minuto', () => {
    it('trocar de perfil não apaga o aviso do perfil de destino e o menu não ouve a mesma tecla', async () => {
        await montar();
        act(() => { screen.getByTestId('abrir-perfis').click(); });
        // Quem chega no perfil novo já tem um lembrete a 30 s
        const antes = reminderService.reset;
        vi.spyOn(reminderService, 'reset').mockImplementation(function (this: unknown, ...args: Parameters<typeof antes>) {
            act(() => {
                reminderService.toggle({ streamId: 9, channelName: 'Canal 9', programTitle: 'Jogo do perfil novo', startMs: Date.now() + 30_000 });
            });
            return antes.apply(this, args);
        });
        act(() => { screen.getByTestId('trocar-perfil').click(); });
        act(() => { screen.getByTestId('fechar-perfis').click(); });

        expect(aviso()).toContain('Jogo do perfil novo');
        expect(zona()).toBe('overlay');
        voltar();
        expect(aviso()).toBeNull();
        expect(zona()).toBe('sidebar');
    });
});

describe('busca global aberta com avisos na fila', () => {
    it('fechar a busca não tira a zona do aviso: a página de baixo não ouve a mesma tecla', async () => {
        await montar();
        act(() => { screen.getByTestId('abrir-busca').click(); });
        marcar('Jogo A', 1, 30_000);
        marcar('Jogo B', 2, 40_000);
        expect(aviso()).toContain('Jogo A');

        act(() => { screen.getByTestId('fechar-busca').click(); });
        expect(aviso()).toContain('Jogo A');
        expect(zona()).toBe('overlay');

        voltar();
        expect(aviso()).toContain('Jogo B');
        expect(zona()).toBe('overlay');
        voltar();
        expect(aviso()).toBeNull();
        expect(zona()).toBe('content');
    });
});

describe('aviso que chega depois da hora', () => {
    it('TV volta da espera (visibilitychange antes do timer), 2 min depois do começo: avisa "já começou"', async () => {
        await montar();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        agora = Date.now();
        const inicio = agora + 2 * HORA;
        vi.spyOn(Date, 'now').mockImplementation(() => agora);
        marcar('Jogo das 23h', 1, 2 * HORA);

        agora = inicio + 2 * MIN;
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });

        expect(aviso()).toContain('Jogo das 23h já começou em Canal 1');
        expect(reminderService.list()).toHaveLength(0);
        // E o timer antigo não avisa de novo depois
        act(() => { vi.advanceTimersByTime(50_000); });
        expect(aviso()).toBeNull();
        act(() => { vi.advanceTimersByTime(3 * HORA); });
        expect(aviso()).toBeNull();
    });

    it('TV acordou 2 min depois do começo: diz "já começou", não "começa já"', async () => {
        await montar();
        // Só agora o relógio é do teste (o waitFor do boot precisa dos timers de verdade)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        agora = Date.now();
        const inicio = agora + 2 * HORA;
        vi.spyOn(Date, 'now').mockImplementation(() => agora);
        marcar('Jogo das 23h', 1, 2 * HORA);

        agora = inicio + 2 * MIN;
        act(() => { vi.advanceTimersByTime(3 * HORA); });

        expect(aviso()).toContain('Jogo das 23h já começou em Canal 1');
        expect(aviso()).not.toContain('começa já');
    });

    it('no horário normal continua dizendo "começa já"', async () => {
        await montar();
        marcar('Jogo A', 1, 30_000);
        expect(aviso()).toContain('Jogo A começa já em Canal 1');
    });
});
