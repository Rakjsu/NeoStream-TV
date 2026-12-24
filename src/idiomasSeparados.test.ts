// @vitest-environment jsdom
//
// O pacote da TV leva cada idioma num arquivo (scripts/idiomas-separados.mjs) e
// o tizen/index.html pede o do idioma salvo ANTES do app. Aqui roda o script de
// boot de verdade; o arquivo gerado é conferido em idiomasSeparados.arquivo.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { siglasSeparadas } from '../scripts/idiomas-separados.mjs';
import { metadadosDoIdioma } from './i18n';

const HTML = readFileSync(join(process.cwd(), 'tizen', 'index.html'), 'utf-8');

function abrirOApp(idioma?: string) {
    localStorage.clear();
    if (idioma) localStorage.setItem('neostream_settings', JSON.stringify({ language: idioma }));
    document.body.innerHTML = '<div id="boot-status"><strong id="boot-title"></strong><span id="boot-sub"></span></div><div id="root"></div>';
    for (const [, codigo] of HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(codigo)();
    return [...document.body.querySelectorAll('script')].map(s => ({ src: s.getAttribute('src')?.replace(/\?v=\d+$/, ''), async: s.async }));
}

describe('idiomas separados no pacote da TV', () => {
    it('todo idioma do app, fora o português, tem o seu arquivo', () => {
        expect(siglasSeparadas()).toEqual(Object.keys(metadadosDoIdioma).filter(sigla => sigla !== 'pt').sort());
    });

    it('com alemão salvo, o index.html pede os textos e depois o app, em ordem', () => {
        expect(abrirOApp('de')).toEqual([{ src: './assets/idioma-de.js', async: false }, { src: './assets/index.js', async: false }]);
        expect(document.getElementById('boot-title')?.textContent).toBe('NeoStream wird geladen');
    });

    it('em português, sem idioma salvo ou com um desconhecido, só o app', () => {
        for (const idioma of ['pt', undefined, 'fr', 'constructor']) {
            expect(abrirOApp(idioma)).toEqual([{ src: './assets/index.js', async: false }]);
            expect(document.getElementById('boot-title')?.textContent).toBe('Carregando NeoStream');
        }
    });
});
