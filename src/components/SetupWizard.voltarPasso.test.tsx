// @vitest-environment jsdom
//
// Item 69: voltar um passo do assistente e apertar OK trocava a escolha já
// feita pela primeira opção (o foco nascia sempre na opção 0).
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { SetupWizard } from './SetupWizard';
import { themeService, ACCENT_IDS, BACKGROUND_IDS } from '../services/themeService';
import { a11yService, TEXT_SCALES } from '../services/a11yService';

function tecla(key: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('assistente: foco nasce na opção já escolhida', () => {
    it('escolher a 2a cor, avançar, voltar e dar OK mantém a cor', () => {
        const { container } = render(<SetupWizard onFinish={() => { /* não interessa */ }} />);
        tecla('Enter'); // fundo: confirma o padrão e avança para a cor
        tecla('ArrowRight');
        tecla('Enter'); // escolhe a 2a cor e avança para o tamanho
        const escolhida = ACCENT_IDS[1];
        expect(themeService.getAccent()).toBe(escolhida);

        tecla('XF86Back'); // Voltar do controle
        expect(container.querySelector('.wizard-title')?.textContent).toBe('Cor de destaque');
        tecla('Enter'); // "confirma e avança" sem mexer
        expect(themeService.getAccent()).toBe(escolhida);
    });

    it('reabrir o assistente com AMOLED e 130%: OK em tudo preserva as escolhas', () => {
        themeService.setBackground(BACKGROUND_IDS[BACKGROUND_IDS.length - 1]);
        a11yService.setTextScale(TEXT_SCALES[TEXT_SCALES.length - 1]);
        const fundo = themeService.getBackground();
        const escala = a11yService.getTextScale();
        const acento = themeService.getAccent();
        render(<SetupWizard onFinish={() => { /* não interessa */ }} />);
        tecla('Enter'); tecla('Enter'); tecla('Enter');
        expect(themeService.getBackground()).toBe(fundo);
        expect(themeService.getAccent()).toBe(acento);
        expect(a11yService.getTextScale()).toBe(escala);
    });
});
