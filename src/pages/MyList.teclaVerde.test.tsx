// @vitest-environment jsdom
//
// T035 — na Minha Lista, o ▶ e o 🗑️ do card só existiam no hover. Ou seja,
// nunca: controle remoto não tem hover.
//
// O `.card-overlay` nasce com `opacity: 0` e a única regra que o revelava era
// `.mylist-page .card:hover .card-overlay`. Na TV os dois botões ficavam
// invisíveis a vida inteira, e o playItem() (o "Play direto do card") era
// código morto: OK no card SEMPRE abre a ficha, e tocar um filme salvo custava
// dois passos. Nenhuma tecla chegava no ▶.
//
// A correção: o card em FOCO mostra o overlay, e como os botões não recebem
// foco do D-pad, cada um leva a cor da tecla que faz a mesma coisa — 🔴 no 🗑️
// (que já existia) e 🟢 no ▶ (que passa a existir). O 🗑️ do mouse passa a
// fazer o mesmo que o 🔴: numa lista nomeada, tira só dela.
//
// O teste monta a Minha Lista DE VERDADE, injeta a folha REAL (o cascade é
// medido, não o texto do CSS) e dirige pelo teclado como o controle faz. Só o
// player e a ficha são de mentira: precisam só dizer que abriram.

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, cleanup, act, fireEvent } from '@testing-library/react';

// Único export de cada módulo que a Minha Lista usa
vi.mock('../components/MoviePlayer', () => ({
    MoviePlayer: ({ title, onClose }: { title: string; onClose: () => void }) => (
        <div className="player-de-filme-de-teste">
            <span className="player-de-filme-nome">{title}</span>
            <button className="player-de-filme-fechar" onClick={onClose}>fechar</button>
        </div>
    ),
}));
vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: ({ contentData, onClose }: { contentData: { name: string }; onClose: () => void }) => (
        <div className="ficha-de-teste">
            <span className="ficha-nome">{contentData.name}</span>
            <button className="ficha-fechar" onClick={onClose}>fechar</button>
        </div>
    ),
}));

import { installFakeStorage } from '../testing/fakeStorage';
import { storage } from '../services/storage';
import { listsService } from '../services/listsService';
import { MyList } from './MyList';

/** Dispara uma tecla como a TV dispara (keyCode; o `key` vem vazio no Tizen). */
function tecla(keyCode: number): void {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
    });
}
const CIMA = 38;
const DIREITA = 39;
const BAIXO = 40;
const OK = 13;
const VERDE = 404;
const AMARELO = 405;

const cardFocado = () => document.querySelector<HTMLElement>('.cards-grid .card.tv-focused');
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.cards-grid .card'));
const tituloDoCard = (card: Element | null) => card?.querySelector('.card-title')?.textContent ?? null;
const opacidadeDoOverlay = (card: Element) =>
    getComputedStyle(card.querySelector('.card-overlay') as HTMLElement).opacity;
const player = () => document.querySelector('.player-de-filme-nome')?.textContent ?? null;
const ficha = () => document.querySelector('.ficha-nome')?.textContent ?? null;
const slotFocado = () =>
    document.querySelector('.mylist-header .tv-focused, .tabs-container .tv-focused');

/** Anda com → até a aba cujo texto contém `nome`; falha alto se não existir. */
function focarAba(nome: string): void {
    const vistos: string[] = [];
    for (;;) {
        const atual = slotFocado()?.textContent?.trim() ?? '';
        if (atual.includes(nome)) return;
        vistos.push(atual);
        const antes = slotFocado();
        tecla(DIREITA);
        if (slotFocado() === antes) throw new Error(`não existe aba "${nome}"; slots: ${vistos.join(' | ')}`);
    }
}

beforeAll(() => {
    // O vitest não processa CSS (o `import './MyList.css'` vira módulo vazio):
    // a folha REAL entra no documento para o cascade existir.
    const folha = document.createElement('style');
    folha.textContent = readFileSync('src/pages/MyList.css', 'utf8');
    document.head.appendChild(folha);
    // Falha ALTO se a folha não casar: sem isto, "opacity 0 em todo card"
    // passaria por ausência de regra, não por causa dela.
    const regras = Array.from(folha.sheet?.cssRules ?? []).map(r => (r as CSSStyleRule).selectorText);
    expect(regras).toContain('.mylist-page .card-overlay');
});

beforeEach(() => {
    installFakeStorage();
    // jsdom não implementa scrollIntoView (a fileira de abas rola com o foco)
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
});

afterEach(async () => {
    vi.useRealTimers();
    cleanup();
    // Deixa terminar o que a página ainda tinha pendente antes do próximo teste
    await new Promise(r => setTimeout(r, 0));
});

