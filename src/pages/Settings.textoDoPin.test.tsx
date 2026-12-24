// @vitest-environment jsdom
//
// O texto do controle parental acompanha o alcance real do PIN: ele também é
// pedido para sair da conta e entrar com outra, mesmo com as travas desligadas.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { installFakeStorage } from '../testing/fakeStorage';
import { parentalService } from '../services/parentalService';
import { Settings } from './Settings';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined;

beforeEach(() => { installFakeStorage(); });
afterEach(cleanup);

describe('Configurações: o texto do PIN diz tudo que ele trava', () => {
    it('com PIN definido, a seção avisa que sair da conta e entrar com outra pedem o PIN sempre', async () => {
        await parentalService.set('1234');
        parentalService.setGates({ settings: false, leaveKids: false });
        render(<Settings />);
        await act(async () => { await Promise.resolve(); });
        const texto = document.querySelector('#sec-parental .settings-muted')?.textContent ?? '';
        expect(texto).toContain('Sair da conta e entrar com outra pedem o PIN sempre');
    });
});
