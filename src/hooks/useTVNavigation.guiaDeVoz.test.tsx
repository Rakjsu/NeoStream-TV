// @vitest-environment jsdom
//
// 🔊 Com o Guia de Voz da Samsung ligado o app andava em silêncio.
//
// O foco é só a classe `.tv-focused`; o leitor da TV lê foco real da página.
// Agora, depois de cada tecla de navegação, o texto do elemento focado vai
// para uma região aria-live invisível. Desligado, nada é criado.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useTVNavigation } from './useTVNavigation';
import { PinPrompt } from '../components/PinPrompt';

function Tela({ ativo = true }: { ativo?: boolean }) {
    useTVNavigation({ onNavigate: () => { /* a tela de verdade move o foco */ }, enabled: ativo });
    return (
        <>
            <nav><button className="tv-focused">Início</button></nav>
            <main>
                <button className="tv-focused" aria-label="Canal Globo, ao vivo">
                    <span>🔴</span> <span>Globo</span>
                </button>
                <button>Outro</button>
            </main>
        </>
    );
}

function TelaSemRotulo() {
    useTVNavigation({ onEnter: () => { /* nada */ } });
    return <button className="tv-focused">{'  Filmes \n  recentes '}</button>;
}

function guiaDeVoz(valor: string | null): void {
    (window as unknown as { webapis?: unknown }).webapis = valor === null ? undefined : {
        tvinfo: {
            TvInfoMenuKey: { VOICE_GUIDE_KEY: 'VOICE_GUIDE_KEY' },
            getMenuValue: (chave: string) => (chave === 'VOICE_GUIDE_KEY' ? valor : 'off'),
        },
    };
}

const regiao = () => document.getElementById('ns-guia-de-voz');

function tecla(key: string, keyCode: number): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
    cleanup();
    regiao()?.remove();
    guiaDeVoz(null);
    vi.useRealTimers();
});

describe('Guia de Voz', () => {
    it('ligado: depois da tecla, a região aria-live fala o foco da zona ativa (o último), pelo aria-label', () => {
        guiaDeVoz('on');
        render(<Tela />);

        tecla('ArrowDown', 40);
        // Ainda não: espera o render assentar
        expect(regiao()?.textContent ?? '').toBe('');
        act(() => { vi.advanceTimersByTime(200); });

        expect(regiao()?.getAttribute('aria-live')).toBe('assertive');
        expect(regiao()?.textContent).toBe('Canal Globo, ao vivo');
    });

    it('sem aria-label lê o texto do elemento, sem espaços sobrando', () => {
        guiaDeVoz('on');
        render(<TelaSemRotulo />);

        tecla('Enter', 13);
        act(() => { vi.advanceTimersByTime(200); });

        expect(regiao()?.textContent).toBe('Filmes recentes');
    });

    it('GUIA e INFO levam o foco a outra camada: o guia de voz fala também', () => {
        guiaDeVoz('on');
        render(<Tela />);

        tecla('Guide', 0);
        act(() => { vi.advanceTimersByTime(200); });

        expect(regiao()?.textContent).toBe('Canal Globo, ao vivo');
    });

    it('desligado: nenhuma região, nenhum timer', () => {
        guiaDeVoz('off');
        render(<Tela />);

        tecla('ArrowDown', 40);
        act(() => { vi.advanceTimersByTime(500); });

        expect(regiao()).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('fora da TV (sem webapis): nada', () => {
        guiaDeVoz(null);
        render(<Tela />);

        tecla('ArrowDown', 40);
        act(() => { vi.advanceTimersByTime(500); });

        expect(regiao()).toBeNull();
    });

    it('tecla que não mexe o foco não fala', () => {
        guiaDeVoz('on');
        render(<Tela />);

        tecla('a', 65);
        act(() => { vi.advanceTimersByTime(500); });

        expect(regiao()).toBeNull();
    });

    it('os botões só de símbolo do teclado de PIN têm nome para o leitor', () => {
        render(<PinPrompt title="PIN" onSubmit={async () => true} onCancel={() => { /* nada */ }} />);

        expect(document.querySelector('[aria-label="Apagar"]')?.textContent).toBe('⌫');
        expect(document.querySelector('[aria-label="Confirmar"]')?.textContent).toBe('✓');
    });
});
