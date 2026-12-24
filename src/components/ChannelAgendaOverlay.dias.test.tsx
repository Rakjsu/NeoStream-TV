// @vitest-environment jsdom
//
// Agenda do canal (item 34):
// - a lista recebe vários dias e cada linha mostrava só a hora: o mesmo
//   horário aparecia quatro vezes sem dizer qual era hoje;
// - OK no programa NO AR de canal sem arquivo não fazia nada (no guia, o mesmo
//   OK assiste ao canal);
// - sem programa no ar, o foco ia para o ÚLTIMO item (dias à frente);
// - a lista abria com o programa no ar colado no rodapé ('nearest' vindo do
//   topo), escondendo o que vem depois.
//
// O componente é montado DE VERDADE; só o provedor (getDayEpg) é dublê. As
// teclas saem como a TV manda.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { ChannelAgendaOverlay } from './ChannelAgendaOverlay';
import { epgService, type EpgProgram } from '../services/epgService';
import type { LiveStream } from '../types';

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

const scrolls: Array<{ alvo: string; arg: unknown }> = [];

beforeAll(() => {
    Element.prototype.scrollIntoView = function (this: Element, arg?: boolean | ScrollIntoViewOptions) {
        scrolls.push({ alvo: this.querySelector('.agenda-name')?.textContent ?? '', arg });
    };
});

beforeEach(() => {
    // Meio-dia: "+40 min" e "+3 h" não viram o dia seguinte conforme a hora em que o teste roda
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 27, 12, 0, 0));
});

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
    scrolls.length = 0;
});

const canal = (extra: Partial<LiveStream> = {}): LiveStream => ({
    num: 1, name: 'Canal Um', stream_type: 'live', stream_id: 1, stream_icon: '',
    epg_channel_id: '', added: '', category_id: '1', custom_sid: '', tv_archive: 0,
    direct_source: '', tv_archive_duration: 0, ...extra,
});

function tecla(keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode, bubbles: true, cancelable: true }));
    });
}
const OK = 13;
const BAIXO = 40;
const esvaziar = () => act(async () => { await Promise.resolve(); });

const focado = (c: HTMLElement) => c.querySelector('.agenda-item.tv-focused .agenda-name')?.textContent ?? null;
const prog = (title: string, start: number, duracao = 30 * MIN): EpgProgram =>
    ({ title, description: '', start, end: start + duracao });

function montar(programas: EpgProgram[], props: Partial<React.ComponentProps<typeof ChannelAgendaOverlay>> = {}, canalProps: Partial<LiveStream> = {}) {
    vi.spyOn(epgService, 'getDayEpg').mockResolvedValue(programas);
    const onPlay = vi.fn();
    const r = render(
        <ChannelAgendaOverlay
            channel={canal(canalProps)}
            onClose={() => { /* não interessa */ }}
            onPlay={onPlay}
            onPlayArchive={() => { /* não interessa */ }}
            {...props}
        />
    );
    return { ...r, onPlay };
}

