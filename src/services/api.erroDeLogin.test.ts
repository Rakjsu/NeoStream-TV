// O authenticate diz POR QUE falhou com um código, para as telas traduzirem
// sem ler a mensagem. Cada caso sobe a falha pelo fetch, como a TV vê.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { api, ErroDeLogin } from './api';

const resposta = (status: number, corpo: string) => ({
    ok: status >= 200 && status < 300, status, statusText: 'x', text: async () => corpo,
}) as Response;

async function falha(fetchFalso: () => Promise<Response>, url = 'http://provedor.invalid:8080'): Promise<ErroDeLogin> {
    vi.stubGlobal('fetch', vi.fn(fetchFalso));
    try {
        await api.authenticate(url, 'u', 'p');
    } catch (erro) {
        expect(erro).toBeInstanceOf(ErroDeLogin);
        return erro as ErroDeLogin;
    }
    throw new Error('era para falhar');
}

afterEach(() => vi.unstubAllGlobals());

describe('código do erro de authenticate', () => {
    it('401 e auth 0 são credencial', async () => {
        expect((await falha(async () => resposta(401, ''))).codigo).toBe('credencial');
        expect((await falha(async () => resposta(200, '{"user_info":{"auth":0}}'))).codigo).toBe('credencial');
    });

    it('403 é recusado (pode ser firewall do painel), com o status junto', async () => {
        const erro = await falha(async () => resposta(403, ''));
        expect(erro.codigo).toBe('recusado');
        expect(erro.status).toBe(403);
    });

    it('corpo vazio, página HTML, não-JSON e JSON sem user_info são resposta', async () => {
        for (const corpo of ['', '<html></html>', 'oi', '{}', 'null']) {
            expect((await falha(async () => resposta(200, corpo))).codigo, corpo).toBe('resposta');
        }
    });

    it('fetch que falha é rede; aborto é tempo; URL torta é url', async () => {
        expect((await falha(async () => { throw new TypeError('Failed to fetch'); })).codigo).toBe('rede');
        expect((await falha(async () => { throw new DOMException('x', 'AbortError'); })).codigo).toBe('tempo');
        expect((await falha(async () => resposta(200, ''), '   ')).codigo).toBe('url');
    });
});
