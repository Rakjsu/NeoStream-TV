// @vitest-environment jsdom
//
// 🛡 Configurações: ações sem volta com um toque só, e respostas fora da tela.
//
// - 🔴 apagava servidor, usuário e senha da playlist focada na hora.
// - OK em "Ponto de restauração" voltava a tema, filtros e ajustes de semanas
//   atrás sem confirmar, e sem guardar o que havia antes.
// - O aviso ("A playlist ativa não pode ser removida", "memória cheia"...) era
//   escrito dentro da última seção, várias telas abaixo do foco.
// - Criar ou cancelar o PIN trocava a página inteira e a rolagem voltava ao topo.
//
// A página de verdade, dirigida pelo teclado como o controle remoto dirige.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { Settings } from './Settings';
import { playlistService } from '../services/playlistService';
import { configSnapshot } from '../services/configSnapshot';
import { setPerfilAtivo } from '../testing/fakeStorage';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}
// Seção onde a rolagem caiu, e o bloco pedido ao navegador
const rolagens: string[] = [];
const blocos: (string | undefined)[] = [];
Element.prototype.scrollIntoView = function (this: Element, arg?: boolean | ScrollIntoViewOptions) {
    rolagens.push((this.closest('[id^="sec-"]') ?? this).id);
    blocos.push(typeof arg === 'object' ? arg.block : undefined);
};

function tecla(key: string): void {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
const vermelho = () => tecla('ColorF0Red');

function duasPlaylists(): void {
    localStorage.setItem('neostream_playlists', JSON.stringify({
        activeId: 'a',
        playlists: [
            { id: 'a', alias: 'Provedor A', url: 'http://a.invalid', username: 'ua', password: 'pa', addedAt: 1 },
            { id: 'b', alias: 'Provedor B', url: 'http://b.invalid', username: 'ub', password: 'pb', addedAt: 2 },
        ],
    }));
}

/** Desce com o D-pad até a linha cujo valor está em foco. */
function descerAte(foco: () => boolean): void {
    for (let passos = 0; !foco(); passos++) {
        if (passos > 40) throw new Error('o D-pad não chegou');
        tecla('ArrowDown');
    }
}
const naLinha = (rotulo: RegExp) => () => {
    const valor = screen.getByText(rotulo).parentElement?.querySelector('.settings-value');
    return !!valor?.classList.contains('focused');
};
const irParaPlaylists = () => descerAte(() => !!document.querySelector('.settings-playlists .settings-option.focused'));

beforeEach(() => {
    localStorage.clear();
    rolagens.length = 0;
    blocos.length = 0;
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('🔴 na playlist', () => {
    it('só remove no segundo toque, e mexer no foco desarma', () => {
        duasPlaylists();
        render(<Settings />);
        irParaPlaylists();
        tecla('ArrowRight'); // Provedor B (a A é a ativa)

        vermelho();
        expect(playlistService.list()).toHaveLength(2);
        expect(screen.getByText('🔴 de novo remove')).toBeTruthy();

        // Foco foi e voltou: o "de novo" não vale mais
        tecla('ArrowRight'); tecla('ArrowLeft');
        vermelho();
        expect(playlistService.list(), 'o toque depois de mexer no foco só arma de novo').toHaveLength(2);

        vermelho();
        expect(playlistService.list().map(p => p.id)).toEqual(['a']);
    });

    it('o segundo 🔴 não apaga outra playlist que ganhou o foco', () => {
        duasPlaylists();
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'a',
            playlists: [
                { id: 'a', alias: 'A', url: 'http://a.invalid', username: 'u', password: 'p', addedAt: 1 },
                { id: 'b', alias: 'B', url: 'http://b.invalid', username: 'u', password: 'p', addedAt: 2 },
                { id: 'c', alias: 'C', url: 'http://c.invalid', username: 'u', password: 'p', addedAt: 3 },
            ],
        }));
        render(<Settings />);
        irParaPlaylists();
        tecla('ArrowRight'); // B
        vermelho();
        tecla('ArrowRight'); // C
        vermelho();
        expect(playlistService.list()).toHaveLength(3);
    });

    it('na playlist ativa o motivo aparece num aviso fixo, fora da última seção', () => {
        duasPlaylists();
        render(<Settings />);
        irParaPlaylists(); // começa na ativa
        vermelho();

        const aviso = screen.getByText('A playlist ativa não pode ser removida.');
        expect(aviso.getAttribute('role')).toBe('status');
        expect(aviso.closest('#sec-tmdb'), 'dentro de sec-tmdb o aviso saía várias telas abaixo').toBeNull();
        expect(playlistService.list()).toHaveLength(2);
    });

    it('o cartão focado mostra o gesto 🔴 e não desenha um ✕ que o controle não alcança', () => {
        duasPlaylists();
        render(<Settings />);
        irParaPlaylists();
        expect(screen.queryByText('🔴 remover'), 'a ativa não pode ser removida').toBeNull();
        tecla('ArrowRight');
        expect(screen.getByText('🔴 remover')).toBeTruthy();
        expect(document.querySelector('.playlist-remove')?.textContent).not.toContain('✕');
    });
});

