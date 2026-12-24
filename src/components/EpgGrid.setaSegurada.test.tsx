// @vitest-environment jsdom
//
// Segurar a seta no guia disparava dezenas de pedidos ao provedor (item 36).
//
// Cada linha andada cancelava a fila anterior e abria outra com 3 pedidos
// novos, mas o que já tinha saído continuava no ar: o provedor via muito mais
// que os 3 pretendidos, o mesmo canal era pedido várias vezes e as linhas da
// tela esperavam atrás de pedidos de linhas que já passaram ("Carregando…" por
// vários segundos).
//
// A grade e o epgService são DE VERDADE; só a rede (api.getSimpleDataTable) é
// dublê, e ela mede o que o provedor enxerga: quantos pedidos ao mesmo tempo e
// quantas vezes cada canal foi pedido.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { EpgGrid } from './EpgGrid';
import { epgService } from '../services/epgService';
import { api } from '../services/api';
import type { LiveStream } from '../types';

const canais = (quantos: number, extra: Partial<LiveStream> = {}): LiveStream[] =>
    Array.from({ length: quantos }, (_, i) => ({
        num: i + 1, name: `Canal ${i + 1}`, stream_type: 'live', stream_id: i + 1, stream_icon: '',
        epg_channel_id: '', added: '0', category_id: '1', custom_sid: '', tv_archive: 0,
        direct_source: '', tv_archive_duration: 0, ...extra,
    }) as unknown as LiveStream);

const b64 = (texto: string) => btoa(String.fromCharCode(...new TextEncoder().encode(texto)));
const resposta = (id: number) => {
    const agora = Math.floor(Date.now() / 1000);
    return {
        epg_listings: [{
            title: b64(`Programa ${id}`), description: '',
            start_timestamp: agora - 30 * 60, stop_timestamp: agora + 60 * 60,
        }],
    };
};

let noAr = 0;
let pico = 0;
let pedidosPorCanal: Map<number, number>;
/** O provedor demora este tanto para responder. */
const LATENCIA_MS = 60;

beforeEach(() => {
    epgService.clearCache();
    noAr = 0;
    pico = 0;
    pedidosPorCanal = new Map();
    vi.spyOn(api, 'getSimpleDataTable').mockImplementation(async (id: number) => {
        pedidosPorCanal.set(id, (pedidosPorCanal.get(id) ?? 0) + 1);
        noAr++;
        pico = Math.max(pico, noAr);
        await new Promise(resolve => setTimeout(resolve, LATENCIA_MS));
        noAr--;
        return resposta(id);
    });
});

afterEach(async () => {
    cleanup();
    await new Promise(resolve => setTimeout(resolve, LATENCIA_MS + 20));
    vi.restoreAllMocks();
    epgService.clearCache();
});

function montar(lista: LiveStream[]) {
    return render(
        <EpgGrid
            channels={lista}
            initialChannelId={lista[0].stream_id}
            onClose={() => { /* não interessa */ }}
            onPlay={() => { /* não interessa */ }}
            onPlayArchive={() => { /* não interessa */ }}
            onToggleReminder={() => false}
            isReminded={() => false}
        />
    );
}

function baixo(vezes: number) {
    for (let i = 0; i < vezes; i++) {
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        });
    }
}

const textoDa = (n: number) =>
    Array.from(document.querySelectorAll<HTMLElement>('.epgrid-row'))
        .find(l => l.querySelector('.epgrid-channel-name')?.textContent === `Canal ${n}`)?.textContent ?? '';

describe('segurar a seta pra baixo no guia', () => {
    it('24 setas seguidas: no máximo 3 pedidos ao mesmo tempo e nenhum canal pedido duas vezes', async () => {
        montar(canais(60));
        // A abertura busca na hora (sem esperar pausa)
        expect(pedidosPorCanal.size).toBeGreaterThan(0);

        // Seta segurada: um toque a cada 30 ms, com a abertura ainda carregando
        for (let i = 0; i < 24; i++) {
            baixo(1);
            await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
        }

        // Parou na linha 25: a faixa visível acaba carregada
        await waitFor(() => {
            for (const n of [22, 23, 24, 25, 26, 27, 28]) expect(textoDa(n), `Canal ${n}`).toContain(`Programa ${n}`);
        }, { timeout: 4000 });

        expect(pico).toBeLessThanOrEqual(3);
        const repetidos = [...pedidosPorCanal].filter(([, vezes]) => vezes > 1).map(([id]) => id);
        expect(repetidos).toEqual([]);
        // E ninguém pediu o caminho todo: as linhas por onde a seta só passou ficaram de fora
        expect(pedidosPorCanal.size).toBeLessThan(40);
    });

    it('a abertura do guia não espera pausa nenhuma: os pedidos saem na hora', () => {
        montar(canais(30));
        expect(pedidosPorCanal.size).toBe(3);
        expect(noAr).toBe(3);
    });
});

describe('logo do canal na coluna fixa do guia', () => {
    it('logo que não carrega cai no 📺 em vez do ícone de imagem quebrada', async () => {
        const lista = canais(3, { stream_icon: 'http://provedor.invalid/morto.png' });
        const { container } = montar(lista);
        const imagens = Array.from(container.querySelectorAll<HTMLImageElement>('img.epgrid-logo'));
        expect(imagens.length).toBe(3);

        act(() => { imagens[0].dispatchEvent(new Event('error')); });

        const linha = container.querySelector('.epgrid-row');
        expect(linha?.querySelector('img.epgrid-logo')).toBeNull();
        expect(linha?.querySelector('.epgrid-logo-empty')?.textContent).toBe('📺');
        // As outras linhas seguem com o logo delas
        expect(container.querySelectorAll('img.epgrid-logo')).toHaveLength(2);
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
    });
});
