// Item 49 — dois defeitos de CSS que só aparecem na tela: o coração preto sobre
// azul-escuro (o <button> herda cor do navegador) e o Assistir da ficha virando
// um oval verde-água quando a ficha abre na Minha Lista (a regra do card vazava).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const ler = (arquivo: string) => readFileSync(new URL(arquivo, import.meta.url), 'utf8');

function blocoDe(css: string, seletor: string): string {
    const inicio = css.indexOf(`\n${seletor} {`);
    expect(inicio, `bloco ${seletor}`).toBeGreaterThanOrEqual(0);
    return css.slice(inicio, css.indexOf('}', inicio));
}

describe('ficha — estilos', () => {
    it('o coração tem cor própria (branco) e fica vermelho quando favoritado', () => {
        const css = ler('./ContentDetailModal.css');
        expect(blocoDe(css, '.favorite-btn')).toMatch(/\n\s*color:\s*#fff/);
        expect(blocoDe(css, '.favorite-btn.active')).toMatch(/\n\s*color:\s*#ef4444/);
    });

    it('a regra do ▶ redondo da Minha Lista vale só no card, não no Assistir da ficha', () => {
        const css = ler('../pages/MyList.css');
        expect(css).not.toMatch(/\.mylist-page \.play-btn/);
        expect(css).toMatch(/\.mylist-page \.card-overlay \.play-btn/);
    });

    it('só o miolo rola; os botões ficam fora dele (nada some atrás do rodapé)', () => {
        const css = ler('./ContentDetailModal.css');
        expect(blocoDe(css, '.modal-corpo')).toMatch(/overflow-y:\s*auto/);
        expect(blocoDe(css, '.modal-content')).toMatch(/flex-direction:\s*column/);
        expect(blocoDe(css, '.modal-actions')).not.toMatch(/position:\s*sticky/);
    });
});
