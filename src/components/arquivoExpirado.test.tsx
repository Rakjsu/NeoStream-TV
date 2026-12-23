// @vitest-environment jsdom
//
// ⏮ Replay prometido fora da janela de arquivo do provedor (T056).
//
// O painel Xtream diz, por canal, quantos DIAS de catch-up guarda
// (`tv_archive_duration`). O app nunca lia o campo: a agenda carimbava
// "⏮ Replay" em todo programa passado que o EPG trouxe, e o OK no de
// anteontem abria o player numa URL de timeshift que o provedor já apagou —
// erro genérico, sem dizer que a gravação expirou. Do outro lado, a grade só
// deixava voltar 1 dia mesmo quando o canal guarda 3.
//
// Regra: duração 0/ausente = DESCONHECIDA e NÃO bloqueia (o catálogo servido
// do cache chega sem o campo — bloquear ali apagava todo replay até o fetch
// real voltar).
//
// Os testes montam a agenda e a grade DE VERDADE; só o EPG é trocado.
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { ChannelAgendaOverlay } from './ChannelAgendaOverlay';
import { EpgGrid } from './EpgGrid';
import { epgService, type EpgProgram } from '../services/epgService';
import type { LiveStream } from '../types';

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;

beforeAll(() => {
    // jsdom não implementa scrollIntoView; a agenda chama a cada foco
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
});

afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    // Deixa qualquer carga pendente terminar antes do próximo teste
    await new Promise(r => setTimeout(r, 0));
});

function canal(diasDeArquivo: number, tvArchive = 1): LiveStream {
    return {
        num: 1,
        name: 'Canal Arquivo',
        stream_type: 'live',
        stream_id: 77,
        stream_icon: '',
        epg_channel_id: '',
        added: '',
        category_id: '1',
        custom_sid: '',
        tv_archive: tvArchive,
        direct_source: '',
        tv_archive_duration: diasDeArquivo,
    };
}

const programa = (title: string, start: number, end: number): EpgProgram =>
    ({ title, description: '', start, end });

/** Tecla como a TV manda (Samsung: `key` chega 'Unidentified'). */
function tecla(keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode, bubbles: true, cancelable: true }));
    });
}
/**
 * Esvazia os efeitos pendentes: o ouvinte do useTVNavigation é re-registrado
 * num efeito, e a lista pode estar na tela antes de o ouvinte novo (que a
 * enxerga) estar armado — a tecla cairia no ouvinte velho, com a lista vazia.
 */
async function assentar() {
    await act(async () => { await Promise.resolve(); });
}
const cima = () => tecla(38);
const ok = () => tecla(13);
const vermelho = () => tecla(403);

// ---------------------------------------------------------------- agenda
describe('agenda do canal — janela de arquivo (tv_archive_duration)', () => {
    /** Anteontem (fora de 2 dias), ontem (dentro) e o programa no ar. */
    function agendaDeTresDias(): EpgProgram[] {
        const agora = Date.now();
        return [
            programa('Anteontem', agora - 3 * DIA, agora - 3 * DIA + HORA),
            programa('Ontem', agora - DIA, agora - DIA + HORA),
            programa('Agora', agora - 10 * 60 * 1000, agora + 50 * 60 * 1000),
        ];
    }

    const linha = (raiz: HTMLElement, titulo: string) =>
        Array.from(raiz.querySelectorAll<HTMLElement>('.agenda-item'))
            .find(el => el.querySelector('.agenda-name')?.textContent === titulo);
    const focado = (raiz: HTMLElement) =>
        raiz.querySelector('.agenda-item.tv-focused .agenda-name')?.textContent ?? null;

    it('programa mais velho que o arquivo do canal não ganha "⏮ Replay" e o OK explica em vez de abrir o player', async () => {
        vi.spyOn(epgService, 'getDayEpg').mockResolvedValue(agendaDeTresDias());
        const onPlayArchive = vi.fn();
        const { container } = render(
            <ChannelAgendaOverlay channel={canal(2)} onClose={vi.fn()} onPlayArchive={onPlayArchive} />
        );
        // Condição final: a lista chegou e o foco pousou no programa NO AR
        await waitFor(() => expect(focado(container)).toBe('Agora'));
        await assentar();

        // Ontem está dentro dos 2 dias; anteontem já expirou
        expect(linha(container, 'Ontem')?.textContent).toContain('⏮ Replay');
        expect(linha(container, 'Anteontem')?.textContent).not.toContain('⏮ Replay');
        expect(linha(container, 'Anteontem')?.className).toContain('past-locked');
        // Selo apagado diz por quê; o de ontem não ganha
        expect(linha(container, 'Anteontem')?.textContent).toContain('Expirou');
        expect(linha(container, 'Ontem')?.textContent).not.toContain('Expirou');

        cima(); cima();
        expect(focado(container)).toBe('Anteontem');
        ok();
        expect(onPlayArchive).not.toHaveBeenCalled();
        expect(container.textContent).toContain('Este canal guarda só 2 dias de programas passados.');

        // CH− (paginar) também tira o aviso
        tecla(428);
        expect(focado(container)).toBe('Agora');
        expect(container.textContent).not.toContain('Este canal guarda só');
        cima(); cima();
        ok();
        expect(container.textContent).toContain('Este canal guarda só 2 dias de programas passados.');

        // Andar tira o aviso, e o de ontem continua tocando normalmente
        tecla(40);
        expect(focado(container)).toBe('Ontem');
        expect(container.textContent).not.toContain('Este canal guarda só');
        ok();
        expect(onPlayArchive).toHaveBeenCalledTimes(1);
        expect(onPlayArchive.mock.calls[0][1]).toBe(1);
    });

    it('duração 0/ausente (catálogo do cache) é desconhecida e NÃO bloqueia o replay', async () => {
        vi.spyOn(epgService, 'getDayEpg').mockResolvedValue(agendaDeTresDias());
        const onPlayArchive = vi.fn();
        const { container } = render(
            <ChannelAgendaOverlay channel={canal(0)} onClose={vi.fn()} onPlayArchive={onPlayArchive} />
        );
        await waitFor(() => expect(focado(container)).toBe('Agora'));
        await assentar();

        expect(linha(container, 'Anteontem')?.textContent).toContain('⏮ Replay');
        cima(); cima();
        ok();
        expect(onPlayArchive).toHaveBeenCalledTimes(1);
        expect(onPlayArchive.mock.calls[0][1]).toBe(0);
    });

    it('canal SEM arquivo (tv_archive 0) com duração declarada não ganha selo "Expirou" nem aviso de dias', async () => {
        vi.spyOn(epgService, 'getDayEpg').mockResolvedValue(agendaDeTresDias());
        const onPlayArchive = vi.fn();
        const { container } = render(
            <ChannelAgendaOverlay channel={canal(2, 0)} onClose={vi.fn()} onPlayArchive={onPlayArchive} />
        );
        await waitFor(() => expect(focado(container)).toBe('Agora'));
        await assentar();

        expect(container.textContent).not.toContain('Expirou');
        cima(); cima();
        expect(focado(container)).toBe('Anteontem');
        ok();
        expect(onPlayArchive).not.toHaveBeenCalled();
        expect(container.textContent).not.toContain('Este canal guarda só');
    });
});

