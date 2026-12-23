// @vitest-environment jsdom
//
// Menu lateral: os nomes ficavam cortados e TV ao Vivo e Séries tinham o mesmo ícone.
// `.sidebar` tem 80px e `overflow: hidden` cortava o rótulo (que abre à direita
// do botão); o jsdom não faz layout, então o teste lê a regra de verdade.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { Sidebar } from './Sidebar';
import { FocusContext } from '../../contexts/FocusContext';

afterEach(() => { cleanup(); localStorage.clear(); });

function regra(css: string, seletor: string): string {
    const m = css.match(new RegExp('(?:^|\\n)' + seletor.replace('.', '\\.') + '\\s*\\{([^}]*)\\}'));
    return m ? m[1] : '';
}

describe('Sidebar — nomes e ícones', () => {
    const css = readFileSync('src/components/Sidebar/Sidebar.css', 'utf8');

    it('o contêiner de 80px não corta o rótulo que abre à direita', () => {
        expect(regra(css, '.sidebar')).not.toMatch(/overflow\s*:\s*hidden/);
    });

    it('o rótulo é legível a 3 metros (20px)', () => {
        expect(regra(css, '.tooltip-label')).toMatch(/font-size:\s*20px/);
    });

    it('nenhum ícone se repete entre os itens do menu', () => {
        const { container } = render(
            <FocusContext.Provider value={{ focusZone: 'sidebar', setFocusZone: vi.fn() }}>
                <Sidebar activeItem="home" onItemSelect={vi.fn()} onLogout={vi.fn()} onProfileClick={vi.fn()} focused />
            </FocusContext.Provider>
        );
        const icones = Array.from(container.querySelectorAll('.tooltip-emoji')).map(e => e.textContent);
        expect(icones.length).toBeGreaterThanOrEqual(8);
        expect(new Set(icones).size).toBe(icones.length);
    });
});