describe('Minha Lista — o overlay do card existe na TV', () => {
    it('o card em FOCO mostra o 🗑️ e o ▶; os outros continuam limpos', () => {
        storage.addWatchLater({ id: '1', type: 'movie', title: 'Filme Um' });
        storage.addWatchLater({ id: '2', type: 'movie', title: 'Filme Dois' });
        render(<MyList />);

        const [primeiro, segundo] = cards();
        expect(cardFocado()).toBe(primeiro);
        expect(opacidadeDoOverlay(primeiro)).toBe('1');
        expect(opacidadeDoOverlay(segundo)).toBe('0');

        // O overlay acompanha o foco
        tecla(DIREITA);
        expect(cardFocado()).toBe(segundo);
        expect(opacidadeDoOverlay(segundo)).toBe('1');
        expect(opacidadeDoOverlay(primeiro)).toBe('0');
    });

    it('cada botão do overlay mostra a tecla colorida que faz a mesma coisa, e o rodapé ensina o 🟢', () => {
        storage.addWatchLater({ id: '1', type: 'movie', title: 'Filme Um' });
        render(<MyList />);

        const card = cardFocado();
        if (!card) throw new Error('nenhum card com foco');
        // Botão sem foco próprio e sem legenda seria afordância falsa
        expect(card.querySelector('.remove-btn')?.textContent).toContain('🔴');
        expect(card.querySelector('.play-btn')?.textContent).toContain('🟢');
        const rodape = Array.from(document.querySelectorAll('.mylist-hints span')).map(s => s.textContent);
        expect(rodape).toContain('🟢 Assistir');
    });
});

describe('Minha Lista — 🟢 assiste o item em foco', () => {
    it('num FILME, toca na hora, sem passar pela ficha', () => {
        storage.addWatchLater({ id: '1', type: 'movie', title: 'Filme Um' });
        storage.addWatchLater({ id: '2', type: 'movie', title: 'Filme Dois' });
        render(<MyList />);
        tecla(DIREITA);
        expect(tituloDoCard(cardFocado())).toBe('Filme Dois');

        tecla(VERDE);

        expect(player()).toBe('Filme Dois');
        expect(ficha()).toBeNull();
    });

    it('numa SÉRIE, abre a ficha (é lá que se escolhe o episódio) e o player de filme não abre', () => {
        storage.addWatchLater({ id: '7', type: 'series', title: 'Série Sete' });
        render(<MyList />);
        expect(tituloDoCard(cardFocado())).toBe('Série Sete');

        tecla(VERDE);

        expect(ficha()).toBe('Série Sete');
        expect(player()).toBeNull();
    });

    it('fechar o player devolve a página ao controle: o 🟢 toca de novo', () => {
        storage.addWatchLater({ id: '1', type: 'movie', title: 'Filme Um' });
        render(<MyList />);
        tecla(VERDE);
        expect(player()).toBe('Filme Um');

        act(() => { fireEvent.click(document.querySelector('.player-de-filme-fechar') as HTMLElement); });
        expect(player()).toBeNull();

        tecla(VERDE);
        expect(player()).toBe('Filme Um');
    });

    it('com o foco nas ABAS, o 🟢 não toca nada', () => {
        storage.addWatchLater({ id: '1', type: 'movie', title: 'Filme Um' });
        render(<MyList />);
        tecla(CIMA);
        expect(slotFocado()).not.toBeNull();
        expect(cardFocado()).toBeNull();

        tecla(VERDE);

        expect(player()).toBeNull();
        expect(ficha()).toBeNull();
    });

    it('com o painel "Adicionar a…" aberto, o 🟢 não toca por baixo dele', () => {
        storage.addWatchLater({ id: '1', type: 'movie', title: 'Filme Um' });
        if (!listsService.create('Clássicos')) throw new Error('não criou a lista');
        render(<MyList />);
        tecla(AMARELO);
        expect(document.querySelector('.mylist-destinos')).not.toBeNull();

        tecla(VERDE);

        expect(player()).toBeNull();
        expect(document.querySelector('.mylist-destinos')).not.toBeNull();
    });

    it('dentro de uma lista NOMEADA, toca o item da lista que está na tela', () => {
        storage.addWatchLater({ id: '1', type: 'movie', title: 'Filme Um' });
        const classicos = listsService.create('Clássicos');
        if (!classicos) throw new Error('não criou a lista');
        listsService.toggleItem(classicos.id, { id: '9', type: 'movie', title: 'Casablanca' });
        render(<MyList />);
        tecla(CIMA);
        focarAba('Clássicos');
        tecla(OK);
        tecla(BAIXO);
        expect(tituloDoCard(cardFocado())).toBe('Casablanca');

        tecla(VERDE);

        expect(player()).toBe('Casablanca');
    });
});

describe('Minha Lista — o 🗑️ do overlay faz o mesmo que o 🔴 da legenda', () => {
    it('numa lista NOMEADA, o clique no 🗑️ tira o item só dela; a lista padrão fica inteira', () => {
        storage.addWatchLater({ id: '9', type: 'movie', title: 'Casablanca' });
        const classicos = listsService.create('Clássicos');
        if (!classicos) throw new Error('não criou a lista');
        listsService.toggleItem(classicos.id, { id: '9', type: 'movie', title: 'Casablanca' });
        render(<MyList />);
        tecla(CIMA);
        focarAba('Clássicos');
        tecla(OK);
        tecla(BAIXO);
        const card = cardFocado();
        expect(tituloDoCard(card)).toBe('Casablanca');

        // O caminho antigo (removeItem) só apaga da lista padrão 300 ms depois
        // do clique: sem esvaziar os timers, "a padrão fica inteira" passaria
        // mesmo com o defeito de volta
        vi.useFakeTimers();
        act(() => { fireEvent.click(card?.querySelector('.remove-btn') as HTMLElement); });
        act(() => { vi.runAllTimers(); });
        vi.useRealTimers();

        expect(listsService.get(classicos.id)?.itens).toEqual([]);
        expect(storage.getWatchLater().map(item => item.title)).toEqual(['Casablanca']);
        // O clique não vaza pro card (que abriria a ficha)
        expect(ficha()).toBeNull();
    });
});
