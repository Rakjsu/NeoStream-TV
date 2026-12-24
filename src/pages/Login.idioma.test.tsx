// @vitest-environment jsdom
//
// Com o app em inglês ou espanhol, o erro do Login tem de sair no idioma da
// pessoa: antes saía a frase em português do authenticate ("Usuário ou senha
// incorretos", "Erro de conexão...", "Tempo esgotado...").
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { Login } from './Login';

const resposta = (status: number, corpo: string) => ({
    ok: status >= 200 && status < 300, status, statusText: 'x', text: async () => corpo,
}) as Response;

async function entrarCom(fetchFalso: () => Promise<Response>): Promise<string> {
    vi.stubGlobal('fetch', vi.fn(fetchFalso));
    render(<Login onLoginSuccess={() => undefined} onBack={() => undefined} startBlank />);
    await act(async () => { await Promise.resolve(); });
    const [servidor, usuario, senha] = Array.from(document.querySelectorAll('.login-container input')) as HTMLInputElement[];
    fireEvent.change(servidor, { target: { value: 'http://provedor.invalid:8080' } });
    fireEvent.change(usuario, { target: { value: 'u' } });
    fireEvent.change(senha, { target: { value: 'p' } });
    await act(async () => { fireEvent.click(document.querySelector('.login-btn-primary') as HTMLElement); });
    await act(async () => { await Promise.resolve(); });
    return document.querySelector('.login-error')?.textContent ?? '';
}

const CASOS: Array<[string, () => Promise<Response>, Record<string, string>]> = [
    ['senha errada (401)', async () => resposta(401, ''), { en: 'Invalid username or password', es: 'Usuario o contraseña incorrectos' }],
    ['senha errada (200 com auth 0, o caso do painel Xtream)', async () => resposta(200, '{"user_info":{"auth":0}}'), { en: 'Invalid username or password', es: 'Usuario o contraseña incorrectos' }],
    ['endereço errado (404)', async () => resposta(404, ''), { en: 'The server answered with an error. Check the address (HTTP 404)', es: 'El servidor respondió con un error. Revisa la dirección (HTTP 404)' }],
    ['provedor fora do ar (502)', async () => resposta(502, ''), { en: 'The server answered with an error. Check the address (HTTP 502)', es: 'El servidor respondió con un error. Revisa la dirección (HTTP 502)' }],
    ['corpo null', async () => resposta(200, 'null'), { en: 'Unexpected reply. Check the server address', es: 'Respuesta inesperada. Revisa la dirección del servidor' }],
    ['servidor fora do ar', async () => { throw new TypeError('Failed to fetch'); }, { en: 'Could not connect', es: 'No fue posible conectar' }],
    ['demora', async () => { throw new DOMException('x', 'AbortError'); }, { en: 'The server took too long. Check the address', es: 'El servidor tardó demasiado. Revisa la dirección' }],
    ['página no lugar da API', async () => resposta(200, '<html>'), { en: 'Unexpected reply. Check the server address', es: 'Respuesta inesperada. Revisa la dirección del servidor' }],
    ['403 do painel', async () => resposta(403, ''), { en: 'The server answered with an error. Check the address (HTTP 403)', es: 'El servidor respondió con un error. Revisa la dirección (HTTP 403)' }],
];

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

describe.each(['en', 'es'])('erros do Login com o app em %s', (idioma) => {
    it.each(CASOS)('%s', async (_nome, fetchFalso, esperado) => {
        localStorage.setItem('neostream_settings', JSON.stringify({ language: idioma }));
        const texto = await entrarCom(fetchFalso);
        expect(texto).toContain(esperado[idioma]);
        expect(texto).not.toMatch(/Usuário|conexão|Tempo esgotado|Servidor retornou/);
    });
});

describe('troca de idioma pelo 🌐 com o erro na tela', () => {
    it('reescreve o erro no idioma novo', async () => {
        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt' }));
        const texto = await entrarCom(async () => resposta(200, '{"user_info":{"auth":0}}'));
        expect(texto).toContain('Usuário ou senha incorretos');
        await act(async () => { fireEvent.click(document.querySelector('.login-btn-lang') as HTMLElement); });
        await act(async () => { fireEvent.click(Array.from(document.querySelectorAll('.language-btn')).find(e => e.textContent?.includes('English')) as HTMLElement); });
        await act(async () => { await Promise.resolve(); });
        expect(document.querySelector('.login-error')?.textContent).toContain('Invalid username or password');
    });
});
