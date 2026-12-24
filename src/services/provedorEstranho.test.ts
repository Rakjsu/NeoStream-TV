// Resposta estranha, lenta ou com senha esquisita do provedor Xtream.
//
// Cada bloco é um jeito de o painel real fugir do contrato — e o que a pessoa
// via era o app inteiro trocado por "Algo deu errado", um filme que nunca
// abria ou um vídeo que nunca tocava com a conta aceita.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api, limparCacheDeCatalogo } from './api';
import { groupVodVersions } from './vodVariants';

const AUTH_OK = { user_info: { auth: 1 }, server_info: {} };

type Resposta = unknown | (() => Promise<Response>);
let respostas: Record<string, Resposta>;
let fetchFalso: ReturnType<typeof vi.fn>;

const ok = (corpo: unknown) => ({
    ok: true, status: 200, statusText: 'OK',
    text: async () => JSON.stringify(corpo),
    json: async () => corpo,
}) as unknown as Response;

async function entrar(usuario = 'user', senha = 'abc'): Promise<void> {
    respostas = { auth: AUTH_OK };
    await api.authenticate('http://painel.test:8080', usuario, senha);
}

beforeEach(() => {
    limparCacheDeCatalogo();
    respostas = {};
    fetchFalso = vi.fn(async (url: string) => {
        const action = new URL(url).searchParams.get('action') ?? 'auth';
        const r = respostas[action];
        if (typeof r === 'function') return (r as () => Promise<Response>)();
        return ok(r);
    });
    vi.stubGlobal('fetch', fetchFalso);
});

