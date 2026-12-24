// @vitest-environment jsdom
//
// ⏮ Reiniciar o programa no ar: o trecho pedido ao provedor é só o que já foi
// gravado. Dois defeitos juntos:
//   1. Um redesenho da página (o aviso de lembrete abre e fecha) recalculava a
//      duração, a URL mudava de /10/ pra /35/ e o player recarregava do zero.
//   2. Quando o trecho acabava, a fila olhava só o PRÓXIMO programa: como ele
//      ainda não tinha começado, ia direto pro ao vivo e o meio do programa
//      (o que passou enquanto a pessoa assistia o trecho) nunca tocava.
//
// O teste monta a PÁGINA DE VERDADE, com o EPG e a getTimeshiftUrl de verdade.
// Só a rede e o player são dublês; o dublê faz o que o player faz no fim do
// vídeo (soma 1 em autoAdvanceCountRef e chama onNextEpisode).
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
            autoAdvanceCountRef?: { current: number };
        }) => {
            dublê.contador = props.autoAdvanceCountRef?.current ?? -1;
            React.useEffect(() => { dublê.montagens++; }, []);
            return (
                <div>
                    <div data-testid="player-src">{props.src}</div>
                    <button data-testid="fim" onClick={() => {
                        if (props.autoAdvanceCountRef) props.autoAdvanceCountRef.current += 1;
                        props.onNextEpisode?.();
                    }}>fim do vídeo</button>
                    <button data-testid="proximo" onClick={() => props.onNextEpisode?.()}>⏭</button>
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

const arquivo = (duracaoMin: number, inicioNoPainel: string) =>
    `http://provedor.invalid/timeshift/usuario/senha/${duracaoMin}/${inicioNoPainel}/1.m3u8`;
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

describe('TV ao vivo: ⏮ Reiniciar não perde o meio do programa', () => {
    it('um redesenho 25 min depois não muda o pedido nem recarrega o vídeo', async () => {
        const tela = await reiniciar();
        expect(pedido()).toBe(arquivo(10, '2026-09-25:20-00'));
        const montagens = dublê.montagens;

        avancar(25);
        tela.rerender(pagina());
        await assentar();

        expect(pedido()).toBe(arquivo(10, '2026-09-25:20-00'));
        expect(dublê.montagens).toBe(montagens);
    });

    it('no fim do trecho, continua o MESMO programa de onde parou, sem ir ao vivo', async () => {
        await reiniciar();
        avancar(25); // 20:35:20 — o jogo segue no ar

        fimDoVideo();

        expect(pedido()).toBe(arquivo(25, '2026-09-25:20-10'));
        // Não é "outro episódio": não pode puxar o "Ainda está assistindo?"
        expect(dublê.contador).toBe(0);
    });

    it('com o programa já acabado, a continuação vai até o fim dele e só então segue pro próximo', async () => {
        await reiniciar();
        avancar(25);
        fimDoVideo(); // 20:10 → 20:35
        avancar(120); // 22:35: o jogo acabou, o Filme também

        fimDoVideo();
        expect(pedido()).toBe(arquivo(85, '2026-09-25:20-35'));

        // Chegou ao fim do jogo: aqui sim vale o próximo programa, que já está
        // no ar (regra de antes: o programa no ar é o ao vivo)
        fimDoVideo();
        expect(pedido()).toBe(aoVivo);
    });

    it('o ⏭ do controle no meio do trecho NÃO continua o programa: quer o próximo', async () => {
        await reiniciar();
        avancar(25);

        act(() => { screen.getByTestId('proximo').click(); });

        // O Filme ainda não começou: o próximo é o ao vivo
        expect(pedido()).toBe(aoVivo);
    });

    it('alcançou o agora (menos de 1 min de diferença): volta ao vivo', async () => {
        await reiniciar(); // pediu 20:00-20:10; o relógio quase não anda
        avancar(0.5);

        fimDoVideo();

        expect(pedido()).toBe(aoVivo);
    });
});
