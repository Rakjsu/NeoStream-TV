// @vitest-environment jsdom
//
// ⏮ "anterior" da fila de catch-up caía num programa que o provedor já apagou
// (T056).
//
// O painel Xtream diz, por canal, quantos DIAS de arquivo guarda
// (`tv_archive_duration`). Forks XUI omitem o `has_archive` de cada programa,
// e aí a fila do catch-up só olhava "já passou": o ⏮ anterior aparecia no
// programa de anteontem de um canal que guarda 2 dias, e o OK nele abria o
// player numa URL de timeshift vazia — erro genérico de player.
//
// O teste monta a PÁGINA DE VERDADE, com o epgService, o login e a
// getTimeshiftUrl de verdade. Dublês: a rede e o player — que só mostra a URL
// que recebeu e expõe o "anterior" da fila.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgOffset } from '../services/epgService';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { src: string; onPreviousEpisode?: () => void; canGoPrevious?: boolean }) => (
        <div>
            <div data-testid="player-src">{props.src}</div>
            {props.canGoPrevious && (
                <button data-testid="anterior" onClick={props.onPreviousEpisode}>anterior</button>
            )}
        </div>
    ),
}));

import { LiveTV } from './LiveTV';

function canal(diasDeArquivo: number): LiveStream {
    return {
        num: 1,
        name: 'Canal Um',
        stream_type: 'live',
        stream_id: 1,
        stream_icon: '',
        epg_channel_id: 'epg.1',
        added: '',
        category_id: '1',
        custom_sid: '',
        tv_archive: 1,
        direct_source: '',
        tv_archive_duration: diasDeArquivo,
    };
}
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Variedades', parent_id: 0 }];

// Relógio da TV (TZ dos testes: America/Sao_Paulo): 25/09/2026 20:10:20
const AGORA = new Date(2026, 8, 25, 20, 10, 20).getTime();
// Anteontem (50 h atrás: fora de 2 dias), ontem (26 h atrás: dentro) e o no ar
const ANTEONTEM_18 = new Date(2026, 8, 23, 18, 0, 0).getTime();
const ANTEONTEM_19 = new Date(2026, 8, 23, 19, 0, 0).getTime();
const ONTEM_18 = new Date(2026, 8, 24, 18, 0, 0).getTime();
const ONTEM_19 = new Date(2026, 8, 24, 19, 0, 0).getTime();
const AS_20 = new Date(2026, 8, 25, 20, 0, 0).getTime();
const AS_21 = new Date(2026, 8, 25, 21, 0, 0).getTime();

/** Guia de um fork XUI: sem `has_archive` por programa. */
function guia() {
    const ts = (ms: number) => String(Math.round(ms / 1000));
    return {
        epg_listings: [
            { title: btoa('Anteontem'), description: '', start_timestamp: ts(ANTEONTEM_18), stop_timestamp: ts(ANTEONTEM_19) },
            { title: btoa('Ontem'), description: '', start_timestamp: ts(ONTEM_18), stop_timestamp: ts(ONTEM_19) },
            { title: btoa('Jornal'), description: '', start_timestamp: ts(AS_20), stop_timestamp: ts(AS_21) },
        ],
    };
}

function tecla(key: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
}

/** Esvazia os efeitos pendentes: o ouvinte do useTVNavigation é re-registrado num efeito. */
async function assentar() {
    await act(async () => { await Promise.resolve(); });
}

/** OK no canal abre a ficha; → até o ⏮ Reiniciar; OK: toca o Jornal do começo. */
async function reiniciarPeloControle() {
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    await screen.findByText('Canal Um');
    await assentar();
    tecla('Enter');
    await screen.findByText('⏮ Reiniciar');
    await assentar();
    const focado = () => document.querySelector('.preview-actions .tv-focused');
    for (let i = 0; i < 6 && focado()?.textContent?.trim() !== '⏮ Reiniciar'; i++) tecla('ArrowRight');
    expect(focado()?.textContent?.trim(), 'o ⏮ Reiniciar não é alcançável pelo D-pad na ficha').toBe('⏮ Reiniciar');
    tecla('Enter');
    await screen.findByTestId('player-src');
}

const pedido = () => screen.getByTestId('player-src').textContent;
// O painel também está em São Paulo
const arquivo = (duracaoMin: number, inicioNoPainel: string) =>
    `http://provedor.invalid/timeshift/usuario/senha/${duracaoMin}/${inicioNoPainel}/1.m3u8`;

async function entrar(diasDeArquivo: number) {
    installFakeStorage();
    sessionStorage.clear();
    const login = { user_info: { auth: 1, status: 'Active' }, server_info: { timestamp_now: AGORA / 1000, time_now: '2026-09-25 20:10:20' } };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify(login) })));
    await api.authenticate('http://provedor.invalid', 'usuario', 'senha');
    vi.unstubAllGlobals();
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([canal(diasDeArquivo)]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(api, 'getShortEpg').mockResolvedValue(guia());
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    epgOffset.set(0);
});

afterEach(async () => {
    cleanup();
    // Deixa qualquer carga pendente terminar antes do próximo teste
    await new Promise(r => setTimeout(r, 0));
    // set() também esvazia o cache do EPG: o próximo teste parseia de novo
    epgOffset.set(0);
    api.logout();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('TV ao vivo: ⏮ anterior respeita a janela de arquivo do canal (tv_archive_duration)', () => {
    it('canal que guarda 2 dias: o anterior volta até ontem e para ali — anteontem já foi apagado', async () => {
        await entrar(2);
        await reiniciarPeloControle();
        expect(pedido()).toBe(arquivo(10, '2026-09-25:20-00'));

        // Ontem está dentro dos 2 dias: o anterior existe e toca o de ontem
        act(() => { screen.getByTestId('anterior').click(); });
        expect(pedido()).toBe(arquivo(60, '2026-09-24:18-00'));

        // Anteontem começou há 50 h: fora do arquivo, o anterior some
        expect(screen.queryByTestId('anterior')).toBeNull();
    });

    it('duração 0 (desconhecida, como no catálogo do cache) NÃO bloqueia: o anterior chega até anteontem', async () => {
        await entrar(0);
        await reiniciarPeloControle();

        act(() => { screen.getByTestId('anterior').click(); });
        expect(pedido()).toBe(arquivo(60, '2026-09-24:18-00'));
        act(() => { screen.getByTestId('anterior').click(); });
        expect(pedido()).toBe(arquivo(60, '2026-09-23:18-00'));
        expect(screen.queryByTestId('anterior')).toBeNull();
    });

    it('programa que JÁ acabou e não tem minuto cheio: pede ele inteiro, sem cortar a sobra', async () => {
        await entrar(0);
        const fim = (ms: number) => String(Math.round((ms + 29.5 * 60000) / 1000));
        vi.spyOn(api, 'getShortEpg').mockResolvedValue({
            epg_listings: [
                { title: btoa('Ontem'), description: '', start_timestamp: String(Math.round(ONTEM_18 / 1000)), stop_timestamp: fim(ONTEM_18) },
                { title: btoa('Jornal'), description: '', start_timestamp: String(Math.round(AS_20 / 1000)), stop_timestamp: String(Math.round(AS_21 / 1000)) },
            ],
        });
        await reiniciarPeloControle();

        act(() => { screen.getByTestId('anterior').click(); });
        // 29min30 pedidos como 30: o arredondamento pra baixo é só pro trecho que termina no agora
        expect(pedido()).toBe(arquivo(30, '2026-09-24:18-00'));
    });
});
