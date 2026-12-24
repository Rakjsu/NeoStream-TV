// Jogos de hoje (item 35): a janela de "hoje" e o mesmo jogo em várias qualidades.
//
// O corte era "começou hoje": às 0h10 o jogo das 23h30 (ainda no ar) sumia, e
// às 23h50 o jogo da 0h30 nem entrava. E "Premiere FHD" e "Premiere HD" davam
// a mesma partida duas vezes.
import { describe, it, expect } from 'vitest';
import { collectTodaysEvents, umCanalPorChave } from './liveDiscovery';
import type { EpgProgram } from './epgService';
import type { LiveStream } from '../types';

const MIN = 60_000;
const canal = (id: number, name = `Canal ${id}`): LiveStream => ({
    num: id, name, stream_type: 'live', stream_id: id, stream_icon: '', epg_channel_id: '',
    added: '', category_id: '1', custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
});
const jogo = (title: string, start: number, duracao = 120 * MIN): EpgProgram =>
    ({ title, description: '', start, end: start + duracao });
const em = (dia: number, h: number, m = 0) => new Date(2026, 8, dia, h, m).getTime();

const titulos = (eventos: ReturnType<typeof collectTodaysEvents>) => eventos.map(e => e.program.title);

describe('collectTodaysEvents — virada da meia-noite', () => {
    it('às 0h10 o jogo que começou às 23h30 e segue no ar continua na lista', () => {
        const agora = em(28, 0, 10);
        const eventos = collectTodaysEvents([{ channel: canal(1), programs: [jogo('Flamengo x Vasco', em(27, 23, 30))] }], agora);
        expect(titulos(eventos)).toEqual(['Flamengo x Vasco']);
    });

    it('às 23h50 o jogo da 0h30 já aparece', () => {
        const agora = em(27, 23, 50);
        const eventos = collectTodaysEvents([{ channel: canal(1), programs: [jogo('Palmeiras x Santos', em(28, 0, 30))] }], agora);
        expect(titulos(eventos)).toEqual(['Palmeiras x Santos']);
    });

    it('o que já acabou e o que só começa depois das 5h do dia seguinte ficam de fora', () => {
        const agora = em(27, 15);
        const eventos = collectTodaysEvents([{
            channel: canal(1),
            programs: [
                jogo('Já acabou x Fim', em(27, 11), 2 * 60 * MIN),
                jogo('Hoje à noite x Ok', em(27, 21)),
                jogo('Amanhã cedo x Fora', em(28, 8)),
            ],
        }], agora);
        expect(titulos(eventos)).toEqual(['Hoje à noite x Ok']);
    });
});

describe('collectTodaysEvents — mesmo jogo em canais de qualidade diferente', () => {
    it('título e horário iguais viram uma linha só (a do primeiro canal)', () => {
        const agora = em(27, 15);
        const inicio = em(27, 21);
        const eventos = collectTodaysEvents([
            { channel: canal(1, 'Premiere FHD'), programs: [jogo('Flamengo x Vasco', inicio)] },
            { channel: canal(2, 'Premiere HD'), programs: [jogo('FLAMENGO X VASCO ', inicio)] },
            { channel: canal(3, 'Premiere 2'), programs: [jogo('Flamengo x Vasco', inicio + 2 * 60 * MIN)] },
        ], agora);
        expect(eventos.map(e => e.channel.stream_id)).toEqual([1, 3]);
    });
});

describe('collectTodaysEvents — título genérico não junta canais diferentes', () => {
    it('"Ao Vivo" no mesmo horário em Premiere 1, 2 e 3 são três linhas', () => {
        const agora = em(27, 15);
        const inicio = em(27, 16);
        const eventos = collectTodaysEvents([1, 2, 3].map(n => ({
            channel: canal(n, `Premiere ${n}`),
            programs: [jogo('Brasileirão Série A - Ao Vivo', inicio)],
        })), agora);
        expect(eventos.map(e => e.channel.name)).toEqual(['Premiere 1', 'Premiere 2', 'Premiere 3']);
    });

    it('mas o mesmo canal em outra qualidade (ou com H265 solto) ainda vale uma vez só', () => {
        const agora = em(27, 15);
        const inicio = em(27, 16);
        const eventos = collectTodaysEvents([
            { channel: canal(1, 'Premiere 1 FHD'), programs: [jogo('Futebol Ao Vivo', inicio)] },
            { channel: canal(2, 'Premiere 1 HD'), programs: [jogo('Futebol Ao Vivo', inicio)] },
            { channel: canal(3, 'Premiere 1 H265'), programs: [jogo('Futebol Ao Vivo', inicio)] },
        ], agora);
        expect(eventos.map(e => e.channel.stream_id)).toEqual([1]);
    });

    it('ESPN FHD e ESPN FHD H265 com título genérico são uma linha só', () => {
        const agora = em(27, 15);
        const inicio = em(27, 16);
        const eventos = collectTodaysEvents([
            { channel: canal(1, 'ESPN FHD'), programs: [jogo('Futebol Ao Vivo', inicio)] },
            { channel: canal(2, 'ESPN FHD H265'), programs: [jogo('Futebol Ao Vivo', inicio)] },
        ], agora);
        expect(eventos.map(e => e.channel.stream_id)).toEqual([1]);
    });
});

describe('umCanalPorChave — teto de consultas do painel', () => {
    it('H265 solto não ocupa vaga e o canal normal é o mantido', () => {
        const lista = [canal(1, 'ESPN FHD H265'), canal(2, 'ESPN FHD'), canal(3, 'Premiere 1 FHD'), canal(4, 'Premiere 1 FHD H265')];
        expect(umCanalPorChave(lista).map(c => c.stream_id)).toEqual([2, 3]);
    });
});
