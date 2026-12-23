// @vitest-environment jsdom
//
// ⚽ Jogos de hoje (item 35): a tela ficava em "Procurando eventos no guia…"
// até responder o ÚLTIMO dos 25 canais, um por vez (cada um até 10 s). Agora
// os jogos aparecem conforme cada canal responde. Como a lista se reordena a
// cada resposta, o foco é preso ao JOGO (canal + início), não à posição: senão
// o OK abriria outro jogo que subiu para o lugar do focado.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { SportsPanel } from './LivePanels';
import { epgService, type ChannelEpg, type EpgProgram } from '../services/epgService';
import type { LiveStream } from '../types';

const MIN = 60_000;
const canal = (id: number): LiveStream => ({
    num: id, name: `Canal ${id}`, stream_type: 'live', stream_id: id, stream_icon: '',
    epg_channel_id: '', added: '', category_id: '1', custom_sid: '', tv_archive: 0,
    direct_source: '', tv_archive_duration: 0,
});
const jogo = (title: string, start: number): EpgProgram => ({ title, description: '', start, end: start + 100 * MIN });
const epg = (programs: EpgProgram[]): ChannelEpg => ({ now: null, next: null, programs });

let agora = 0;
/** Cada canal só responde quando o teste solta a resposta dele. */
let soltar: Map<number, (e: ChannelEpg) => void>;

beforeAll(() => {
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 27, 12, 0, 0));
    agora = Date.now();
    soltar = new Map();
    vi.spyOn(epgService, 'getChannelEpg').mockImplementation((id: number) =>
        new Promise<ChannelEpg>(resolve => { soltar.set(id, resolve); }));
});

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
});

function tecla(keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode, bubbles: true, cancelable: true }));
    });
}
const OK = 13;
const BAIXO = 40;

const titulos = (c: HTMLElement) => Array.from(c.querySelectorAll('.sports-title')).map(e => e.textContent);
const focado = (c: HTMLElement) => c.querySelector('.sports-row.tv-focused .sports-title')?.textContent ?? null;

async function responder(id: number, programas: EpgProgram[]) {
    await waitFor(() => expect(soltar.has(id)).toBe(true));
    await act(async () => { soltar.get(id)?.(epg(programas)); });
}

describe('⚽ Jogos de hoje', () => {
    it('mostra os jogos do primeiro canal sem esperar os outros e diz que ainda procura', async () => {
        const { container } = render(
            <SportsPanel channels={[canal(1), canal(2), canal(3)]} onClose={() => { /* */ }}
                onPlay={() => { /* */ }} onRemind={() => { /* */ }} isReminded={() => false} />
        );
        expect(container.textContent).toContain('Procurando eventos no guia…');

        await responder(1, [jogo('Flamengo x Vasco', agora + 3 * 60 * MIN)]);

        expect(titulos(container)).toEqual(['Flamengo x Vasco']);
        expect(container.textContent).toContain('Procurando mais jogos…');
        expect(container.textContent).not.toContain('Nenhum evento encontrado');

        await responder(2, []);
        await responder(3, []);
        await waitFor(() => expect(container.textContent).not.toContain('Procurando mais jogos…'));
        expect(titulos(container)).toEqual(['Flamengo x Vasco']);
    });

    it('um jogo mais cedo que chega depois não rouba o OK: o foco fica no jogo escolhido', async () => {
        const onRemind = vi.fn();
        const { container } = render(
            <SportsPanel channels={[canal(1), canal(2), canal(3)]} onClose={() => { /* */ }}
                onPlay={() => { /* */ }} onRemind={onRemind} isReminded={() => false} />
        );
        await responder(1, [
            jogo('Jogo das 15h x A', agora + 3 * 60 * MIN),
            jogo('Jogo das 16h x B', agora + 4 * 60 * MIN),
        ]);
        await act(async () => { await Promise.resolve(); });
        tecla(BAIXO);
        expect(focado(container)).toBe('Jogo das 16h x B');

        // Chega do canal 2 um jogo das 13h: ele passa para o TOPO da lista
        await responder(2, [jogo('Jogo das 13h x C', agora + 60 * MIN)]);
        expect(titulos(container)).toEqual(['Jogo das 13h x C', 'Jogo das 15h x A', 'Jogo das 16h x B']);
        expect(focado(container)).toBe('Jogo das 16h x B');

        // Jogo ainda no futuro: o OK lembra o jogo FOCADO, não o que ocupa a posição 1
        tecla(OK);
        expect(onRemind).toHaveBeenCalledTimes(1);
        expect(onRemind.mock.calls[0][0].program.title).toBe('Jogo das 16h x B');
    });

    it('sem apertar seta: o jogo focado ao abrir não troca quando chega um mais cedo', async () => {
        const onRemind = vi.fn();
        const { container } = render(
            <SportsPanel channels={[canal(1), canal(2)]} onClose={() => { /* */ }}
                onPlay={() => { /* */ }} onRemind={onRemind} isReminded={() => false} />
        );
        await responder(1, [jogo('Jogo das 15h x A', agora + 3 * 60 * MIN)]);
        expect(focado(container)).toBe('Jogo das 15h x A');

        await responder(2, [jogo('Jogo das 13h x C', agora + 60 * MIN)]);
        expect(titulos(container)[0]).toBe('Jogo das 13h x C');
        expect(focado(container)).toBe('Jogo das 15h x A');

        tecla(OK);
        expect(onRemind.mock.calls[0][0].program.title).toBe('Jogo das 15h x A');
    });
});
