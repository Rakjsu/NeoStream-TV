// @vitest-environment jsdom
//
// Favoritos repetia palavras (item 78): o botão dizia "Excluir Limpar Tudo" e
// os da tela vazia, "Filmes Explorar Filmes" e "Séries Explorar Séries". A
// Minha Lista usa ícone + texto; Favoritos passa a fazer igual.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { storage } from '../services/storage';
import { FocusContext } from '../contexts/FocusContext';
import { Favorites } from './Favorites';

const montar = () => render(
    <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
        <Favorites />
    </FocusContext.Provider>
);

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(cleanup);

describe('Favoritos — sem palavra repetida', () => {
    it('o botão de limpar diz só "Limpar Tudo", com ícone', () => {
        storage.addFavorite({ id: '1', type: 'movie', title: 'Filme' });
        montar();
        const texto = document.querySelector('.clear-btn')?.textContent ?? '';
        expect(texto).toContain('Limpar Tudo');
        expect(texto).not.toContain('Excluir');
    });

    it('a tela vazia sugere "Explorar Filmes" e "Explorar Séries" sem repetir o nome', () => {
        montar();
        const botoes = Array.from(document.querySelectorAll('.suggestion-btn')).map(b => b.textContent);
        expect(botoes).toEqual(['🎬Explorar Filmes', '📺Explorar Séries']);
    });
});
