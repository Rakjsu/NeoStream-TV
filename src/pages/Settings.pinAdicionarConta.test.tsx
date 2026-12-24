// @vitest-environment jsdom
//
// 🔒 ➕ Adicionar (playlist) com PIN definido e a trava de entrada desligada
// deixava a criança entrar com OUTRA conta e, no Sair → "Esqueci o PIN", usar a
// senha dela para apagar o PIN. Agora o ➕ pede o PIN, como Sair e "Usar outro
// login". Também: os PinPrompt "Confirmar com o PIN" e "Criar PIN parental"
// se calam quando o aviso de lembrete toma o foco (uma tecla, uma ação).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { installFakeStorage } from '../testing/fakeStorage';
import { parentalService } from '../services/parentalService';
import { storage } from '../services/storage';
import { FocusContext } from '../contexts/FocusContext';
import { Settings } from './Settings';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}
if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => undefined;
}

const PIN = '4271';

beforeEach(() => {
    installFakeStorage();
    storage.saveCredentials({ url: 'http://prov.invalid', username: 'dono', password: 'senha-9' });
});
afterEach(() => cleanup());

function tecla(key: string): void {
    fireEvent.keyDown(window, { key });
}
async function assentar(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}
/** Desce até o ➕ Adicionar (último item da zona playlists). */
function irAoAdicionar(): void {
    for (let i = 0; i < 40 && !document.querySelector('.settings-option.focused')?.textContent?.includes('Adicionar'); i++) {
        tecla('ArrowDown');
    }
    expect(document.querySelector('.settings-option.focused')?.textContent).toContain('Adicionar');
}

describe('➕ Adicionar com PIN e a trava de entrada desligada', () => {
    it('pede o PIN antes de abrir o Login; PIN certo abre', async () => {
        expect(await parentalService.set(PIN)).toBe(true);
        expect(parentalService.setGates({ settings: false })).toBe(true);
        const onAdd = vi.fn();
        render(<Settings onAddPlaylist={onAdd} />);
        await assentar();
        irAoAdicionar();
        tecla('Enter');
        await assentar();
        expect(onAdd).not.toHaveBeenCalled();
        expect(screen.getByText(/PIN parental para entrar com outra conta/)).toBeTruthy();

        for (const d of PIN) tecla(d);
        await assentar(); await assentar();
        await vi.waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    });

    it('sem PIN, abre direto', async () => {
        const onAdd = vi.fn();
        render(<Settings onAddPlaylist={onAdd} />);
        await assentar();
        irAoAdicionar();
        tecla('Enter');
        await assentar();
        expect(onAdd).toHaveBeenCalledTimes(1);
    });
});

describe('PIN de dentro das Configurações com o foco no aviso de lembrete', () => {
    function comFoco(zona: 'content' | 'overlay') {
        return (
            <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => undefined }}>
                <Settings />
            </FocusContext.Provider>
        );
    }

    it('"Criar PIN parental" não ouve o controle quando o foco não é do conteúdo', async () => {
        const { rerender } = render(comFoco('content'));
        await assentar();
        for (let i = 0; i < 80 && !document.querySelector('.settings-row-foco .settings-value.focused')?.closest('#sec-parental'); i++) {
            tecla('ArrowDown');
        }
        tecla('Enter');
        await assentar();
        expect(screen.getByText(/Criar PIN parental/)).toBeTruthy();
        tecla('1');
        await assentar();
        const cheias = () => document.querySelectorAll('.pin-dot.filled, .pin-dot-filled').length;
        expect(cheias()).toBe(1);

        rerender(comFoco('overlay'));
        await assentar();
        tecla('2');
        await assentar();
        expect(cheias()).toBe(1);
    });
});
