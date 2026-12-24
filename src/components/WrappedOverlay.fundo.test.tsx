// @vitest-environment jsdom
//
// 🏆 A retrospectiva deixava a página de trás aparecer: o fundo era só um
// degradê que começa com 35% de opacidade, sem cor sólida por baixo, e "Ponto
// de restauração" passava por trás de "NEOSTREAM WRAPPED". CSS não roda no
// jsdom, então o teste lê a regra (como o da Sidebar) e confere a marca que
// faz o AMOLED e o alto contraste pintarem de preto.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, cleanup } from '@testing-library/react';
import { WrappedOverlay } from './WrappedOverlay';

afterEach(cleanup);

const CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'WrappedOverlay.css'), 'utf-8');

describe('WrappedOverlay: fundo opaco', () => {
    it('a regra do fundo termina numa cor sólida, sem transparência por baixo', () => {
        const regra = /\.wrapped-overlay\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? '';
        const fundo = /background:\s*([^;]*);/.exec(regra)?.[1] ?? '';
        // O último item do background é a camada de baixo: tem de ser uma cor hex opaca
        expect(fundo.trim()).toMatch(/,\s*#[0-9a-f]{6}$/i);
    });

    it('a tela leva a marca ns-surface (AMOLED e alto contraste pintam de preto)', () => {
        const { container } = render(<WrappedOverlay onClose={() => undefined} />);
        expect(container.querySelector('.wrapped-overlay')?.classList.contains('ns-surface')).toBe(true);
    });

    it('a dica do rodapé é legível a 3 metros: 18px ou mais', () => {
        const tamanho = /\.wrapped-hint\s*\{[^}]*font-size:\s*(\d+)px/.exec(CSS)?.[1];
        expect(Number(tamanho)).toBeGreaterThanOrEqual(18);
    });
});
