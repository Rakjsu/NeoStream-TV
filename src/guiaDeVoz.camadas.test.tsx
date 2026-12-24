// @vitest-environment jsdom
//
// 🔊 Guia de Voz, segunda revisão: a fala errava em quatro lugares.
//  - ficha fechando (animação de saída) ainda é "a camada de cima": falava o
//    botão da ficha que acabou de sair, com o foco já no cartão;
//  - caixa "Adicionar a…" da Minha Lista: falava o cartão de trás;
//  - aviso de lembrete: nunca era falado (e fica fora do <main>);
//  - Login: Servidor, Usuário e Senha soavam iguais.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { lerFocado } from './services/guiaDeVoz';

function guiaDeVozLigado(): void {
    (window as unknown as { webapis?: unknown }).webapis = {
        tvinfo: { TvInfoMenuKey: { VOICE_GUIDE_KEY: 'K' }, getMenuValue: () => '1' },
    };
}
function falado(): string {
    act(() => { lerFocado(); });
    act(() => { vi.advanceTimersByTime(200); });
    return document.getElementById('ns-guia-de-voz')?.textContent ?? '';
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    guiaDeVozLigado();
});
afterEach(() => {
    cleanup();
    document.getElementById('ns-guia-de-voz')?.remove();
    (window as unknown as { webapis?: unknown }).webapis = undefined;
    vi.useRealTimers();
});

describe('Guia de Voz: camadas', () => {
    it('ficha fechando não é lida: fala o cartão da grade', () => {
        render(
            <>
                <main><div className="tv-focused">Beta</div></main>
                <div className="modal-backdrop closing"><button className="tv-focused">▶ Assistir Filme</button></div>
            </>,
        );
        expect(falado()).toBe('Beta');
    });

    it('com a ficha aberta (sem closing) fala o botão da ficha', () => {
        render(
            <>
                <main><div className="tv-focused">Beta</div></main>
                <div className="modal-backdrop"><button className="tv-focused">▶ Assistir Filme</button></div>
            </>,
        );
        expect(falado()).toBe('▶ Assistir Filme');
    });

    it('a caixa da Minha Lista fala a lista focada, não o cartão de trás', () => {
        render(
            <>
                <div className="mylist-overlay"><div className="mylist-overlay-painel"><div className="focused">📌 Familia</div></div></div>
                <main><div className="tv-focused">Padrao Um</div></main>
            </>,
        );
        expect(falado()).toBe('📌 Familia');
    });

    it('o aviso de lembrete é falado inteiro (programa e canal), mesmo fora do main', () => {
        render(
            <>
                <main><div className="tv-focused">🎬 0 Filmes</div></main>
                <div className="reminder-toast">
                    <span>🔔 Jogo da noite começa já em Canal 3</span>
                    <button className="tv-focused">▶ Assistir agora</button>
                </div>
                <div className="modal-backdrop"><button className="tv-focused">Fechar</button></div>
            </>,
        );
        const fala = falado();
        expect(fala).toContain('Jogo da noite começa já em Canal 3');
        expect(fala).toContain('Assistir agora');
    });

    it('no Login cada campo diz o próprio nome e a senha digitada não é lida', () => {
        render(
            <main>
                <div className="login-field">
                    <label>Senha</label>
                    <div className="login-input-wrap focused"><input defaultValue="segredo123" /><span>OK para editar</span></div>
                </div>
            </main>,
        );
        const fala = falado();
        expect(fala).toContain('Senha');
        expect(fala).toContain('OK para editar');
        expect(fala).not.toContain('segredo123');
    });
});
