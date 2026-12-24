// @vitest-environment jsdom
//
// 🌙 O timer de dormir armado no replay (⏮ Reiniciar) morria a cada programa da
// fila (o player é remontado por key) e ao voltar ao AO VIVO, que é outro
// player. O vencimento mora na página; fechar o player limpa.
//
// Página de verdade, EPG e getTimeshiftUrl de verdade; o player é dublê que
// só mostra o timer que recebeu e deixa armar/fechar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgOffset } from '../services/epgService';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

const dublê = vi.hoisted(() => ({ montagens: 0, contador: -1 }));

vi.mock('../components/VideoPlayer', async () => {
    const React = await import('react');
    return {
        VideoPlayer: (props: {
            src: string;
            onNextEpisode?: () => void;
            onClose?: () => void;
            autoAdvanceCountRef?: { current: number };
            sleepTimer?: { ate: number; escolha: number } | null;
            onSleepTimerChange?: (t: { ate: number; escolha: number } | null) => void;
        }) => {
            dublê.contador = props.autoAdvanceCountRef?.current ?? -1;
            React.useEffect(() => { dublê.montagens++; }, []);
            return (
                <div>
                    <div data-testid="player-src">{props.src}</div>
                    <div data-testid="timer">{props.sleepTimer ? String(props.sleepTimer.ate) : 'nenhum'}</div>
                    <button data-testid="armar" onClick={() => props.onSleepTimerChange?.({ ate: Date.now() + 90 * 60000, escolha: 3 })}>lua</button>
                    <button data-testid="fechar" onClick={() => props.onClose?.()}>fechar</button>
                    <button data-testid="fim" onClick={() => {
                        if (props.autoAdvanceCountRef) props.autoAdvanceCountRef.current += 1;
                        props.onNextEpisode?.();
                    }}>fim do vídeo</button>
                </div>
            );
        },
    };
});

import { LiveTV } from './LiveTV';

const MIN = 60_000;
const CANAL: LiveStream = {
    num: 1, name: 'Canal Um', stream_type: 'live', stream_id: 1, stream_icon: '', epg_channel_id: 'epg.1',
    added: '', category_id: '1', custom_sid: '', tv_archive: 1, direct_source: '', tv_archive_duration: 3,
};
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Variedades', parent_id: 0 }];

// 25/09/2026 20:10:20 em São Paulo. O jogo das 20:00 vai até as 22:00.
const AGORA = new Date(2026, 8, 25, 20, 10, 20).getTime();
const AS_20 = new Date(2026, 8, 25, 20, 0, 0).getTime();
const AS_22 = new Date(2026, 8, 25, 22, 0, 0).getTime();
const AS_23 = new Date(2026, 8, 25, 23, 0, 0).getTime();

function guia() {
    const ts = (ms: number) => String(Math.round(ms / 1000));
    return {
        epg_listings: [
            { title: btoa('Jogo'), description: '', start_timestamp: ts(AS_20), stop_timestamp: ts(AS_22), has_archive: 1 },
            { title: btoa('Filme'), description: '', start_timestamp: ts(AS_22), stop_timestamp: ts(AS_23), has_archive: 1 },
        ],
    };
}

const pedido = () => screen.getByTestId('player-src').textContent;
const aoVivo = 'http://provedor.invalid/live/1.ts';

function tecla(key: string) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
async function assentar() {
    await act(async () => { await Promise.resolve(); });
}
const pagina = () => (
    <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
        <LiveTV />
    </FocusContext.Provider>
);

async function reiniciar() {
    const tela = render(pagina());
    await screen.findByText('Canal Um');
    await assentar();
    tecla('Enter');
    await screen.findByText('⏮ Reiniciar');
    await assentar();
    const focado = () => document.querySelector('.preview-actions .tv-focused');
    for (let i = 0; i < 6 && focado()?.textContent?.trim() !== '⏮ Reiniciar'; i++) tecla('ArrowRight');
    tecla('Enter');
    await screen.findByTestId('player-src');
    return tela;
}

const avancar = (min: number) => { vi.setSystemTime(Date.now() + min * MIN); };
const fimDoVideo = () => act(() => { screen.getByTestId('fim').click(); });

beforeEach(async () => {
    installFakeStorage();
    sessionStorage.clear();
    dublê.montagens = 0;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    epgOffset.set(0);
    const login = { user_info: { auth: 1, status: 'Active' }, server_info: { timestamp_now: AGORA / 1000, time_now: '2026-09-25 20:10:20' } };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify(login) })));
    await api.authenticate('http://provedor.invalid', 'usuario', 'senha');
    vi.unstubAllGlobals();
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([CANAL]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(api, 'getShortEpg').mockResolvedValue(guia());
});

afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    epgOffset.set(0);
    api.logout();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const timer = () => screen.getByTestId('timer').textContent;

describe('TV ao vivo: o timer de dormir atravessa a fila do replay e o voltar ao vivo', () => {
    it('armado no replay, vale no programa seguinte da fila (player remontado)', async () => {
        await reiniciar();
        expect(timer()).toBe('nenhum');
        act(() => { screen.getByTestId('armar').click(); });
        const ate = timer();
        expect(ate).not.toBe('nenhum');
        const montagens = dublê.montagens;

        avancar(25);
        fimDoVideo(); // continua o mesmo programa: outro key, outro player

        expect(dublê.montagens).toBeGreaterThan(montagens);
        expect(timer()).toBe(ate);
    });

    it('e continua valendo no ao vivo para onde a fila volta', async () => {
        await reiniciar();
        act(() => { screen.getByTestId('armar').click(); });
        const ate = timer();
        expect(ate).not.toBe('nenhum');

        avancar(0.5);
        fimDoVideo(); // alcançou o agora: volta ao vivo (outro player)

        expect(pedido()).toBe(aoVivo);
        expect(timer()).toBe(ate);
    });

    it('fechar o player limpa: o replay seguinte começa sem timer', async () => {
        await reiniciar();
        act(() => { screen.getByTestId('armar').click(); });
        expect(timer()).not.toBe('nenhum');
        act(() => { screen.getByTestId('fechar').click(); });
        expect(screen.queryByTestId('player-src')).toBeNull();

        await screen.findByText('⏮ Reiniciar');
        await assentar();
        const focado = () => document.querySelector('.preview-actions .tv-focused');
        for (let i = 0; i < 6 && focado()?.textContent?.trim() !== '⏮ Reiniciar'; i++) tecla('ArrowRight');
        tecla('Enter');
        await screen.findByTestId('player-src');
        expect(timer()).toBe('nenhum');
    });
});
