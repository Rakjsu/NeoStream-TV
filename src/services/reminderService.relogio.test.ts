// @vitest-environment jsdom
//
// Lembrete: o relógio e o custo de perguntar "este bloco tem lembrete?".
//
// Item 91: com a TV em espera o JavaScript pausa. O aviso "Jogo começa já"
// saía horas depois da hora (ou de um programa que já tinha acabado), e voltar
// da espera reagendava tudo. O disparo agora confere a hora de verdade.
// T057: `has()` é chamado por bloco desenhado no guia, a cada render e a cada
// tecla, e lia e parseava o localStorage inteiro todas as vezes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { reminderService, type Reminder } from './reminderService';

const MIN = 60_000;
const HORA = 60 * MIN;

/** Relógio do teste: Date.now() é o `agora`; os timers só andam quando o teste manda. */
let agora = 0;

function lembrete(startMs: number, streamId = 1): Omit<Reminder, 'id'> {
    return { streamId, channelName: 'Canal Um', programTitle: 'Jogo', startMs };
}

beforeEach(() => {
    localStorage.clear();
    agora = new Date(2026, 8, 27, 21, 0, 0).getTime();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(Date, 'now').mockImplementation(() => agora);
    reminderService.reset();
});

afterEach(() => {
    reminderService.reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('disparo depois da TV em espera (item 91)', () => {
    it('acordou quando o programa começou há 2 min: avisa uma vez, sem esperar mais nada', () => {
        const ouvinte = vi.fn();
        const parar = reminderService.subscribe(ouvinte);
        const inicio = agora + 2 * HORA; // jogo às 23h
        reminderService.toggle(lembrete(inicio));

        // A TV dormiu: o timer só dispara quando o JS volta, às 23h02
        agora = inicio + 2 * MIN;
        vi.advanceTimersByTime(3 * HORA);

        expect(ouvinte).toHaveBeenCalledTimes(1);
        expect(ouvinte.mock.calls[0][0].startMs).toBe(inicio);
        expect(reminderService.list()).toEqual([]);
        parar();
    });

    it('acordou horas depois do começo: descarta o lembrete em silêncio', () => {
        const ouvinte = vi.fn();
        const parar = reminderService.subscribe(ouvinte);
        const inicio = agora + 2 * HORA;
        reminderService.toggle(lembrete(inicio));

        agora = inicio + 7 * HORA + 30 * MIN; // voltou 7h30 depois
        vi.advanceTimersByTime(3 * HORA);

        expect(ouvinte).not.toHaveBeenCalled();
        expect(reminderService.list()).toEqual([]);
        parar();
    });

    it('disparo adiantado (relógio andou pra trás): reagenda em vez de avisar cedo', () => {
        const ouvinte = vi.fn();
        const parar = reminderService.subscribe(ouvinte);
        const inicio = agora + 2 * HORA;
        reminderService.toggle(lembrete(inicio));

        // O timer vence, mas o relógio real diz que falta quase 2 h
        vi.advanceTimersByTime(2 * HORA);
        expect(ouvinte).not.toHaveBeenCalled();
        expect(reminderService.has(1, inicio)).toBe(true);

        // Na hora de verdade, avisa
        agora = inicio - MIN;
        vi.advanceTimersByTime(3 * HORA);
        expect(ouvinte).toHaveBeenCalledTimes(1);
        parar();
    });

    it('voltar da espera no último minuto não repete o aviso a cada volta', () => {
        const ouvinte = vi.fn();
        const parar = reminderService.subscribe(ouvinte);
        const inicio = agora + 30_000; // já dentro do minuto do aviso
        reminderService.toggle(lembrete(inicio));
        expect(ouvinte).toHaveBeenCalledTimes(1);

        // A TV volta da espera duas vezes antes do programa começar
        reminderService.reset();
        reminderService.reset();

        expect(ouvinte).toHaveBeenCalledTimes(1);
        parar();
    });
});

describe('has() não lê o localStorage a cada pergunta (T057)', () => {
    const leituras = () => vi.spyOn(Storage.prototype, 'getItem').mock.calls
        .filter(([chave]) => String(chave).startsWith('neostream_reminders')).length;

    it('depois de toggle, has responde da memória', () => {
        const inicio = agora + HORA;
        const espiao = vi.spyOn(Storage.prototype, 'getItem');
        reminderService.toggle(lembrete(inicio));
        espiao.mockClear();

        for (let i = 0; i < 50; i++) expect(reminderService.has(1, inicio)).toBe(true);

        expect(leituras()).toBe(0);
    });

    it('acompanha remover, desligar e reidratar', () => {
        const inicio = agora + HORA;
        reminderService.toggle(lembrete(inicio));
        reminderService.toggle(lembrete(inicio, 2));
        expect(reminderService.has(1, inicio)).toBe(true);

        reminderService.toggle(lembrete(inicio)); // desliga
        expect(reminderService.has(1, inicio)).toBe(false);

        reminderService.remove(reminderService.reminderId(2, inicio));
        expect(reminderService.has(2, inicio)).toBe(false);

        // O que estava gravado antes do app abrir (outra sessão) vale após o init
        localStorage.setItem('neostream_reminders', JSON.stringify([
            { id: `3|${inicio}`, streamId: 3, channelName: 'C', programTitle: 'P', startMs: inicio },
        ]));
        reminderService.reset();
        expect(reminderService.has(3, inicio)).toBe(true);
    });

    it('troca de perfil não serve o conjunto do perfil anterior', () => {
        const inicio = agora + HORA;
        reminderService.toggle(lembrete(inicio));
        expect(reminderService.has(1, inicio)).toBe(true);

        localStorage.setItem('neostream_tv_profiles', JSON.stringify({ activeProfileId: 'kids' }));
        expect(reminderService.has(1, inicio)).toBe(false);
    });
});
