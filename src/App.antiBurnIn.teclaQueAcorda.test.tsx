// @vitest-environment jsdom
//
// 🌙 A tecla que acorda a tela escura também executava a ação.
//
// Depois de 5 min parada a interface escurece (burnIn). A pessoa aperta OK só
// para ver a TV de novo; a tela clareava e a MESMA tecla seguia para o
// useTVNavigation: abria o item focado, ou, Voltar, armava a saída do app.
// Agora a primeira tecla só acende; a segunda faz o que sempre fez.
//
// Monta o App de verdade (Boas-vindas e Login reais) com o relógio falso.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { burnIn } from './services/burnIn';
import App from './App';

const OCIOSO = 5 * 60_000;

function tecla(key: string, keyCode: number, repeat = false): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, repeat, bubbles: true, cancelable: true })); });
}

const escura = () => document.documentElement.classList.contains('app-dimmed');

async function montarNasBoasVindas(): Promise<void> {
    localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt', autoPlay: true, preferredQuality: 'auto' }));
    localStorage.setItem('neostream_wizard_done', '1');
    render(<App />);
    await vi.waitFor(() => expect(document.querySelector('.welcome-container')).not.toBeNull());
    await act(async () => { await Promise.resolve(); });
}

function deixarParada(): void {
    act(() => { vi.advanceTimersByTime(OCIOSO); });
    expect(escura(), 'o burnIn não escureceu').toBe(true);
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

afterEach(() => {
    cleanup();
    burnIn.uninstall();
    document.documentElement.removeAttribute('data-playing');
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
});

describe('tecla que acorda a tela escurecida', () => {
    it('OK na tela escura só acende: não abre o Login; o segundo OK abre', async () => {
        await montarNasBoasVindas();
        deixarParada();

        tecla('Enter', 13);

        expect(escura()).toBe(false);
        expect(document.querySelector('.login-container')).toBeNull();
        expect(document.querySelector('.welcome-container')).not.toBeNull();

        tecla('Enter', 13);

        await vi.waitFor(() => expect(document.querySelector('.login-container')).not.toBeNull());
    });

    it('Voltar na tela escura só acende: não arma a saída do app', async () => {
        await montarNasBoasVindas();
        deixarParada();

        tecla('Escape', 10009);

        expect(escura()).toBe(false);
        expect(screen.queryByText(/Pressione Voltar de novo/)).toBeNull();

        tecla('Escape', 10009);

        expect(screen.getByText(/Pressione Voltar de novo/)).toBeTruthy();
    });

    it('quem SEGURA Voltar para acordar a tela: as repetições da mesma pressão também não armam a saída', async () => {
        await montarNasBoasVindas();
        deixarParada();

        tecla('Escape', 10009);
        tecla('Escape', 10009, true);
        tecla('Escape', 10009, true);
        tecla('Escape', 10009, true);

        expect(screen.queryByText(/Pressione Voltar de novo/)).toBeNull();

        // Soltou e apertou de novo: agora vale
        tecla('Escape', 10009);

        expect(screen.getByText(/Pressione Voltar de novo/)).toBeTruthy();
    });

    it('com a tela clara a tecla passa inteira (nada fica engolido à toa)', async () => {
        await montarNasBoasVindas();

        tecla('Enter', 13);

        await vi.waitFor(() => expect(document.querySelector('.login-container')).not.toBeNull());
    });

    it('com vídeo tocando (data-playing) a tela nunca fica escura para a tecla ser engolida', async () => {
        await montarNasBoasVindas();
        document.documentElement.setAttribute('data-playing', '');
        act(() => { vi.advanceTimersByTime(OCIOSO); });

        tecla('Enter', 13);

        await vi.waitFor(() => expect(document.querySelector('.login-container')).not.toBeNull());
    });

    it('acordar() acende sem tecla: é o que o aviso de lembrete usa', () => {
        burnIn.install();
        act(() => { vi.advanceTimersByTime(OCIOSO); });
        expect(escura()).toBe(true);

        burnIn.acordar();

        expect(escura()).toBe(false);
    });
});
