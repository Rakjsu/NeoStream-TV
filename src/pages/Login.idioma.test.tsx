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
    ['servidor fora do ar', async () => { throw new TypeError('Failed to fetch'); }, { en: 'Could not connect to server', es: 'No fue posible conectar al servidor' }],
    ['demora', async () => { throw new DOMException('x', 'AbortError'); }, { en: 'Connection timed out', es: 'Tiempo de espera agotado' }],
    ['página no lugar da API', async () => resposta(200, '<html>'), { en: 'something that is not an IPTV account', es: 'algo que no es una cuenta IPTV' }],
    ['403 do painel', async () => resposta(403, ''), { en: 'The server refused access (HTTP 403)', es: 'El servidor rechazó el acceso (HTTP 403)' }],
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
