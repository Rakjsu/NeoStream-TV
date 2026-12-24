// @vitest-environment jsdom
//
// Com muitas listas a fileira de abas passa da largura da tela. A aba focada
// era encostada na borda (inline 'nearest') e o overflow cortava o lado do
// anel. Agora ela vai ao centro, onde o anel cabe inteiro.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { storage } from '../services/storage';
import { installFakeStorage } from '../testing/fakeStorage';
import { MyList } from './MyList';

const tecla = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });

beforeEach(() => {
    installFakeStorage();
    storage.addWatchLater({ id: '1', type: 'movie', title: 'Item' });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Minha Lista: aba focada', () => {
    it('ao mover para outra aba, a aba rola para o centro e não para a borda', () => {
        const chamadas: Array<{ el: Element; arg: unknown }> = [];
        Element.prototype.scrollIntoView = function (this: Element, arg?: unknown) { chamadas.push({ el: this, arg }); };
        render(<MyList />);
        tecla('ArrowUp');
        tecla('ArrowRight');
        const abas = chamadas.filter(c => c.el.classList.contains('tab'));
        expect(abas.length).toBeGreaterThan(0);
        for (const c of abas) expect(c.arg).toMatchObject({ inline: 'center' });
    });
});
