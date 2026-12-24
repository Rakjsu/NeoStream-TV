// @vitest-environment jsdom
//
// T044 — GUIA e INFO só chegam ao app da TV real se registradas em
// tizen.tvinputdevice, e o código numérico delas é a TV quem informa
// (getKey(nome).code): não se chuta número no código.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import App from './App';
import { useTVNavigation } from './hooks/useTVNavigation';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    delete (window as unknown as { tizen?: unknown }).tizen;
});

function Sonda({ aoAgir }: { aoAgir: (acao: string) => void }) {
    useTVNavigation({ onAction: aoAgir });
    return null;
}

function apertar(keyCode: number) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode, bubbles: true, cancelable: true })); });
}

describe('boot na TV Samsung', () => {
    it('registra GUIA e INFO e passa a entender o código que a TV informou', () => {
        const registerKey = vi.fn();
        const getKey = vi.fn((nome: string) => ({ name: nome, code: nome === 'Guide' ? 7781 : 7782 }));
        (window as unknown as { tizen: unknown }).tizen = { tvinputdevice: { registerKey, getKey } };
        const aoAgir = vi.fn();

        render(<App />);
        render(<Sonda aoAgir={aoAgir} />);

        expect(registerKey).toHaveBeenCalledWith('Guide');
        expect(registerKey).toHaveBeenCalledWith('Info');
        apertar(7781);
        apertar(7782);
        expect(aoAgir.mock.calls.map(c => c[0])).toEqual(['guide', 'info']);
    });

    it('modelo sem a tecla INFO: o registro das outras segue e o app sobe', () => {
        const registerKey = vi.fn((nome: string) => { if (nome === 'Info') throw new Error('sem a tecla'); });
        // getKey ausente neste modelo: sobra o nome da tecla
        (window as unknown as { tizen: unknown }).tizen = { tvinputdevice: { registerKey } };

        expect(() => render(<App />)).not.toThrow();

        expect(registerKey).toHaveBeenCalledWith('Guide');
        expect(registerKey).toHaveBeenCalledWith('MediaTrackNext');
    });
});
