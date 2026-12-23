// @vitest-environment jsdom
//
// Item 65: "Concluído" (keyCode 65376) e "Cancelar" (65385) do teclado nativo da
// TV não eram tratados: o campo seguia com o foco e as setas ficavam mortas.
// Na TV o event.key vem 'Unidentified'; só o keyCode identifica a tecla.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { Login } from './Login';
import { useTVNavigation } from '../hooks/useTVNavigation';

function teclaDaTv(alvo: Element | Window, keyCode: number): void {
    act(() => {
        alvo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode, bubbles: true, cancelable: true }));
    });
}
async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe.each([
    ['Concluído', 65376],
    ['Cancelar', 65385],
])('Login: %s do teclado da TV', (_nome, codigo) => {
    it('tira o foco do campo e a seta seguinte volta a andar', async () => {
        render(<Login onLoginSuccess={() => { /* não interessa */ }} onBack={() => { /* não interessa */ }} startBlank />);
        await esvaziarEfeitos();
        const campo = document.querySelector('.login-container input') as HTMLInputElement;

        teclaDaTv(window, 13); // OK no foco 0 abre o teclado
        await esvaziarEfeitos();
        expect(document.activeElement).toBe(campo);

        teclaDaTv(campo, codigo);
        await esvaziarEfeitos();
        expect(document.activeElement, 'o campo tinha que perder o foco').not.toBe(campo);

        teclaDaTv(window, 40); // seta para baixo
        await esvaziarEfeitos();
        const focados = Array.from(document.querySelectorAll('.login-input-wrap.focused'));
        expect(focados.length).toBe(1);
        expect(focados[0].querySelector('input')).not.toBe(campo);
    });
});

describe('useTVNavigation: Concluído dentro de um campo', () => {
    function Tela({ onEnter, onBack }: { onEnter: (deInput?: boolean) => void; onBack: () => void }) {
        const [n, setN] = useState(0);
        useTVNavigation({ onNavigate: () => setN(v => v + 1), onEnter, onBack });
        return <div><input data-testid="campo" /><span data-testid="n">{n}</span></div>;
    }

    it('65376 faz o papel do OK (fecha o campo e avisa que veio do campo)', () => {
        const onEnter = vi.fn(); const onBack = vi.fn();
        const { getByTestId } = render(<Tela onEnter={onEnter} onBack={onBack} />);
        const campo = getByTestId('campo') as HTMLInputElement;
        campo.focus();
        fireEvent.keyDown(campo, { key: 'Unidentified', keyCode: 65376 });
        expect(document.activeElement).not.toBe(campo);
        expect(onEnter).toHaveBeenCalledWith(true);
        expect(onBack).not.toHaveBeenCalled();
    });

    it('65385 só fecha o teclado: não é pedido de Voltar da tela', () => {
        const onEnter = vi.fn(); const onBack = vi.fn();
        const { getByTestId } = render(<Tela onEnter={onEnter} onBack={onBack} />);
        const campo = getByTestId('campo') as HTMLInputElement;
        campo.focus();
        fireEvent.keyDown(campo, { key: 'Unidentified', keyCode: 65385 });
        expect(document.activeElement).not.toBe(campo);
        expect(onEnter).not.toHaveBeenCalled();
        expect(onBack).not.toHaveBeenCalled();
    });
});
