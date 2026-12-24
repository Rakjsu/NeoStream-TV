// Guardas de CSS do "um só realce" que o jsdom não mede (cascata de verdade só no navegador).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ler = (p: string) => readFileSync(path.resolve(p), 'utf8').replace(/\r\n/g, '\n');

describe('categorias: o anel do foco é o de destaque', () => {
    const css = ler('src/components/CategoryMenu.css');
    it('a linha focada tem anel de 4px e NÃO cancela a animação de entrada (senão a linha que perde o foco some e reaparece)', () => {
        const bloco = css.match(/\.category-item\.tv-focused\s*\{([^}]*)\}/)?.[1] ?? '';
        expect(bloco).toMatch(/inset 0 0 0 4px/);
        expect(bloco).not.toMatch(/animation/);
    });
    it('no alto contraste o anel da categoria fica por dentro e sem scale (a lista rola e corta o de fora)', () => {
        const tema = ler('src/theme.css');
        expect(tema).toMatch(/\.category-item\.tv-focused,\s*html\[data-contrast="alto"\] \.context-item\.tv-focused\s*\{\s*outline-offset:\s*-5px !important/);
        const index = ler('src/index.css');
        const lista = index.match(/([^{}]*)\{\s*transform:\s*none;/g)?.join('\n') ?? '';
        expect(lista).toContain('.category-item.tv-focused');
    });
    it('Configurações: a linha sem realce não guarda o recuo do realce', () => {
        const s = ler('src/pages/Settings.css');
        expect(s).toMatch(/\.settings-page\.sem-foco \.settings-row\.settings-row-foco\s*\{[^}]*padding-left:\s*0[^}]*padding-right:\s*0/);
    });
    it('a categoria escolhida E focada troca borda e brilho amarelos pelo anel', () => {
        expect(css).toMatch(/\.category-item\.selected\.tv-focused\s*\{[^}]*border-color:\s*var\(--ns-accent\)[^}]*animation:\s*none/);
        expect(css).toMatch(/\.category-item\.selected\.tv-focused::before\s*\{[^}]*animation:\s*none/);
    });
});

describe('menu do botão amarelo: o realce não sai cortado', () => {
    it('o item focado não cresce (transform none) e o alto contraste desenha o anel por dentro', () => {
        const index = ler('src/index.css');
        const lista = index.match(/([^{}]*)\{\s*transform:\s*none;/g)?.join('\n') ?? '';
        expect(lista).toContain('.context-item.tv-focused');
        const tema = ler('src/theme.css');
        expect(tema).toMatch(/\.context-item\.tv-focused\s*\{\s*outline-offset:\s*-5px !important/);
    });
});
