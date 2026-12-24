import { describe, it, expect } from 'vitest';
import { letraDe } from './catalogExtras';

// A barra A-Z de Filmes e de Séries usa a mesma regra (item 88)
describe('letraDe — a letra da barra A-Z', () => {
    it.each([
        ['Matrix', 'M'],
        ['matrix', 'M'],
        ['Édipo Rei', 'E'],
        ['Ônibus 174', 'O'],
        ['9 Dias', '#'],
        ['¿Qué?', '#'],
        ['', '#'],
    ])('%s → %s', (nome, letra) => {
        expect(letraDe({ name: nome })).toBe(letra);
    });
});
