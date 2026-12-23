// @vitest-environment jsdom
//
// Item 74: o botão Entrar focado só subia 2 px e a sombra ficava um pouco mais
// forte (sem anel), e o Voltar mudava de 8% para 12% de branco: a três metros
// não se via onde estava o foco. Os três botões têm de ter anel com vão escuro.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'Login.css'), 'utf-8');

describe('Login: anel de foco nos botões', () => {
    it.each(['login-btn-primary', 'login-btn-secondary', 'login-btn-lang'])('%s focado tem anel de accent com vão escuro', (classe) => {
        const el = document.createElement('style');
        el.textContent = css;
        document.head.appendChild(el);
        document.body.innerHTML = `<div class="login-buttons"><button class="login-btn ${classe} focused"></button></div>`;
        const sombra = getComputedStyle(document.querySelector('button') as Element).boxShadow;
        el.remove();
        expect(sombra).toMatch(/0 0 0 3px #0a0a0f/i);
        expect(sombra).toMatch(/0 0 0 7px rgba\(var\(--ns-accent-rgb\)/);
    });
});
