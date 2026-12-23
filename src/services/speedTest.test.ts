// Teste de velocidade do provedor: balanceador que redireciona e conexão rápida.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api } from './api';
import { measureProviderSpeed, descreverVelocidade } from './speedTest';

const MANIFESTO = '#EXTM3U\n#EXTINF:6,\nseg1.ts\n';

function corpo(blocos: number, tamanho = 64 * 1024): ReadableStream<Uint8Array> {
    let enviados = 0;
    return new ReadableStream({
        pull(controle) {
            if (enviados >= blocos) { controle.close(); return; }
            enviados++;
            controle.enqueue(new Uint8Array(tamanho));
        },
    });
}

let pedidos: string[];

beforeEach(() => {
    pedidos = [];
    vi.spyOn(api, 'isAuthenticated').mockReturnValue(true);
    vi.spyOn(api, 'getLiveStreamUrl').mockReturnValue('http://painel.test/live/u/p/1.m3u8');
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('measureProviderSpeed', () => {
    it('segmento relativo é resolvido contra o servidor PARA ONDE o manifesto foi redirecionado', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            pedidos.push(url);
            if (url.endsWith('.m3u8')) {
                return { ok: true, status: 200, url: 'http://balanceador.test/hls/canal.m3u8', text: async () => MANIFESTO } as unknown as Response;
            }
            // Só o servidor novo tem o segmento
            if (url === 'http://balanceador.test/hls/seg1.ts') {
                return { ok: true, status: 200, url, body: corpo(4) } as unknown as Response;
            }
            return { ok: false, status: 404, url } as unknown as Response;
        }));
        const resultado = await measureProviderSpeed(1);
        expect(pedidos).toContain('http://balanceador.test/hls/seg1.ts');
        expect(resultado.mbps).not.toBeNull();
    });

    it('conexão rápida demais devolve "mais de X Mbps" em vez de pedir para tentar de novo', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (url.endsWith('.m3u8')) {
                return { ok: true, status: 200, url, text: async () => MANIFESTO } as unknown as Response;
            }
            return { ok: true, status: 200, url, body: corpo(10) } as unknown as Response;
        }));
        const resultado = await measureProviderSpeed(1);
        expect(resultado.error).toBeUndefined();
        expect(resultado.mbps).toBeGreaterThan(0);
        expect(resultado.minimo).toBe(true);
    });

    it('segmento pequeno em conexão rápida não ganha o veredito "Apertado"', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (url.endsWith('.m3u8')) return { ok: true, status: 200, url, text: async () => MANIFESTO } as unknown as Response;
            return { ok: true, status: 200, url, body: corpo(3) } as unknown as Response;
        }));
        const resultado = await measureProviderSpeed(1);
        expect(resultado.minimo).toBe(true);
        const texto = descreverVelocidade(resultado);
        expect(texto).toMatch(/^mais de [\d.]+ Mbps$/);
        expect(texto).not.toMatch(/Apertado|travadas/);
    });

    it('piso a partir de 25 Mbps mantém o veredito folgado', () => {
        expect(descreverVelocidade({ mbps: 30, bytes: 1, seconds: 0.1, minimo: true })).toBe('mais de 30.0 Mbps — Folgado até pra 4K');
        expect(descreverVelocidade({ mbps: 8, bytes: 1, seconds: 4 })).toBe('8.0 Mbps — Dá conta de HD');
    });

    it('conexão que cai logo no começo do download continua sendo erro, não "mais de X Mbps"', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (url.endsWith('.m3u8')) return { ok: true, status: 200, url, text: async () => MANIFESTO } as unknown as Response;
            let n = 0;
            const body = new ReadableStream<Uint8Array>({
                pull(c) {
                    if (n++ < 3) c.enqueue(new Uint8Array(64 * 1024));
                    else c.error(new TypeError('network error'));
                },
            });
            return { ok: true, status: 200, url, body } as unknown as Response;
        }));
        const resultado = await measureProviderSpeed(1);
        expect(resultado.mbps).toBeNull();
        expect(resultado.minimo).toBeUndefined();
        expect(resultado.error).toBeTruthy();
    });
});