describe('aviso fixo', () => {
    it('aparece como status e some sozinho', () => {
        vi.useFakeTimers();
        duasPlaylists();
        render(<Settings />);
        irParaPlaylists();
        vermelho();
        expect(screen.queryByRole('status')).toBeTruthy();
        act(() => { vi.advanceTimersByTime(3600); });
        expect(screen.queryByRole('status')).toBeNull();
    });
});

describe('ponto de restauração', () => {
    function comUmRetrato(): void {
        localStorage.setItem('neostream_theme_accent', 'azul');
        configSnapshot.take(); // retrato com o destaque azul
        localStorage.setItem('neostream_theme_accent', 'verde'); // mudou depois
    }

    it('o primeiro OK só arma; o segundo restaura e guarda o estado de antes', () => {
        comUmRetrato();
        const recarregar = vi.fn();
        Object.defineProperty(window, 'location', { value: { ...window.location, reload: recarregar }, configurable: true });
        vi.useFakeTimers();
        render(<Settings />);
        descerAte(naLinha(/^Ponto de restauração/));

        tecla('Enter');
        expect(localStorage.getItem('neostream_theme_accent')).toBe('verde');
        expect(screen.getByText('⚠️ OK de novo restaura')).toBeTruthy();

        tecla('Enter');
        expect(localStorage.getItem('neostream_theme_accent')).toBe('azul');
        // O que existia antes do OK virou o retrato mais novo: dá para voltar
        expect(configSnapshot.list()[0].data['neostream_theme_accent']).toBe('verde');
    });

    it('sair da linha desarma', () => {
        comUmRetrato();
        render(<Settings />);
        descerAte(naLinha(/^Ponto de restauração/));
        tecla('Enter');
        tecla('ArrowDown'); tecla('ArrowUp');
        tecla('Enter');
        expect(localStorage.getItem('neostream_theme_accent')).toBe('verde');
    });
});

describe('restore() com o retrato escolhido', () => {
    it('lê o escolhido antes de guardar o atual, mesmo com a lista cheia', () => {
        for (const cor of ['a1', 'a2', 'a3']) {
            localStorage.setItem('neostream_theme_accent', cor);
            configSnapshot.take();
        }
        // lista: [a3, a2, a1]; restaura o ÚLTIMO (a1) com a lista já nos 3
        localStorage.setItem('neostream_theme_accent', 'agora');
        expect(configSnapshot.restore(2)).toBeTruthy();
        expect(localStorage.getItem('neostream_theme_accent')).toBe('a1');
        expect(configSnapshot.list()[0].data['neostream_theme_accent']).toBe('agora');
    });
});

describe('PIN parental fecha e a página volta à linha focada', () => {
    it('cancelar a criação do PIN rola de volta para a seção do foco', () => {
        render(<Settings />);
        descerAte(naLinha(/^PIN de 4 dígitos/));
        tecla('Enter'); // abre o teclado do PIN: a página sai de cena
        rolagens.length = 0;
        tecla('XF86Back'); // cancela
        expect(rolagens).toContain('sec-parental');
    });
});

describe('Apagar dados diz de quem apaga', () => {
    it('favoritos: só do perfil ativo, pelo nome; a opção de todos os perfis é outra', () => {
        setPerfilAtivo('Kids');
        render(<Settings />);
        descerAte(naLinha(/^Apagar dados/));
        const linha = screen.getByText(/^Apagar dados/).parentElement as HTMLElement;
        const textoAtual = () => (linha.parentElement as HTMLElement).textContent ?? '';
        // Anda pelos grupos até achar o de favoritos
        for (let i = 0; i < 6 && !/Favoritos e Minha Lista/.test(linha.textContent ?? ''); i++) tecla('ArrowRight');
        expect(linha.textContent).toContain('só do perfil Kids');
        expect(textoAtual()).toContain('os outros perfis não mudam');
        for (let i = 0; i < 6 && !/TODOS os perfis/.test(linha.textContent ?? ''); i++) tecla('ArrowRight');
        expect(linha.textContent).toContain('TODOS os perfis');
        expect(linha.textContent).not.toContain('só do perfil');
    });
});

