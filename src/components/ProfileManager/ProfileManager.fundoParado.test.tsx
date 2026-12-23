// @vitest-environment jsdom
//
// A tela de Perfis recompunha, para sempre, três camadas desfocadas (T051).
//
// Atrás de uma lista de três cartões, o ProfileManager.css desenhava três orbs
// de 300–400 px com `filter: blur(80px)` e `animation: pmOrbFloat 15s
// infinite` (translate + scale), e o título ainda balançava em laço com o
// `pmWave`. Enquanto a tela está aberta a TV recompõe essas camadas quadro a
// quadro — blur de raio grande é o efeito mais caro num Tizen de 1 GB — para
// servir de papel de parede a um gradiente que o `.pm-overlay` já pinta
// sozinho. De quebra, o keyframe sobrescrevia o `translate(-50%, -50%)` que
// centralizava o `.pm-orb-3`, então ele nem ficava no centro. O "Reduzir
// animações" (theme.css) já zerava o laço para quem liga a opção; o padrão,
// que é quem não liga, pagava.
//
// Teste comportamental: monta o componente de verdade com a folha de verdade
// e mede o cascade de cada elemento que a tela desenha, na lista e no
// formulário. Não importa em que classe a regra mora — nenhum elemento pode
// ficar com animação sem fim nem com blur, e o fundo continua sendo o
// gradiente do overlay.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { ProfileManager } from './ProfileManager';

// Sob jsdom o import.meta.url é http: o caminho parte do cwd (raiz do projeto).
const FOLHA = path.resolve('src/components/ProfileManager/ProfileManager.css');

const ENTER = { key: 'Enter', keyCode: 13 };
const DIREITA = { key: 'ArrowRight', keyCode: 39 };

/** O keydown nasce no elemento focado e sobe até o window (useTVNavigation). */
function apertar(tecla: { key: string; keyCode: number }): void {
    fireEvent.keyDown(document.activeElement ?? document.body, tecla);
}

let estilo: HTMLStyleElement | null = null;

const nada = (): void => { /* callback que o teste não observa */ };

/** A raiz que o componente desenha, já com a lista deste teste na tela. */
async function montar(): Promise<HTMLElement> {
    const { container } = render(<ProfileManager onClose={nada} />);
    // Espera a CONDIÇÃO final: o perfil padrão carregado na lista
    await screen.findByText('Principal');
    const raiz = container.firstElementChild as HTMLElement | null;
    if (!raiz) throw new Error('a tela de Perfis não desenhou nada');
    return raiz;
}

/** A raiz e tudo o que ela desenha. */
function elementosDa(raiz: HTMLElement): HTMLElement[] {
    return [raiz, ...Array.from(raiz.querySelectorAll<HTMLElement>('*'))];
}

/** Descrição curta para a mensagem de falha: tag + classes. */
function nome(el: Element): string {
    const classes = typeof el.className === 'string' ? el.className.trim() : '';
    return classes ? `${el.tagName.toLowerCase()}.${classes.split(/\s+/).join('.')}` : el.tagName.toLowerCase();
}

/** Animação que não termina: pelo shorthand ou pela propriedade longa. */
function animaSemFim(el: Element): boolean {
    const s = getComputedStyle(el);
    return /\binfinite\b/.test(s.animation ?? '') || /\binfinite\b/.test(s.animationIterationCount ?? '');
}

function emLaco(raiz: HTMLElement): string[] {
    return elementosDa(raiz).filter(animaSemFim).map(nome);
}

function desfocados(raiz: HTMLElement): string[] {
    return elementosDa(raiz)
        .filter(el => /blur\(/.test(getComputedStyle(el).filter ?? ''))
        .map(nome);
}

beforeAll(() => {
    estilo = document.createElement('style');
    estilo.textContent = readFileSync(FOLHA, 'utf8');
    document.head.appendChild(estilo);
    // Falha ALTO se a folha não parsear: mediria um cascade sem ela
    expect(estilo.sheet?.cssRules.length ?? 0).toBeGreaterThan(0);
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
});

afterEach(async () => {
    cleanup();
    // Deixa qualquer carga pendente do componente terminar antes do próximo teste
    await new Promise(r => setTimeout(r, 0));
    localStorage.clear();
});

afterAll(() => {
    estilo?.remove();
});

describe('tela de Perfis: fundo parado', () => {
    it('controle: o teste enxerga animação e filtro declarados na folha', async () => {
        // Sem isto, um jsdom que deixasse de expor `animation` ou `filter`
        // faria os testes de baixo passarem à toa, sem medir nada.
        const raiz = await montar();
        expect(raiz.classList.contains('pm-overlay')).toBe(true);
        expect(getComputedStyle(raiz).animation).toMatch(/pmFadeIn/);
        const sonda = document.createElement('div');
        sonda.className = 'sonda';
        sonda.style.filter = 'blur(4px)';
        sonda.style.animation = 'x 1s infinite';
        raiz.appendChild(sonda);
        expect(desfocados(raiz)).toContain('div.sonda');
        expect(emLaco(raiz)).toContain('div.sonda');
        sonda.remove();
    });

    it('nenhum elemento da lista anima em laço infinito', async () => {
        const raiz = await montar();
        expect(emLaco(raiz)).toEqual([]);
    });

    it('nenhum elemento da lista usa filter: blur', async () => {
        const raiz = await montar();
        expect(desfocados(raiz)).toEqual([]);
    });

    it('no formulário de novo perfil também não', async () => {
        const raiz = await montar();
        // Leva o foco do D-pad até o "+ Adicionar" (condição, não voltas fixas)
        const adicionar = () => screen.getByText('Adicionar Perfil').closest('.pm-add-card');
        for (let passos = 0; !adicionar()?.classList.contains('focused'); passos++) {
            if (passos > 20) throw new Error('o D-pad não chegou no + Adicionar');
            apertar(DIREITA);
        }
        apertar(ENTER);
        await screen.findByText('Novo Perfil');
        expect(raiz.querySelector('.pm-form')).not.toBeNull();
        expect({ laco: emLaco(raiz), blur: desfocados(raiz) }).toEqual({ laco: [], blur: [] });
    });

    it('o fundo continua sendo o gradiente do overlay', async () => {
        const raiz = await montar();
        expect(getComputedStyle(raiz).backgroundImage).toMatch(/linear-gradient/);
    });
});