// ----------------------------------------------------------------- grade
describe('grade de programação — janela de arquivo (tv_archive_duration)', () => {
    function montarGrade(diasDeArquivo: number, programas: EpgProgram[]) {
        vi.spyOn(epgService, 'getDayEpg').mockResolvedValue(programas);
        const onPlay = vi.fn();
        const onPlayArchive = vi.fn();
        const utils = render(
            <EpgGrid
                channels={[canal(diasDeArquivo)]}
                initialChannelId={77}
                onClose={vi.fn()}
                onPlay={onPlay}
                onPlayArchive={onPlayArchive}
                onToggleReminder={() => false}
                isReminded={() => false}
            />
        );
        return { ...utils, onPlay, onPlayArchive };
    }

    const detalhe = (raiz: HTMLElement) =>
        raiz.querySelector('.epgrid-detail-title')?.textContent ?? null;

    it.each([
        [1, 'Este canal guarda só 1 dia de programas passados.'],
        [2, 'Este canal guarda só 2 dias de programas passados.'],
    ])('OK num programa passado fora do arquivo avisa quantos dias o canal guarda (%i) em vez de abrir o timeshift', async (dias, textoDoAviso) => {
        const agora = Date.now();
        const { container, onPlayArchive } = montarGrade(dias, [
            // Começou 1 h antes do limite: o canal só guarda `dias` dias
            programa('Velho demais', agora - (24 * dias + 1) * HORA, agora - (24 * dias - 0.5) * HORA),
            programa('Agora', agora - 10 * 60 * 1000, agora + 50 * 60 * 1000),
        ]);
        await waitFor(() => expect(detalhe(container)).toBe('Agora'));
        await assentar();

        // 🔴 = −1 h; 24 toques por dia levam a janela ao limite pra trás
        for (let i = 0; i < 24 * dias; i++) vermelho();
        await waitFor(() => expect(detalhe(container)).toBe('Velho demais'));
        await assentar();

        ok();
        expect(onPlayArchive).not.toHaveBeenCalled();
        expect(container.querySelector('.epgrid-aviso')?.textContent).toBe(textoDoAviso);
    });

    it('canal que guarda 3 dias deixa a grade voltar até lá e o OK toca o arquivo', async () => {
        const agora = Date.now();
        const { container, onPlay, onPlayArchive } = montarGrade(3, [
            programa('Há dois dias e meio', agora - 61 * HORA, agora - 59 * HORA),
            programa('Agora', agora - 10 * 60 * 1000, agora + 50 * 60 * 1000),
        ]);
        await waitFor(() => expect(detalhe(container)).toBe('Agora'));
        await assentar();

        // 60 × −1 h = 60 h pra trás: antes, a janela travava em 1 dia
        for (let i = 0; i < 60; i++) vermelho();
        await waitFor(() => expect(detalhe(container)).toBe('Há dois dias e meio'));
        await assentar();

        ok();
        expect(onPlay).not.toHaveBeenCalled();
        expect(onPlayArchive).toHaveBeenCalledTimes(1);
        expect(onPlayArchive.mock.calls[0][2]).toBe(0);
    });

    it('duração desconhecida (0) mantém o limite antigo de 1 dia e não bloqueia o replay dentro dele', async () => {
        const agora = Date.now();
        const { container, onPlayArchive } = montarGrade(0, [
            programa('Há dois dias e meio', agora - 61 * HORA, agora - 59 * HORA),
            programa('Há 25 h', agora - 25 * HORA, agora - 23.5 * HORA),
            programa('Agora', agora - 10 * 60 * 1000, agora + 50 * 60 * 1000),
        ]);
        await waitFor(() => expect(detalhe(container)).toBe('Agora'));
        await assentar();

        // Mais toques do que o limite: a janela para em 1 dia
        for (let i = 0; i < 30; i++) vermelho();
        await waitFor(() => expect(detalhe(container)).toBe('Há 25 h'));
        await assentar();

        ok();
        expect(onPlayArchive).toHaveBeenCalledTimes(1);
        expect(onPlayArchive.mock.calls[0][2]).toBe(1);
        expect(container.querySelector('.epgrid-aviso')).toBeNull();
    });
});
