// @vitest-environment jsdom
//
// Capas de Minha Lista e Favoritos (T079 e T061).
//
// As duas telas montavam `<img>` direto: `loading="lazy"` não existe no
// Chromium 69, então uma lista de 200 itens baixava e decodificava 200 capas
// na hora. E capa com URL morta (rotina em lista Xtream) desenhava o ícone de
// imagem quebrada em vez do placeholder da tela.
//
// O teste monta as telas DE VERDADE com um IntersectionObserver falso que ele
// controla (a TV tem o real, Chrome 51): só entra capa de card que o observer
// diz estar perto da tela, e capa que falha vira placeholder.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { storage } from '../services/storage';
import { FocusContext } from '../contexts/FocusContext';
import { Favorites } from './Favorites';
import { MyList } from './MyList';

class ObserverFalso {
    static vivos = new Set<ObserverFalso>();
    readonly alvos = new Set<Element>();
    private readonly callback: IntersectionObserverCallback;
    readonly opcoes: IntersectionObserverInit;
    constructor(callback: IntersectionObserverCallback, opcoes: IntersectionObserverInit = {}) {
        this.callback = callback;
        this.opcoes = opcoes;
        ObserverFalso.vivos.add(this);
    }
    observe(alvo: Element) { this.alvos.add(alvo); }
    unobserve(alvo: Element) { this.alvos.delete(alvo); }
    disconnect() { this.alvos.clear(); ObserverFalso.vivos.delete(this); }
    takeRecords(): IntersectionObserverEntry[] { return []; }
    avisar(alvos: Element[], dentro: boolean) {
        this.callback(alvos.map(alvo => ({ target: alvo, isIntersecting: dentro }) as IntersectionObserverEntry),
            this as unknown as IntersectionObserver);
    }
}

/** O navegador diz que estes cards estão (ou não) perto da tela. */
function janela(cards: Element[], dentro: boolean) {
    act(() => {
        for (const o of [...ObserverFalso.vivos]) {
            const meus = cards.filter(c => o.alvos.has(c));
            if (meus.length) o.avisar(meus, dentro);
        }
    });
}

const molduras = () => Array.from(document.querySelectorAll('.cards-grid .card-poster'));
const capas = () => Array.from(document.querySelectorAll('.cards-grid img')).filter(i => i.getAttribute('src'));

let original: unknown;
beforeEach(() => {
    installFakeStorage();
    ObserverFalso.vivos.clear();
    original = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = ObserverFalso;
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => {
    cleanup();
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = original;
});

const TELAS = [
    {
        nome: 'Minha Lista',
        guardar: (i: number, poster?: string) =>
            storage.addWatchLater({ id: String(i), type: 'movie', title: `Titulo ${i}`, poster }),
        montar: () => render(<MyList />),
    },
    {
        nome: 'Favoritos',
        guardar: (i: number, poster?: string) =>
            storage.addFavorite({ id: String(i), type: 'movie', title: `Titulo ${i}`, poster }),
        montar: () => render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
                <Favorites />
            </FocusContext.Provider>
        ),
    },
];

describe.each(TELAS)('$nome — capas', ({ guardar, montar }) => {
    it('nenhuma capa nasce antes de o card chegar perto da tela, e sai quando ele vai embora', () => {
        for (let i = 1; i <= 40; i++) guardar(i, `http://img.test/${i}.jpg`);
        montar();
        // Um observer só vigia a grade inteira, contra o viewport (a página rola)
        expect(ObserverFalso.vivos.size).toBe(1);
        expect([...ObserverFalso.vivos][0].alvos.size).toBe(40);
        expect([...ObserverFalso.vivos][0].opcoes.root ?? null).toBeNull();
        expect(capas()).toHaveLength(0);

        const [primeiro, segundo, ...resto] = molduras();
        janela([primeiro, segundo], true);
        expect(capas().map(i => i.getAttribute('src'))).toEqual(['http://img.test/1.jpg', 'http://img.test/2.jpg']);
        expect(resto.every(m => !m.querySelector('img'))).toBe(true);

        janela([primeiro], false);
        expect(capas().map(i => i.getAttribute('src'))).toEqual(['http://img.test/2.jpg']);
    });

    it('capa que o provedor não entrega vira o placeholder, não o ícone de imagem quebrada', () => {
        guardar(1, 'http://img.test/morta.jpg');
        guardar(2, 'http://img.test/boa.jpg');
        montar();
        janela(molduras(), true);
        expect(document.querySelectorAll('.poster-placeholder')).toHaveLength(0);

        const morta = capas().find(i => i.getAttribute('src')?.includes('morta'));
        act(() => { fireEvent.error(morta!); });

        const [m1, m2] = molduras();
        expect(m1.querySelector('img')).toBeNull();
        expect(m1.querySelector('.poster-placeholder')).not.toBeNull();
        // a outra capa segue intacta
        expect(m2.querySelector('img')?.getAttribute('src')).toBe('http://img.test/boa.jpg');
    });

    it('sem capa nenhuma já mostra o placeholder', () => {
        guardar(1);
        montar();
        expect(molduras()[0].querySelector('.poster-placeholder')).not.toBeNull();
    });
});
