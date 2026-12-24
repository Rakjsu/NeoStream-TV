// @vitest-environment jsdom
//
// 📡 Um tropeço de rede virava "Sem programação" naquele canal (T058).
//
// O get_simple_data_table tem timeout de 15 s e o guia dispara ~10 pedidos ao
// abrir, 3 de cada vez: no Wi-Fi da TV um ou outro estoura. O catch do
// getDayEpg devolvia [] — igual a um canal que não tem EPG — e a grade gravava
// esse [] como entregue: a linha dizia "Sem programação" e nada pedia de novo
// enquanto o guia estivesse aberto.
//
// Os testes montam a grade e o epgService DE VERDADE e só trocam a rede (o
// api.getSimpleDataTable): é o caminho inteiro que a TV percorre.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { EpgGrid } from './EpgGrid';
import { ChannelAgendaOverlay } from './ChannelAgendaOverlay';
import { epgService } from '../services/epgService';
import { api } from '../services/api';
import type { LiveStream } from '../types';

const canais = (quantos: number): LiveStream[] =>
    Array.from({ length: quantos }, (_, i) => ({
        num: i + 1,
        name: `Canal ${i + 1}`,
        stream_type: 'live',
        stream_id: i + 1,
        stream_icon: '',
        epg_channel_id: '',
        added: '0',
        category_id: '1',
        custom_sid: '',
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0,
    }) as unknown as LiveStream);

const b64 = (texto: string) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(texto)));

/** Resposta do provedor: um programa no ar agora, com o título carimbando o canal. */
const respostaDe = (streamId: number) => {
    const agora = Math.floor(Date.now() / 1000);
    return {
        epg_listings: [{
            title: b64(`Programa ${streamId}`),
            description: '',
            start_timestamp: agora - 30 * 60,
            stop_timestamp: agora + 60 * 60,
        }],
    };
};

/** Canais cuja requisição estoura (como o timeout de 15 s do api.ts). */
let falham: Set<number>;
/** Canais que respondem, mas sem programa nenhum (o "vazio" de verdade). */
let vazios: Set<number>;
/** Canais cujo PRÓXIMO pedido fica pendurado até o teste soltar com erro. */
let prender: Set<number>;
let soltarComErro: Map<number, () => void>;
/** Canais cujos pedidos ficam SEMPRE pendurados (os 15 s do timeout). */
let penduram: Set<number>;
/** Quanto o relógio andou além do real (o teste "passa" o tempo sem esperar). */
let adiantado = 0;

beforeEach(() => {
    epgService.clearCache();
    falham = new Set();
    vazios = new Set();
    prender = new Set();
    soltarComErro = new Map();
    penduram = new Set();
    adiantado = 0;
    const agoraReal = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => agoraReal() + adiantado);
    vi.spyOn(api, 'getSimpleDataTable').mockImplementation(async (streamId: number) => {
        if (prender.has(streamId)) {
            prender.delete(streamId);
            return new Promise<never>((_, rejeitar) => {
                soltarComErro.set(streamId, () => rejeitar(new Error('Tempo esgotado. O servidor demorou muito para responder.')));
            });
        }
        if (penduram.has(streamId)) return new Promise<never>(() => { /* nunca assenta */ });
        if (falham.has(streamId)) {
            throw new Error('Tempo esgotado. O servidor demorou muito para responder.');
        }
        if (vazios.has(streamId)) return { epg_listings: [] };
        return respostaDe(streamId);
    });
});

afterEach(async () => {
    cleanup();
    // Deixa terminar a carga que ainda estava pendurada (não vaza pro próximo)
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
    epgService.clearCache();
});

function montar(
    lista: LiveStream[],
    onPlay: (canal: LiveStream) => void = () => { /* não interessa */ },
    inicial: LiveStream = lista[0]
) {
    return render(
        <EpgGrid
            channels={lista}
            initialChannelId={inicial.stream_id}
            onClose={() => { /* não interessa */ }}
            onPlay={onPlay}
            onPlayArchive={() => { /* não interessa */ }}
            onToggleReminder={() => false}
            isReminded={() => false}
        />
    );
}

