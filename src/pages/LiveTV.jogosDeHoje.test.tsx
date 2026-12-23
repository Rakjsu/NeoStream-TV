// @vitest-environment jsdom
//
// ⚽ Jogos de hoje consultava os 25 primeiros canais de esporte da lista CRUA:
// FHD, HD, SD e H265 do mesmo canal gastavam o teto como se fossem canais
// diferentes (12 canais em 4 qualidades = 25 linhas e 7 jogos), e canais e
// categorias que a pessoa ocultou apareciam no painel.
//
// A página é montada DE VERDADE e o painel é aberto pelo controle; só a rede
// (API/EPG) e o player são dublês. O que se mede é quem o painel foi perguntar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgService } from '../services/epgService';
import { hiddenChannels, hiddenCategories } from '../services/liveExtras';
import type { LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string }) => <div data-testid="player">{props.title}</div>,
}));

import { LiveTV } from './LiveTV';

function canal(stream_id: number, name: string, category_id = '1'): LiveStream {
    return {
        num: stream_id, name, stream_type: 'live', stream_id,
        stream_icon: 'http://provedor.invalid/logo.png', epg_channel_id: `epg.${stream_id}`,
        added: '', category_id, custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
    };
}

const CATEGORIAS: Category[] = [
    { category_id: '1', category_name: 'Esportes', parent_id: 0 },
    { category_id: '2', category_name: 'Futebol Internacional', parent_id: 0 },
    { category_id: '3', category_name: 'Variedades', parent_id: 0 },
];
const CANAIS = [
    canal(10, 'ESPN FHD'),
    canal(11, 'ESPN HD'),
    canal(12, 'ESPN SD'),
    canal(13, 'Premiere 1'),
    canal(14, 'Canal escondido'),
    canal(20, 'Liga Europa', '2'),
    canal(30, 'Canal Novelas', '3'),
];

function tecla(key: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
}
const assentar = () => act(async () => { await Promise.resolve(); });

async function abrirJogosPeloControle() {
    await screen.findByText('Canal Novelas');
    await assentar();
    tecla('ArrowUp');
    const focado = () => document.querySelector('.livetv-toolbar .toolbar-btn.tv-focused');
    for (let i = 0; i < 15 && focado()?.getAttribute('title') !== 'Jogos de hoje'; i++) tecla('ArrowRight');
    expect(focado()?.getAttribute('title')).toBe('Jogos de hoje');
    tecla('Enter');
    await screen.findByText('⚽ Jogos de hoje');
    await assentar();
}

let consultados: number[];

beforeEach(() => {
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
    installFakeStorage();
    sessionStorage.clear();
    consultados = [];
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(CANAIS);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockImplementation(async (id: number) => {
        consultados.push(id);
        return { now: null, next: null, programs: [] };
    });
});

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
});

describe('⚽ Jogos de hoje: quem o painel consulta', () => {
    it('o mesmo canal em FHD, HD e SD é consultado uma vez só', async () => {
        render(<LiveTV />);
        await abrirJogosPeloControle();
        // O painel pergunta um canal por vez: espera o último da lista
        await vi.waitFor(() => expect(consultados).toContain(20));

        const espn = consultados.filter(id => [10, 11, 12].includes(id));
        expect(espn).toHaveLength(1);
        // Canais de esporte de verdade entram; o de novelas não
        expect(consultados).toContain(13);
        expect(consultados).toContain(20);
        expect(consultados).not.toContain(30);
    });

    it('canal oculto e categoria oculta não entram no painel', async () => {
        hiddenChannels.toggle(14);
        hiddenCategories.toggle('2');
        render(<LiveTV />);
        await abrirJogosPeloControle();
        await vi.waitFor(() => expect(consultados).toContain(13));

        expect(consultados).not.toContain(14);
        expect(consultados).not.toContain(20);
        expect(consultados).toContain(13);
    });
});

describe('⚽ Jogos de hoje: lembrete diz o dia', () => {
    it('o jogo da 0h30 marcado às 23h diz "amanhã 00:30" na confirmação', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 8, 27, 23, 0, 0));
        const inicio = new Date(2026, 8, 28, 0, 30, 0).getTime();
        vi.mocked(epgService.getChannelEpg).mockImplementation(async (id: number) => ({
            now: null, next: null,
            programs: id === 13 ? [{ title: 'Palmeiras x Santos', description: '', start: inicio, end: inicio + 6_000_000 }] : [],
        }));
        render(<LiveTV />);
        await abrirJogosPeloControle();
        await vi.waitFor(() => expect(document.querySelector('.sports-row')).not.toBeNull());
        await assentar();

        tecla('Enter');

        expect(document.querySelector('.livetv-toast')?.textContent)
            .toBe('🔔 Lembrete criado: Palmeiras x Santos · amanhã 00:30');
        vi.useRealTimers();
    });
});
