import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { metadadosDoIdioma } from '.';

/**
 * O README não pode prometer mais idiomas do que o app entrega (T094).
 *
 * Ele já vendeu "Portuguese, English, and Spanish language resources" com o app
 * quase todo em português. Hoje a frase é "the whole interface": quem garante
 * o INTEIRO é o textosSoltos.test.ts (texto cravado fora das tabelas reprova);
 * aqui se cobra que a lista de idiomas do README seja a do código.
 */

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const README = readFileSync(path.join(RAIZ, 'README.md'), 'utf8').replace(/\r\n/g, '\n');

const nomeEmIngles = new Intl.DisplayNames('en', { type: 'language' });
/** Os do app e alguns que ele não tem: citar um destes também é promessa. */
const CONHECIDOS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'ar', 'ja', 'ko', 'zh'];

describe('README x idiomas de verdade (T094)', () => {
    it('o item de idiomas cita todos os do app, e só eles', () => {
        const itens = README.split(/\n(?=- )/).filter(item => /\binterface in\b/.test(item));
        expect(itens).toHaveLength(1);
        const citados = CONHECIDOS.filter(sigla => itens[0].includes(nomeEmIngles.of(sigla) as string));
        expect(citados.sort()).toEqual(Object.keys(metadadosDoIdioma).sort());
    });
});

describe('README não crava número de testes (T094)', () => {
    // Todo PR acrescenta teste: um número fixo no README envelhece no PR seguinte
    // (estava "226" com centenas a mais na suíte).
    // Qualquer formato de badge do shields.io (rótulo-mensagem-cor): "tests-226",
    // "708-tests", "tests-708 passing"... A cor fica de fora (um hex pode ter dígito).
    it('no badge', () => {
        const badgesComNumeroDeTestes = (README.match(/img\.shields\.io\/badge\/[^)\s]*/g) ?? [])
            .map(url => decodeURIComponent(url.replace(/^img\.shields\.io\/badge\//, '')).split('-').slice(0, 2).join(' '))
            .filter(texto => /tests?\b/i.test(texto) && /\d/.test(texto));
        expect(badgesComNumeroDeTestes).toEqual([]);
    });

    // "226 tests", "708 Vitest tests", "1,024 unit tests"...
    it('no texto (tabela de portões)', () => {
        expect(README.match(/\b\d[\d,.]*\s+(?:[\w-]+\s+){0,2}tests?\b/gi)).toBeNull();
    });
});