/** OK do controle como a Samsung manda (`key` chega 'Unidentified'). */
function ok() {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Unidentified', keyCode: 13, bubbles: true, cancelable: true,
        }));
    });
}

/** OK segurado: o controle repete o keydown com repeat=true. */
function okSegurado() {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Unidentified', keyCode: 13, repeat: true, bubbles: true, cancelable: true,
        }));
    });
}

function tecla(key: string, keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));
    });
}

const pedidos = () => vi.mocked(api.getSimpleDataTable).mock.calls.map(([id]) => id);
const linhaDo = (numero: number) =>
    Array.from(document.querySelectorAll<HTMLElement>('.epgrid-row'))
        .find(linha => linha.querySelector('.epgrid-channel-name')?.textContent === `Canal ${numero}`);
const textoDa = (numero: number) => linhaDo(numero)?.textContent ?? '';

/**
 * Espia o getDayEpg SEM trocá-lo (o epgService continua o de verdade): conta o
 * que a GRADE pede (o cache de 10 min do serviço esconderia isso da rede) e
 * guarda a promessa de cada pedido.
 */
function espiarGetDayEpg() {
    const original = epgService.getDayEpg.bind(epgService);
    const entregas: { id: number; promessa: Promise<unknown> }[] = [];
    vi.spyOn(epgService, 'getDayEpg').mockImplementation(id => {
        const promessa = original(id);
        entregas.push({ id, promessa });
        return promessa;
    });
    return entregas;
}

/** Espera a CONDIÇÃO: as outras linhas visíveis com o programa do próprio canal. */
async function esperarVizinhos() {
    await waitFor(() => {
        for (let n = 2; n <= 7; n++) expect(textoDa(n), `Canal ${n}`).toContain(`Programa ${n}`);
    });
}

