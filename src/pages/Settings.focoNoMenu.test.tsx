// @vitest-environment jsdom
//
// Em Configurações, Voltar leva ao menu lateral e a opção da página continuava
// acesa: item do menu e opção com o mesmo anel de 4px na mesma cor. A página
// ganha a classe `sem-foco` quando o foco está no menu, e o CSS apaga o anel.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import { Settings } from './Settings';

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

afterEach(() => cleanup());

function montar(zona: FocusZone) {
    render(
        <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => { /* não interessa */ } }}>
            <Settings />
        </FocusContext.Provider>
    );
    return document.querySelector('.settings-page') as HTMLElement;
}

describe('Configurações: um só realce', () => {
    it('com o foco no menu lateral a página marca sem-foco', () => {
        expect(montar('sidebar').classList.contains('sem-foco')).toBe(true);
    });

    it('com o foco no conteúdo a página não marca sem-foco', () => {
        expect(montar('content').classList.contains('sem-foco')).toBe(false);
    });

    it('o CSS de sem-foco apaga o anel e o alto contraste', () => {
        const css = readFileSync(join(__dirname, 'Settings.css'), 'utf8');
        expect(css).toMatch(/\.settings-page\.sem-foco \.focused\s*\{[^}]*box-shadow:\s*none/);
        expect(css).toMatch(/html\[data-contrast="alto"\] \.settings-page\.sem-foco \.focused\s*\{[^}]*outline:\s*none !important/);
    });
});

describe('Configurações: nada aceso com o foco fora do conteúdo', () => {
    it('com um aviso por cima (zona overlay) a página também marca sem-foco', () => {
        expect(montar('overlay').classList.contains('sem-foco')).toBe(true);
    });

    it('sem-foco apaga a linha inteira, a borda do campo e o preto do botão no alto contraste', () => {
        const css = readFileSync(join(__dirname, 'Settings.css'), 'utf8').replace(/\r\n/g, '\n');
        expect(css).toMatch(/\.settings-page\.sem-foco \.settings-row\.settings-row-foco\s*\{[^}]*background:\s*none[^}]*box-shadow:\s*none/);
        expect(css).toMatch(/\.settings-page\.sem-foco \.settings-input\.focused[^{]*\{[^}]*border-color:\s*var\(--border-color\)/);
        expect(css).toMatch(/\.settings-page\.sem-foco \.settings-button\.primary\.focused\s*\{[^}]*border-color:\s*transparent/);
        expect(css).toMatch(/html\[data-contrast="alto"\] \.settings-page\.sem-foco \.settings-button\.primary\.focused\s*\{[^}]*background:\s*var\(--accent-gradient\)/);
    });
});
