// @vitest-environment jsdom
//
// Minha Lista e Favoritos não rolavam com o foco (itens 9 e 75).
//
// As duas páginas só trocavam o índice focado: quem rola é o DOCUMENTO e o
// useTVNavigation dá preventDefault nas setas, então com 13 itens ou mais o
// card focado (e o que o OK e o 🔴 atingem) ficava fora da tela. Favoritos
// ainda tinha dois consertos que a Minha Lista já ganhara: reancorar o índice
// ao remover e mandar o foco para as abas quando a aba fica vazia.
//
// O teste monta as páginas DE VERDADE e dirige pelo teclado como o controle.
// O jsdom não faz layout: o que se confere é PARA QUAL card a página pediu a
// rolagem e com que alinhamento.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { storage } from '../services/storage';
import { FocusContext } from '../contexts/FocusContext';
import { Favorites } from './Favorites';
import { MyList } from './MyList';

const ESQUERDA = 37;
const CIMA = 38;
const DIREITA = 39;
const BAIXO = 40;
const VERMELHO = 403;

function tecla(keyCode: number): void {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
    });
}
const apertar = (keyCode: number, vezes: number) => { for (let i = 0; i < vezes; i++) tecla(keyCode); };

const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.cards-grid .card'));
const titulo = (card: Element | undefined | null) => card?.querySelector('.card-title')?.textContent ?? null;
const focado = () => document.querySelector<HTMLElement>('.cards-grid .card.tv-focused');

let pedidos: Array<{ card: HTMLElement; opcoes: ScrollIntoViewOptions | boolean | undefined }>;

beforeEach(() => {
    installFakeStorage();
    pedidos = [];
    // jsdom não implementa scrollIntoView: registra quem pediu e como
    Element.prototype.scrollIntoView = function (this: HTMLElement, opcoes?: ScrollIntoViewOptions | boolean) {
        pedidos.push({ card: this, opcoes });
    };
    document.documentElement.scrollTop = 0;
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const TELAS = [
    {
        nome: 'Minha Lista',
        guardar: (i: number) => storage.addWatchLater({ id: String(i), type: 'movie', title: `Titulo ${i}` }),
        montar: (setFocusZone: () => void = () => { /* não interessa */ }) => render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
                <MyList />
            </FocusContext.Provider>
        ),
    },
    {
        nome: 'Favoritos',
        guardar: (i: number) => storage.addFavorite({ id: String(i), type: 'movie', title: `Titulo ${i}` }),
        montar: (setFocusZone: () => void = () => { /* não interessa */ }) => render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
                <Favorites />
            </FocusContext.Provider>
        ),
    },
];

describe.each(TELAS)('$nome — a página acompanha o foco', ({ guardar, montar }) => {
    it('descer da 2ª fileira em diante leva o card focado ao meio da tela', () => {
        for (let i = 1; i <= 24; i++) guardar(i);
        montar();
        const todos = cards();
        expect(todos).toHaveLength(24);

        tecla(BAIXO); // 2ª fileira: card 7
        tecla(BAIXO); // 3ª fileira: card 13
        const alvo = focado();
        expect(titulo(alvo)).toBe(titulo(todos[12]));
        const ultimo = pedidos[pedidos.length - 1];
        expect(ultimo.card).toBe(alvo);
        // 'center': a barra de dicas é fixa no rodapé e cobriria 'nearest'
        expect(ultimo.opcoes).toEqual({ block: 'center' });
    });

    it('subir para as abas devolve a página ao topo', () => {
        for (let i = 1; i <= 24; i++) guardar(i);
        montar();
        apertar(BAIXO, 2);
        // a TV rolou; o jsdom não rola sozinho
        document.documentElement.scrollTop = 900;
        apertar(CIMA, 2); // volta à 1ª fileira
        expect(document.documentElement.scrollTop).toBe(0);

        document.documentElement.scrollTop = 900;
        tecla(CIMA); // 1ª fileira → abas
        expect(document.documentElement.scrollTop).toBe(0);
    });

    it('a rolagem não vaza: ao montar e ao sair a página volta ao topo', () => {
        for (let i = 1; i <= 24; i++) guardar(i);
        document.documentElement.scrollTop = 700; // veio de outra tela, rolada
        const { unmount } = montar();
        expect(document.documentElement.scrollTop).toBe(0);

        document.documentElement.scrollTop = 700;
        unmount();
        expect(document.documentElement.scrollTop).toBe(0);
    });
});