describe('EpgGrid — falha de rede não é "sem programação"', () => {
    it('um timeout no canal mostra que FALHOU, não "Sem programação"', async () => {
        falham.add(1);
        montar(canais(20));
        await esperarVizinhos();

        await waitFor(() => expect(textoDa(1)).not.toContain('Carregando…'));
        expect(textoDa(1)).not.toContain('Sem programação');
        expect(textoDa(1)).toContain('Falhou ao carregar');
    });

    it('OK na linha que falhou tenta de novo e a programação aparece (sem abrir o canal)', async () => {
        falham.add(1);
        const onPlay = vi.fn();
        const daGrade = espiarGetDayEpg();
        montar(canais(20), onPlay);
        await esperarVizinhos();
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));
        expect(pedidos().filter(id => id === 1)).toHaveLength(1);

        falham.delete(1); // a rede voltou
        ok();

        await waitFor(() => expect(textoDa(1)).toContain('Programa 1'));
        expect(pedidos().filter(id => id === 1)).toHaveLength(2);
        expect(onPlay).not.toHaveBeenCalled();
        // Quem já tinha chegado (as linhas que a tela mostrou) a grade não pede
        // de novo no "tentar de novo" — nem ao cache do serviço
        for (let n = 2; n <= 7; n++) expect(daGrade.filter(e => e.id === n), `Canal ${n}`).toHaveLength(1);
    });

    it('canal que respondeu SEM programa continua "Sem programação" e OK assiste', async () => {
        vazios.add(1);
        const onPlay = vi.fn();
        const lista = canais(20);
        montar(lista, onPlay);
        await esperarVizinhos();
        await waitFor(() => expect(textoDa(1)).toContain('Sem programação'));
        expect(textoDa(1)).not.toContain('Falhou');

        ok();
        expect(onPlay).toHaveBeenCalledWith(lista[0]);
        // Vazio é resposta: não vira nova tentativa
        expect(pedidos().filter(id => id === 1)).toHaveLength(1);
    });

    it('nova tentativa que volta VAZIA vira "Sem programação" e o OK volta a assistir', async () => {
        falham.add(1);
        const onPlay = vi.fn();
        const lista = canais(20);
        montar(lista, onPlay);
        await esperarVizinhos();
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));

        falham.delete(1);
        vazios.add(1); // a rede voltou, e o canal de fato não tem EPG
        ok();
        await waitFor(() => expect(textoDa(1)).toContain('Sem programação'));
        expect(textoDa(1)).not.toContain('Falhou');
        expect(onPlay).not.toHaveBeenCalled();

        adiantado += 1000; // passou o instante do toque duplo
        ok();
        expect(onPlay).toHaveBeenCalledWith(lista[0]);
        expect(pedidos().filter(id => id === 1)).toHaveLength(2);
    });

    it('falhas seguidas não param a fila: os canais de trás continuam chegando', async () => {
        // Os 3 primeiros ocupam as 3 vagas paralelas e falham juntos
        falham.add(1);
        falham.add(2);
        falham.add(3);
        montar(canais(20));
        await waitFor(() => {
            for (let n = 4; n <= 7; n++) expect(textoDa(n), `Canal ${n}`).toContain(`Programa ${n}`);
        });
        for (let n = 1; n <= 3; n++) expect(textoDa(n), `Canal ${n}`).toContain('Falhou ao carregar');
    });

    it('OK de novo com a nova tentativa ainda em voo não dispara outro pedido nem abre o canal', async () => {
        falham.add(1);
        const onPlay = vi.fn();
        montar(canais(20), onPlay);
        await esperarVizinhos();
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));

        falham.delete(1);
        prender.add(1); // a nova tentativa fica pendurada
        ok();
        expect(pedidos().filter(id => id === 1)).toHaveLength(2);
        expect(textoDa(1)).toContain('Carregando…');

        ok();
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Unidentified', keyCode: 13, repeat: true, bubbles: true, cancelable: true,
            }));
        });
        expect(pedidos().filter(id => id === 1)).toHaveLength(2);
        expect(textoDa(1)).toContain('Carregando…');
        expect(onPlay).not.toHaveBeenCalled();
    });

    it('canais que falharam e ficaram pendurados não seguram as linhas novas ao descer', async () => {
        falham.add(4);
        falham.add(5);
        falham.add(6);
        falham.add(7);
        montar(canais(30));
        await waitFor(() => expect(textoDa(7)).toContain('Falhou ao carregar'));
        // Daqui pra frente o provedor pendura (os 15 s do timeout)
        [4, 5, 6, 7].forEach(n => { falham.delete(n); penduram.add(n); });
        for (let i = 0; i < 9; i++) tecla('ArrowDown', 40);
        // Linha 10 focada: a faixa vai de 7 a 13 (+ margem)
        // A faixa só busca depois de a seta parar e as respostas vêm em turnos
        // (3 vagas pro guia inteiro): espera a CONDIÇÃO, não o primeiro canal
        await waitFor(() => {
            for (const n of [10, 11, 12, 13]) expect(textoDa(n), `Canal ${n}`).toContain(`Programa ${n}`);
        });
    });

    it('provedor fora: descer a lista não repete os pedidos dos canais que já falharam', async () => {
        for (let n = 1; n <= 60; n++) falham.add(n);
        montar(canais(60));
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));
        const naAbertura = pedidos().length;
        for (let i = 0; i < 20; i++) {
            tecla('ArrowDown', 40);
            await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
        }
        // No máximo um canal novo por seta (mais a folga da margem)
        expect(pedidos().length - naAbertura).toBeLessThanOrEqual(20);
        expect(new Set(pedidos()).size).toBe(pedidos().length);
    });

    it('se a nova tentativa também falha, a linha avisa e o OK passa a assistir', async () => {
        falham.add(1);
        const onPlay = vi.fn();
        const lista = canais(20);
        montar(lista, onPlay);
        await esperarVizinhos();
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));

        ok(); // 1º OK: tenta de novo (e o provedor continua sem responder)
        await waitFor(() => expect(textoDa(1)).toContain('Sem resposta do provedor · OK assiste'));
        expect(onPlay).not.toHaveBeenCalled();
        expect(pedidos().filter(id => id === 1)).toHaveLength(2);

        adiantado += 1000; // passou o instante do toque duplo
        ok();
        expect(onPlay).toHaveBeenCalledWith(lista[0]);
    });

    it('nova tentativa AUTOMÁTICA em voo (30 s depois) não engole o OK: a linha só diz Carregando e o OK assiste', async () => {
        for (let n = 1; n <= 30; n++) falham.add(n);
        const onPlay = vi.fn();
        const lista = canais(30);
        montar(lista, onPlay, lista[9]);
        await waitFor(() => expect(textoDa(10)).toContain('Falhou ao carregar'));
        await waitFor(() => expect(textoDa(11)).toContain('Falhou ao carregar'));

        // Passa a espera e o provedor passa a pendurar (os 15 s do timeout)
        adiantado += 31_000;
        falham.clear();
        for (let n = 1; n <= 30; n++) if (n !== 17) penduram.add(n);
        tecla('ArrowDown', 40); // Canal 11 focado; a faixa anda e pede os falhos de novo
        await waitFor(() => expect(textoDa(11)).toContain('Carregando…'));

        ok();
        expect(onPlay).toHaveBeenCalledWith(lista[10]);
    });

    it('canais que falharam voltam depois de 30 s, no fim da fila, sem segurar as linhas novas', async () => {
        falham.add(4);
        falham.add(5);
        falham.add(6);
        falham.add(7);
        montar(canais(30));
        await waitFor(() => expect(textoDa(7)).toContain('Falhou ao carregar'));
        expect(pedidos().filter(id => id === 4)).toHaveLength(1);

        adiantado += 31_000;
        [4, 5, 6, 7].forEach(n => { falham.delete(n); penduram.add(n); });
        for (let i = 0; i < 9; i++) tecla('ArrowDown', 40);

        // A faixa só busca depois de a seta parar e as respostas vêm em turnos
        // (3 vagas pro guia inteiro): espera a CONDIÇÃO, não o primeiro canal
        await waitFor(() => {
            for (const n of [10, 11, 12, 13]) expect(textoDa(n), `Canal ${n}`).toContain(`Programa ${n}`);
        });
        // E os que falharam FORAM pedidos de novo (a rede pode ter voltado)
        expect(pedidos().filter(id => id === 4).length).toBeGreaterThanOrEqual(2);
    });

    it('OK segurado logo depois de a nova tentativa falhar não abre o canal', async () => {
        falham.add(1);
        const onPlay = vi.fn();
        montar(canais(20), onPlay);
        await esperarVizinhos();
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));

        ok(); // tenta de novo; o provedor responde erro na hora
        await waitFor(() => expect(textoDa(1)).toContain('Sem resposta do provedor'));
        okSegurado(); // o repeat da mesma tecla, ainda no mesmo toque
        expect(onPlay).not.toHaveBeenCalled();
    });

    it('OK segurado logo depois de a nova tentativa dar certo não abre o canal', async () => {
        falham.add(1);
        const onPlay = vi.fn();
        montar(canais(20), onPlay);
        await esperarVizinhos();
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));

        falham.delete(1);
        ok();
        await waitFor(() => expect(textoDa(1)).toContain('Programa 1'));
        okSegurado();
        expect(onPlay).not.toHaveBeenCalled();

        adiantado += 1000; // um OK de verdade, depois, assiste
        ok();
        expect(onPlay).toHaveBeenCalledTimes(1);
    });

    it('a rodada nova pega carona no pedido em voo da rodada cancelada: um pedido só, e a falha dele vale pra linha', async () => {
        prender.add(1); // o 1º pedido do Canal 1 fica pendurado
        falham.add(2);
        montar(canais(20));
        await waitFor(() => {
            for (let n = 3; n <= 7; n++) expect(textoDa(n), `Canal ${n}`).toContain(`Programa ${n}`);
            expect(textoDa(2)).toContain('Falhou ao carregar');
        });

        // Desce pro Canal 2 e tenta de novo: a rodada antiga (com o Canal 1 em
        // voo) é cancelada e a nova precisa do Canal 1 outra vez
        tecla('ArrowDown', 40);
        falham.delete(2);
        ok();
        await waitFor(() => expect(textoDa(2)).toContain('Programa 2'));
        // Não saiu um segundo pedido ao provedor pelo mesmo canal
        expect(pedidos().filter(id => id === 1)).toHaveLength(1);
        expect(textoDa(1)).toContain('Carregando…');

        // O pedido único estoura: a linha diz que falhou (e não "Sem programação")
        const soltar = soltarComErro.get(1);
        if (!soltar) throw new Error('o pedido do Canal 1 não ficou pendurado');
        act(() => soltar());
        await waitFor(() => expect(textoDa(1)).toContain('Falhou ao carregar'));
        expect(textoDa(1)).not.toContain('Sem programação');
    });
});

