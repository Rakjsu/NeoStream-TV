// @vitest-environment jsdom
//
// T074: no campo da chave TMDB o hook da página fica desligado durante a edição
// (ligado, o OK reabriria o teclado em laço) e o campo não tinha onKeyDown:
// OK, Concluído e Voltar não tinham quem os tratasse e a tela ficava presa.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { Settings } from './Settings';

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => { /* jsdom */ };

function tecla(key: string, keyCode?: number): void {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));
    });
}
const campo = () => document.getElementById('tmdb-key') as HTMLInputElement;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe.each([
    ['OK', { key: 'Enter', keyCode: 13 }],
    ['Concluído da TV', { key: 'Unidentified', keyCode: 65376 }],
    ['Cancelar da TV', { key: 'Unidentified', keyCode: 65385 }],
    ['Voltar do controle', { key: 'Unidentified', keyCode: 10009 }],
])('chave TMDB: %s dentro do campo', (_nome, evento) => {
    it('fecha o teclado e devolve as setas à página, sem reabrir o campo', async () => {
        render(<Settings onAddPlaylist={() => { /* não interessa */ }} />);
        await act(async () => { await Promise.resolve(); });
        act(() => { campo().focus(); });
        expect(document.activeElement).toBe(campo());
        expect(campo().className).toContain('focused');

        fireEvent.keyDown(campo(), evento);
        await act(async () => { await Promise.resolve(); });
        expect(document.activeElement, 'o campo tinha que perder o foco').not.toBe(campo());

        // A página voltou a ouvir o D-pad: ↑ sai da linha do campo
        tecla('ArrowUp', 38);
        await act(async () => { await Promise.resolve(); });
        expect(campo().className).not.toContain('focused');
        expect(document.activeElement).not.toBe(campo());
    });
});