describe('Favoritos — os consertos de foco que a Minha Lista já tinha', () => {
    function montarFavoritos() {
        return render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
                <Favorites />
            </FocusContext.Provider>
        );
    }

    it('apagar os últimos itens com o 🔴 não deixa as setas mortas', async () => {
        for (let i = 1; i <= 30; i++) storage.addFavorite({ id: String(i), type: 'movie', title: `Titulo ${i}` });
        montarFavoritos();
        // foco no último card
        apertar(BAIXO, 4);
        apertar(DIREITA, 5);
        expect(titulo(focado())).toBe(titulo(cards()[29]));

        for (let n = 1; n <= 8; n++) {
            tecla(VERMELHO);
            await waitFor(() => expect(cards()).toHaveLength(30 - n));
        }
        // sobraram 22: o anel fica no último, e a seta para cima sai dele
        expect(titulo(focado())).toBe(titulo(cards()[21]));
        tecla(CIMA);
        expect(titulo(focado())).toBe(titulo(cards()[15]));
    });

    it('seta para baixo numa aba vazia devolve o foco às abas', () => {
        storage.addFavorite({ id: '1', type: 'movie', title: 'Filme' });
        montarFavoritos();
        tecla(CIMA); // para as abas
        apertar(DIREITA, 3); // Canais, vazia
        tecla(13);
        expect(document.querySelector('.tab.active')?.textContent).toContain('Canais');
        tecla(BAIXO);
        // sem o conserto nada ficava focado: nem card, nem aba
        expect(document.querySelector('.tabs-container .tv-focused')).not.toBeNull();
    });
});

describe.each(TELAS)('$nome — setas na grade (bordas)', ({ guardar, montar }) => {
    beforeEach(() => { for (let i = 1; i <= 8; i++) guardar(i); });

    it('← na borda esquerda de uma fileira sai da grade; no meio anda um card', () => {
        const setFocusZone = vi.fn();
        montar(setFocusZone);
        tecla(DIREITA);
        expect(titulo(focado())).toBe('Titulo 2');
        tecla(ESQUERDA);
        expect(titulo(focado())).toBe('Titulo 1');
        expect(setFocusZone).not.toHaveBeenCalled(); // no meio da fileira o foco fica na grade
        tecla(ESQUERDA); // borda: o foco vai para o menu lateral
        expect(setFocusZone).toHaveBeenCalledTimes(1);
        expect(setFocusZone).toHaveBeenCalledWith('sidebar');
    });

    it('← na borda da 2ª fileira também sai da grade', () => {
        const setFocusZone = vi.fn();
        montar(setFocusZone);
        tecla(BAIXO); // card 7, 1º da 2ª fileira
        expect(titulo(focado())).toBe('Titulo 7');
        tecla(DIREITA);
        tecla(ESQUERDA);
        expect(setFocusZone).not.toHaveBeenCalled();
        tecla(ESQUERDA);
        expect(setFocusZone).toHaveBeenCalledWith('sidebar');
    });

    it('← depois de remover o último card parte do card que o anel mostra', async () => {
        const setFocusZone = vi.fn();
        montar(setFocusZone);
        apertar(DIREITA, 7); // Titulo 8, último
        tecla(VERMELHO);
        await waitFor(() => expect(cards()).toHaveLength(7));
        // o anel foi reancorado no Titulo 7, 1º da 2ª fileira: ← sai para o menu
        // (a remoção já reancora o índice; o caso das setas partirem do índice
        // cru, que só aparece com dois 🔴 seguidos, é o teste seguinte)
        expect(titulo(focado())).toBe('Titulo 7');
        tecla(ESQUERDA);
        expect(setFocusZone).toHaveBeenCalledWith('sidebar');
    });

    // As setas partem do índice SANEADO (o que o anel mostra), não do cru: a
    // remoção é adiada 300 ms e, com dois 🔴 seguidos, o cru fica além do fim
    // da lista que a tela já mostra. Do cru, ← "andava" a partir de um card
    // que não existe e o anel parava um card antes do certo.
    it('← depois de dois 🔴 seguidos parte do card que o anel mostra', async () => {
        const setFocusZone = vi.fn();
        montar(setFocusZone);
        apertar(DIREITA, 7); // Titulo 8
        tecla(VERMELHO);
        tecla(ESQUERDA);
        tecla(VERMELHO);
        await waitFor(() => expect(cards()).toHaveLength(6));
        const aposRemover = titulo(focado());
        tecla(ESQUERDA);
        const esperado = cards().map(c => titulo(c));
        expect(esperado).toHaveLength(6);
        expect(titulo(focado()), `anel em ${aposRemover} e ← não o levou ao card anterior`)
            .toBe(esperado[esperado.indexOf(aposRemover) - 1]);
        expect(setFocusZone).not.toHaveBeenCalled();
    });

    it('↑ na primeira fileira vai para as abas, e ↓ volta ao primeiro card', () => {
        montar();
        tecla(CIMA);
        expect(focado()).toBeNull();
        expect(document.querySelector('.tabs-container .tv-focused')).not.toBeNull();
        tecla(BAIXO);
        expect(titulo(focado())).toBe('Titulo 1');
    });

    it('→ e ↓ no fim da lista não passam do último card', () => {
        montar();
        apertar(DIREITA, 20);
        expect(titulo(focado())).toBe('Titulo 8');
        tecla(BAIXO);
        expect(titulo(focado())).toBe('Titulo 8');
    });
});