describe('epgService.getDayEpg — falha não entra no cache do dia', () => {
    it('erro de rede é sinalizado ao chamador e a próxima chamada pede de novo', async () => {
        falham.add(1);
        await expect(epgService.getDayEpg(1)).rejects.toThrow('Tempo esgotado');

        falham.delete(1);
        const programas = await epgService.getDayEpg(1);
        expect(programas.map(p => p.title)).toEqual(['Programa 1']);
        expect(pedidos()).toEqual([1, 1]);
    });
});

describe('ChannelAgendaOverlay — a agenda não fica presa em "Carregando" quando a rede falha', () => {
    it('erro de rede termina a espera', async () => {
        falham.add(1);
        const { container } = render(
            <ChannelAgendaOverlay channel={canais(1)[0]} onClose={() => { /* não interessa */ }} onPlayArchive={() => { /* não interessa */ }} />
        );
        await waitFor(() => expect(container.textContent).not.toContain('Carregando programação'));
        // Falha de rede não é canal sem agenda: texto próprio, com a saída
        expect(container.textContent).toContain('Falhou ao carregar · OK tenta de novo');
        expect(container.textContent).not.toContain('Sem programação disponível');
    });

    it('OK na falha pede de novo e mostra a agenda quando a rede volta', async () => {
        falham.add(1);
        const semAcao = () => { /* não interessa */ };
        const { container } = render(
            <ChannelAgendaOverlay channel={canais(1)[0]} onClose={semAcao} onPlayArchive={semAcao} />
        );
        await waitFor(() => expect(container.textContent).toContain('Falhou ao carregar'));

        falham.delete(1);
        ok();
        await waitFor(() => expect(container.textContent).toContain('Programa 1'));
        expect(container.textContent).not.toContain('Falhou');
        expect(pedidos()).toEqual([1, 1]);
    });

    it('OK segurado logo depois de a nova tentativa dar certo não abre o arquivo do programa', async () => {
        falham.add(1);
        const semAcao = () => { /* não interessa */ };
        const onPlayArchive = vi.fn();
        const canal = { ...canais(1)[0], tv_archive: 1 } as unknown as LiveStream;
        const { container } = render(
            <ChannelAgendaOverlay channel={canal} onClose={semAcao} onPlayArchive={onPlayArchive} />
        );
        await waitFor(() => expect(container.textContent).toContain('Falhou ao carregar'));

        falham.delete(1);
        ok();
        await waitFor(() => expect(container.textContent).toContain('Programa 1'));
        okSegurado();
        expect(onPlayArchive).not.toHaveBeenCalled();
    });

    it('canal que responde SEM programa continua "Sem programação disponível"', async () => {
        vazios.add(1);
        const semAcao = () => { /* não interessa */ };
        const { container } = render(
            <ChannelAgendaOverlay channel={canais(1)[0]} onClose={semAcao} onPlayArchive={semAcao} />
        );
        await waitFor(() => expect(container.textContent).toContain('Sem programação disponível'));
        expect(container.textContent).not.toContain('Falhou');
    });

    it('a falha atrasada do canal ANTERIOR não apaga a agenda do canal atual', async () => {
        prender.add(1);
        const semAcao = () => { /* não interessa */ };
        const { container, rerender } = render(
            <ChannelAgendaOverlay channel={canais(1)[0]} onClose={semAcao} onPlayArchive={semAcao} />
        );
        const soltar = soltarComErro.get(1);
        if (!soltar) throw new Error('o pedido do Canal 1 não ficou pendurado');

        rerender(<ChannelAgendaOverlay channel={canais(2)[1]} onClose={semAcao} onPlayArchive={semAcao} />);
        await waitFor(() => expect(container.textContent).toContain('Programa 2'));

        // O Canal 1 estoura só agora. Uma volta de macrotarefa = a fila de
        // microtarefas VAZIA, ou seja, toda a corrente da falha já assentou
        await act(async () => {
            soltar();
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(container.textContent).toContain('Programa 2');
        expect(container.textContent).not.toContain('Sem programação disponível');
    });
});