afterEach(() => {
    api.logout();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('listagem com resposta fora do contrato (item 42)', () => {
    it('objeto de recusa vira erro claro e NÃO fica na memória', async () => {
        await entrar();
        respostas.get_vod_streams = { user_info: { auth: 0 } };
        await expect(api.getVODStreams()).rejects.toThrow(/recusou/);

        // O painel melhorou: a próxima chamada tem de refazer o pedido
        respostas.get_vod_streams = [{ stream_id: 1, name: 'A' }];
        await expect(api.getVODStreams()).resolves.toHaveLength(1);
    });

    it.each([null, false, {}, ''])('%j vira lista vazia, não erro (provedor sem séries)', async (corpo) => {
        await entrar();
        respostas.get_series = corpo;
        await expect(api.getSeries()).resolves.toEqual([]);
    });

    it('objeto de chaves numéricas vira lista; objeto desconhecido vira erro', async () => {
        await entrar();
        respostas.get_live_streams = { 0: { stream_id: 1, name: 'A' }, 1: { stream_id: 2, name: 'B' } };
        await expect(api.getLiveStreams()).resolves.toHaveLength(2);
        respostas.get_live_categories = { qualquer: 'coisa' };
        await expect(api.getLiveCategories()).rejects.toThrow(/inválida/);
    });

    it('nome nulo ou numérico não derruba o agrupamento de versões', async () => {
        await entrar();
        respostas.get_vod_streams = [
            { stream_id: 1, name: null }, { stream_id: 2, name: 1917 }, { stream_id: 3, name: null },
        ];
        const lista = await api.getVODStreams();
        lista.forEach(item => expect(typeof item.name).toBe('string'));
        const { groups } = groupVodVersions(lista);
        // Os dois sem nome NÃO viram um grupo só
        expect(groups).toHaveLength(3);
        // Mesmo cru, sem passar pela listagem
        expect(() => groupVodVersions([{ stream_id: 9, name: null as unknown as string }])).not.toThrow();
    });
});

describe('corpo que não é JSON (item 42, Response de verdade)', () => {
    const resposta = (corpo: string) => async () => new Response(corpo, { status: 200 });

    it('corpo vazio vira lista vazia', async () => {
        await entrar();
        respostas.get_series = resposta('');
        await expect(api.getSeries()).resolves.toEqual([]);
    });

    it.each(['[{"stream_id":1},', '[{"stream_id":2,"name":', '   \n  [{"a":'])(
        'lista cortada no meio (%j) é erro, não lista vazia', async (corpo) => {
            await entrar();
            respostas.get_series = resposta(corpo);
            await expect(api.getSeries()).rejects.toThrow('Resposta inválida do provedor.');
        });

    it('só espaço em branco também vira lista vazia', async () => {
        await entrar();
        respostas.get_series = resposta('  \n ');
        await expect(api.getSeries()).resolves.toEqual([]);
    });

    it('página HTML com status 200 vira erro em português', async () => {
        await entrar();
        respostas.get_series = resposta('<html>erro</html>');
        await expect(api.getSeries()).rejects.toThrow('Resposta inválida do provedor.');
    });
});

describe('prazo da listagem (item 48, corpo em pedaços)', () => {
    /** Corpo que entrega um pedaço a cada `cada` ms, `vezes` vezes, e respeita o abort. */
    function corpoLento(init: RequestInit | undefined, cada: number, vezes: number, fim: string): Response {
        const enc = new TextEncoder();
        let n = 0;
        const stream = new ReadableStream<Uint8Array>({
            pull: (c) => new Promise<void>((resolve, rejeitar) => {
                const t = setTimeout(() => {
                    n++;
                    if (n > vezes) { c.close(); } else if (n === vezes) { c.enqueue(enc.encode(fim)); } else { c.enqueue(enc.encode(n === 1 ? '[' : ' ')); }
                    resolve();
                }, cada);
                init?.signal?.addEventListener('abort', () => {
                    clearTimeout(t);
                    rejeitar(new DOMException('abort', 'AbortError'));
                });
            }),
        });
        return new Response(stream, { status: 200 });
    }

    it('servidor que só manda os cabeçalhos aos 25 s ainda é aceito', async () => {
        vi.useFakeTimers();
        await entrar();
        fetchFalso.mockImplementation((url: string) => {
            if (!url.includes('get_vod_streams')) return Promise.resolve(ok(AUTH_OK));
            return new Promise(resolve => setTimeout(() => resolve(new Response('[{"stream_id":1,"name":"A"}]')), 25000));
        });
        const pedido = api.getVODStreams();
        await vi.advanceTimersByTimeAsync(25000);
        await expect(pedido).resolves.toHaveLength(1);
    });

    it('cabeçalhos na hora e corpo só aos 25 s ainda é aceito', async () => {
        vi.useFakeTimers();
        await entrar();
        fetchFalso.mockImplementation(async (url: string, init?: RequestInit) =>
            url.includes('get_vod_streams') ? corpoLento(init, 25000, 1, '[{"stream_id":1,"name":"A"}]') : ok(AUTH_OK));
        const pedido = api.getVODStreams();
        await vi.advanceTimersByTimeAsync(60000);
        await expect(pedido).resolves.toHaveLength(1);
    });

    it('download parado mostra a frase de tempo esgotado mesmo quando o navegador devolve "Failed to fetch"', async () => {
        vi.useFakeTimers();
        await entrar();
        // O Chromium descarta o AbortError do fluxo repassado e rejeita com TypeError
        fetchFalso.mockImplementation(async (url: string, init?: RequestInit) => {
            if (!url.includes('get_vod_streams')) return ok(AUTH_OK);
            const stream = new ReadableStream<Uint8Array>({
                pull: () => new Promise<void>((_, rejeitar) => {
                    init?.signal?.addEventListener('abort', () => rejeitar(new TypeError('Failed to fetch')));
                }),
            });
            return new Response(stream, { status: 200 });
        });
        const pedido = api.getVODStreams();
        const falha = expect(pedido).rejects.toThrow('Tempo esgotado. O servidor demorou muito para responder.');
        await vi.advanceTimersByTimeAsync(31000);
        await falha;
    });

    it('corpo parado no meio do download aborta no prazo curto, não em 3 min', async () => {
        vi.useFakeTimers();
        await entrar();
        fetchFalso.mockImplementation(async (url: string, init?: RequestInit) =>
            url.includes('get_vod_streams') ? corpoLento(init, 100000, 5, ']') : ok(AUTH_OK));
        const pedido = api.getVODStreams();
        const falha = expect(pedido).rejects.toThrow(/Tempo esgotado/);
        await vi.advanceTimersByTimeAsync(31000);
        await falha;
    });

    it('corpo que anda por mais de 60 s passa', async () => {
        vi.useFakeTimers();
        await entrar();
        fetchFalso.mockImplementation(async (url: string, init?: RequestInit) =>
            url.includes('get_vod_streams') ? corpoLento(init, 10000, 7, '{"x":1}]') : ok(AUTH_OK));
        const pedido = api.getVODStreams();
        // '[' + espaços + objeto: lista com um item
        const resolvido = pedido.then(l => l, e => e);
        await vi.advanceTimersByTimeAsync(80000);
        const r = await resolvido;
        expect(r).toBeInstanceOf(Array);
    });
});

describe('prazo da listagem (item 48)', () => {
    it('baixar devagar depois dos cabeçalhos NÃO é cortado aos 30 s', async () => {
        vi.useFakeTimers();
        await entrar();
        fetchFalso.mockImplementation(async (url: string, init?: RequestInit) => {
            if (!url.includes('get_vod_streams')) return ok(AUTH_OK);
            return {
                ok: true, status: 200, statusText: 'OK',
                // Cabeçalhos na hora; o corpo leva 60 s e morre se o pedido for abortado
                json: () => new Promise((resolve, rejeitar) => {
                    const t = setTimeout(() => resolve([{ stream_id: 1, name: 'A' }]), 60000);
                    init?.signal?.addEventListener('abort', () => {
                        clearTimeout(t);
                        rejeitar(new DOMException('abort', 'AbortError'));
                    });
                }),
            } as unknown as Response;
        });
        const pedido = api.getVODStreams();
        await vi.advanceTimersByTimeAsync(60000);
        await expect(pedido).resolves.toHaveLength(1);
    });

    it('servidor que nunca responde ainda estoura o prazo curto', async () => {
        vi.useFakeTimers();
        await entrar();
        fetchFalso.mockImplementation((_url: string, init?: RequestInit) => new Promise((_, rejeitar) => {
            init?.signal?.addEventListener('abort', () => rejeitar(new DOMException('abort', 'AbortError')));
        }));
        const pedido = api.getVODStreams();
        const falha = expect(pedido).rejects.toThrow(/Tempo esgotado/);
        await vi.advanceTimersByTimeAsync(31000);
        await falha;
    });
});

describe('memória das listagens (item 96)', () => {
    it('a lista sai da memória em 5 minutos mesmo sem ninguém pedir de novo', async () => {
        vi.useFakeTimers();
        await entrar();
        respostas.get_vod_streams = [{ stream_id: 1, name: 'A' }];
        await api.getVODStreams();
        expect(vi.getTimerCount()).toBe(1);
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1);
        expect(vi.getTimerCount()).toBe(0);
        // Prova que saiu: o próximo pedido vai à rede
        fetchFalso.mockClear();
        await api.getVODStreams();
        expect(fetchFalso).toHaveBeenCalledTimes(1);
    });

    it('limpar o cache cancela os relógios', async () => {
        vi.useFakeTimers();
        await entrar();
        respostas.get_vod_streams = [];
        await api.getVODStreams();
        limparCacheDeCatalogo();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('endereço de vídeo com senha esquisita (item 66)', () => {
    const senhas = ['Casa#2024', 'a?b', 'a%b', 'com espaço', 'a/b', 'a\\b'];

    it.each(senhas)('os quatro geradores mantêm "%s" no caminho', async (senha) => {
        await entrar('user', senha);
        const urls = [
            api.getLiveStreamUrl(7),
            api.getTimeshiftUrl(7, Date.UTC(2026, 0, 1), 60),
            api.getVodStreamUrl(7),
            api.getSeriesStreamUrl(7),
        ];
        for (const endereco of urls) {
            const url = new URL(endereco);
            expect(url.hash).toBe('');
            expect(url.search).toBe('');
            expect(url.pathname).toContain(`/user/${encodeURIComponent(senha)}/`);
        }
    });

    it('conta só com letras e números gera o mesmo endereço de sempre', async () => {
        await entrar('user', 'abc123');
        expect(api.getLiveStreamUrl(7)).toBe('http://painel.test:8080/live/user/abc123/7.m3u8');
        expect(api.getVodStreamUrl(7, 'mkv')).toBe('http://painel.test:8080/movie/user/abc123/7.mkv');
    });

    it('usuário que é e-mail mantém o @ cru', async () => {
        await entrar('fulano@mail.com', 'abc');
        expect(api.getLiveStreamUrl(7)).toBe('http://painel.test:8080/live/fulano@mail.com/abc/7.m3u8');
    });
});
