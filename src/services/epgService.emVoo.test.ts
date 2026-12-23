// @vitest-environment jsdom
//
// Pedidos de EPG iguais e simultâneos viram UM pedido ao provedor.
//
// T060: o mapa de pedidos em voo era chaveado só pelo canal. A ficha pede 6
// programas e, com ela ainda no ar, o painel de jogos pedia 12 do mesmo canal:
// recebia a resposta curta e ainda a gravava no cache com `limit: 6`.
// Item 36: o guia pede a agenda do dia (`getDayEpg`) de novo a cada rodada da
// faixa e o pedido anterior continuava no ar — o mesmo canal ia ao provedor
// várias vezes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { epgService } from './epgService';
import { api } from './api';

const b64 = (texto: string) => btoa(String.fromCharCode(...new TextEncoder().encode(texto)));

/** O provedor devolve no máximo `limit` programas, todos no futuro próximo. */
function respostaCom(quantos: number) {
    const agora = Math.floor(Date.now() / 1000);
    return {
        epg_listings: Array.from({ length: quantos }, (_, i) => ({
            title: b64(`Jogo ${i + 1}`),
            description: '',
            start_timestamp: agora + i * 3600,
            stop_timestamp: agora + (i + 1) * 3600,
        })),
    };
}

beforeEach(() => {
    epgService.clearCache();
});

afterEach(() => {
    vi.restoreAllMocks();
    epgService.clearCache();
});

describe('getChannelEpg — pedido em voo respeita o limite', () => {
    it('6 e 12 programas do mesmo canal no mesmo instante são dois pedidos, e cada um recebe o que pediu', async () => {
        const pedidos = vi.spyOn(api, 'getShortEpg').mockImplementation(async (_id: number, limit = 6) => {
            await Promise.resolve();
            return respostaCom(limit);
        });

        const [ficha, painel] = await Promise.all([
            epgService.getChannelEpg(7, 6),
            epgService.getChannelEpg(7, 12),
        ]);

        expect(pedidos).toHaveBeenCalledTimes(2);
        expect(ficha.programs).toHaveLength(6);
        expect(painel.programs).toHaveLength(12);
        // O cache guardou a resposta LONGA: o painel não volta a pedir
        const depois = await epgService.getChannelEpg(7, 12);
        expect(depois.programs).toHaveLength(12);
        expect(pedidos).toHaveBeenCalledTimes(2);
    });

    it('o mesmo limite ao mesmo tempo continua sendo um pedido só', async () => {
        const pedidos = vi.spyOn(api, 'getShortEpg').mockImplementation(async (_id: number, limit = 6) => respostaCom(limit));
        await Promise.all([epgService.getChannelEpg(7, 6), epgService.getChannelEpg(7, 6)]);
        expect(pedidos).toHaveBeenCalledTimes(1);
    });
});

describe('getDayEpg — pedido em voo é compartilhado', () => {
    it('três pedidos do mesmo canal enquanto o primeiro está no ar saem como um só', async () => {
        let soltar: () => void = () => { /* trocado abaixo */ };
        const portao = new Promise<void>(resolve => { soltar = resolve; });
        const pedidos = vi.spyOn(api, 'getSimpleDataTable').mockImplementation(async () => {
            await portao;
            return respostaCom(3);
        });

        const todos = [epgService.getDayEpg(4), epgService.getDayEpg(4), epgService.getDayEpg(4)];
        soltar();
        const listas = await Promise.all(todos);

        expect(pedidos).toHaveBeenCalledTimes(1);
        expect(listas.map(l => l.length)).toEqual([3, 3, 3]);
    });

    it('a falha do pedido compartilhado chega a todos e a próxima chamada pede de novo', async () => {
        const pedidos = vi.spyOn(api, 'getSimpleDataTable')
            .mockRejectedValueOnce(new Error('Tempo esgotado'))
            .mockResolvedValue(respostaCom(2));

        const a = epgService.getDayEpg(4);
        const b = epgService.getDayEpg(4);
        await expect(a).rejects.toThrow('Tempo esgotado');
        await expect(b).rejects.toThrow('Tempo esgotado');

        const depois = await epgService.getDayEpg(4);
        expect(depois).toHaveLength(2);
        expect(pedidos).toHaveBeenCalledTimes(2);
    });
});