describe('agenda do canal com vários dias', () => {
    it('separa os dias: Hoje e Amanhã aparecem como títulos que o foco não conta', async () => {
        const agora = Date.now();
        const { container } = montar([
            prog('Jornal de hoje', agora - 10 * MIN),
            prog('Novela de hoje', agora + 40 * MIN),
            prog('Jornal de amanhã', agora + DIA),
        ]);
        await waitFor(() => expect(focado(container)).toBe('Jornal de hoje'));

        const titulos = Array.from(container.querySelectorAll('.agenda-day')).map(e => e.textContent);
        expect(titulos[0]).toBe('Hoje');
        expect(titulos).toContain('Amanhã');
        expect(titulos).toHaveLength(2);

        // ↓ anda de programa em programa; o título do dia não é uma parada
        await esvaziar();
        tecla(BAIXO);
        expect(focado(container)).toBe('Novela de hoje');
        tecla(BAIXO);
        expect(focado(container)).toBe('Jornal de amanhã');
    });

    it('o cabeçalho sempre diz o dia do programa focado e troca de Hoje para Amanhã ao descer', async () => {
        const agora = Date.now();
        const { container } = montar([
            prog('Jornal de hoje', agora - 10 * MIN),
            prog('Jornal de amanhã', agora + DIA),
        ]);
        await waitFor(() => expect(focado(container)).toBe('Jornal de hoje'));
        const dia = () => container.querySelector('.agenda-header .agenda-header-dia')?.textContent;
        expect(dia()).toBe('Hoje');
        await esvaziar();
        tecla(BAIXO);
        expect(dia()).toBe('Amanhã');
    });

    it('ao subir até o primeiro programa a lista vai ao topo (o título do primeiro dia não fica escondido)', async () => {
        const agora = Date.now();
        const { container } = montar([
            prog('Primeiro', agora - 2 * HORA),
            prog('No ar agora', agora - 10 * MIN),
            prog('Depois', agora + 20 * MIN),
        ]);
        await waitFor(() => expect(focado(container)).toBe('No ar agora'));
        await esvaziar();
        const lista = container.querySelector('.agenda-list') as HTMLElement;
        lista.scrollTop = 40;
        tecla(38); // CIMA
        expect(focado(container)).toBe('Primeiro');
        expect(lista.scrollTop).toBe(0);
    });

    it('sem programa no ar, o foco abre no próximo a começar (não no último da lista)', async () => {
        const agora = Date.now();
        const { container } = montar([
            prog('Já passou', agora - 3 * HORA),
            prog('O próximo', agora + 30 * MIN),
            prog('Daqui a 3 dias', agora + 3 * DIA),
        ]);
        await waitFor(() => expect(focado(container)).toBe('O próximo'));
    });

    it('abre centralizando o programa de agora; as setas depois rolam o mínimo', async () => {
        const agora = Date.now();
        const passados = Array.from({ length: 20 }, (_, i) => prog(`Passado ${i}`, agora - (21 - i) * HORA, HORA));
        const { container } = montar([
            ...passados,
            prog('No ar agora', agora - 10 * MIN),
            prog('Depois 1', agora + 20 * MIN),
        ]);
        await waitFor(() => expect(focado(container)).toBe('No ar agora'));

        const abertura = scrolls.filter(s => s.alvo === 'No ar agora');
        expect(abertura.length).toBeGreaterThan(0);
        expect(abertura[abertura.length - 1].arg).toEqual({ block: 'center' });

        await esvaziar();
        tecla(BAIXO);
        const seta = scrolls[scrolls.length - 1];
        expect(seta.alvo).toBe('Depois 1');
        expect(seta.arg).toEqual({ block: 'nearest' });
    });
});

describe('OK na agenda', () => {
    it('no programa NO AR de canal sem arquivo, assiste ao canal', async () => {
        const agora = Date.now();
        const { container, onPlay } = montar([prog('No ar', agora - 10 * MIN), prog('Depois', agora + 20 * MIN)]);
        await waitFor(() => expect(focado(container)).toBe('No ar'));
        await esvaziar();

        tecla(OK);

        expect(onPlay).toHaveBeenCalledTimes(1);
    });

    it('em programa que já passou, de canal sem arquivo, explica em vez de ficar mudo', async () => {
        const agora = Date.now();
        const { container, onPlay } = montar([prog('Ontem à noite', agora - 5 * HORA), prog('No ar', agora - 10 * MIN)]);
        await waitFor(() => expect(focado(container)).toBe('No ar'));
        await esvaziar();
        tecla(38); // ↑ para o programa passado
        expect(focado(container)).toBe('Ontem à noite');

        tecla(OK);

        expect(container.querySelector('.agenda-aviso')?.textContent).toBe('Este canal não guarda programas passados.');
        expect(onPlay).not.toHaveBeenCalled();
    });

    it('programa futuro continua virando lembrete', async () => {
        const agora = Date.now();
        const lembrar = vi.fn().mockReturnValue(true);
        const { container } = montar(
            [prog('No ar', agora - 10 * MIN), prog('Depois', agora + 20 * MIN)],
            { onToggleReminder: lembrar },
        );
        await waitFor(() => expect(focado(container)).toBe('No ar'));
        await esvaziar();
        tecla(BAIXO);
        tecla(OK);
        expect(lembrar).toHaveBeenCalledTimes(1);
    });

    it('a dica do rodapé diz que OK assiste', async () => {
        const { container } = montar([prog('No ar', Date.now() - 10 * MIN)]);
        await waitFor(() => expect(focado(container)).toBe('No ar'));
        expect(container.querySelector('.agenda-hints')?.textContent).toContain('OK Assistir');
    });
});