describe('Ligado e Desligado se distinguem, e o foco acende a linha', () => {
    it('cada estado leva a sua classe e a linha focada acende inteira', () => {
        render(<Settings />);
        descerAte(naLinha(/^Alto contraste$/));
        const linha = screen.getByText(/^Alto contraste$/).parentElement as HTMLElement;
        const valor = linha.querySelector('.settings-value') as HTMLElement;
        expect(linha.classList.contains('settings-row-foco')).toBe(true);
        expect(valor.textContent).toBe('Desligado');
        expect(valor.classList.contains('settings-value-desligado')).toBe(true);

        tecla('Enter');
        expect(valor.textContent).toBe('Ligado');
        expect(valor.classList.contains('settings-value-ligado')).toBe(true);
        expect(valor.classList.contains('settings-value-desligado')).toBe(false);

        tecla('ArrowDown');
        expect(linha.classList.contains('settings-row-foco')).toBe(false);
    });

    it('trava parental sem PIN diz que não tem efeito, sem trocar o "Ligado"', () => {
        render(<Settings />);
        expect(screen.getAllByText('sem efeito até criar o PIN')).toHaveLength(2);
    });
});

describe('segurar a tecla não confirma sozinho', () => {
    /** keydown repetido: o controle manda um por ~50 ms enquanto o botão está apertado. */
    const repetida = (key: string) => act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, repeat: true, bubbles: true, cancelable: true }));
    });

    it('🔴 segurado arma e para: não remove nenhuma playlist', () => {
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'a',
            playlists: ['a', 'b', 'c', 'd'].map((id, i) => ({
                id, alias: id.toUpperCase(), url: `http://${id}.invalid`, username: 'u', password: 'p', addedAt: i,
            })),
        }));
        render(<Settings />);
        irParaPlaylists();
        tecla('ArrowRight'); // B
        vermelho();
        for (let i = 0; i < 5; i++) repetida('ColorF0Red');
        expect(playlistService.list()).toHaveLength(4);
        vermelho(); // o segundo TOQUE de verdade confirma
        expect(playlistService.list().map(p => p.id)).toEqual(['a', 'c', 'd']);
    });

    it('OK segurado em Restaurar ponto só arma', () => {
        localStorage.setItem('neostream_theme_accent', 'azul');
        configSnapshot.take();
        localStorage.setItem('neostream_theme_accent', 'verde');
        render(<Settings />);
        descerAte(naLinha(/^Ponto de restauração/));
        tecla('Enter');
        for (let i = 0; i < 5; i++) repetida('Enter');
        expect(localStorage.getItem('neostream_theme_accent')).toBe('verde');
    });
});

describe('depois de restaurar, mais OK não desfazem', () => {
    it('quatro OK antes do reload deixam o retrato restaurado', () => {
        localStorage.setItem('neostream_theme_accent', 'azul');
        configSnapshot.take();
        localStorage.setItem('neostream_theme_accent', 'verde');
        Object.defineProperty(window, 'location', { value: { ...window.location, reload: vi.fn() }, configurable: true });
        vi.useFakeTimers();
        render(<Settings />);
        descerAte(naLinha(/^Ponto de restauração/));
        tecla('Enter'); tecla('Enter'); // restaura: azul
        tecla('Enter'); tecla('Enter'); // antes eram um novo par: voltava a verde
        expect(localStorage.getItem('neostream_theme_accent')).toBe('azul');
    });

    it('com a memória cheia não promete a volta do estado de antes', () => {
        localStorage.setItem('neostream_theme_accent', 'azul');
        configSnapshot.take();
        localStorage.setItem('neostream_theme_accent', 'verde');
        const setItem = Storage.prototype.setItem;
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, chave: string, valor: string) {
            if (chave === 'neostream_config_snapshots') throw new DOMException('cheio', 'QuotaExceededError');
            return setItem.call(this, chave, valor);
        });
        vi.useFakeTimers();
        render(<Settings />);
        descerAte(naLinha(/^Ponto de restauração/));
        tecla('Enter'); tecla('Enter');
        expect(screen.getByRole('status').textContent).toBe('Preferências restauradas. Recarregando…');
        vi.restoreAllMocks();
    });
});

describe('o aviso não contradiz a linha', () => {
    it('Apagar dados armado não solta aviso fixo em cima da própria linha', () => {
        render(<Settings />);
        descerAte(naLinha(/^Apagar dados/));
        tecla('Enter');
        expect(screen.getByText(/Pressione OK de novo para apagar/)).toBeTruthy();
        expect(screen.queryByRole('status')).toBeNull();
    });

    it('mexer no foco apaga o aviso da linha anterior', () => {
        duasPlaylists();
        render(<Settings />);
        irParaPlaylists(); // a ativa
        vermelho();
        expect(screen.getByRole('status').textContent).toContain('ativa não pode');
        tecla('ArrowRight');
        expect(screen.queryByRole('status')).toBeNull();
    });
});

describe('a linha focada é rolada para o meio da tela', () => {
    it('Buffer: o aviso do OK não cai em cima do valor novo', () => {
        render(<Settings />);
        descerAte(naLinha(/^Buffer \(/));
        expect(blocos[blocos.length - 1]).toBe('center');
    });
});
