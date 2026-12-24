// Guardas de CSS do "um só realce" que o jsdom não mede (cascata de verdade só no navegador).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ler = (p: string) => readFileSync(path.resolve(p), 'utf8').replace(/\r\n/g, '\n');

describe('categorias: o anel do foco é o de destaque', () => {
    const css = ler('src/components/CategoryMenu.css');
    it('a linha focada tem anel de 4px sem a animação que o vencia', () => {
        expect(css).toMatch(/\.category-item\.tv-focused\s*\{[^}]*inset 0 0 0 4px[^}]*animation:\s*none/);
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
