// @vitest-environment jsdom
//
// A tela do player lida a 3 metros (auditoria, frente "tela").
//
// Cada teste monta o VideoPlayer DE VERDADE e aperta as teclas como a TV manda:
//  - 23: depois de pular pela barra, o OK devolve o foco aos botões e os
//    controles somem (antes ficavam por cima do filme até o fim);
//  - 27: com a lista de canais aberta, título e barra saem de cima dela;
//  - 28: no ao vivo o logo não vira poster do vídeo, aparece pequeno na tela
//    de carregando; na tela de erro só um foco fica aceso;
//  - 29/T122: número que não existe avisa, e acha variante agrupada;
//  - 38: o botão focado diz o nome e o estado;
//  - T119: CH+/CH− chegam pelo nome 'ChannelUp'/'ChannelDown';
//  - T123: o ✕ não é item da fileira de setas;
//  - T061: logo de rádio quebrado cai no 📻;
//  - 92: filme com mais de uma faixa de áudio, quando a TV as expõe.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { epgService } from '../../services/epgService';
import { VideoPlayer, type PlayerChannel } from './VideoPlayer';

const DURACAO = 600;

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(epgService, 'getChannelEpg').mockImplementation(() => new Promise(() => {}));
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.playing;
});

const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const tecla = (key: string, keyCode: number) => act(() => { fireEvent.keyDown(window, { key, keyCode }); });
const ok = () => tecla('Enter', 13);
const cima = () => tecla('ArrowUp', 38);
const baixo = () => tecla('ArrowDown', 40);
const esquerda = () => tecla('ArrowLeft', 37);
const direita = () => tecla('ArrowRight', 39);
const digitar = (n: string) => { for (const d of n) tecla('Unidentified', 48 + Number(d)); };

const barra = () => document.querySelector('.video-player-controls')!;
const barraVisivel = () => barra().classList.contains('visible');
const etiqueta = () => document.querySelector('.controls-etiqueta')?.textContent ?? null;
const focados = () => [...document.querySelectorAll('.video-player-container .focused')];

function video(): HTMLVideoElement {
    return document.querySelector('video') as HTMLVideoElement;
}

/** Filme com duração conhecida e tocando. */
function abrirFilme() {
    render(<VideoPlayer src="http://provedor.invalid/movie/1.mp4" title="Filme 1" contentType="movie" autoPlay onClose={() => {}} />);
    const v = video();
    let posicao = 0;
    Object.defineProperty(v, 'duration', { configurable: true, get: () => DURACAO });
    Object.defineProperty(v, 'currentTime', { configurable: true, get: () => posicao, set: (x: number) => { posicao = x; } });
    act(() => {
        v.dispatchEvent(new Event('durationchange'));
        v.dispatchEvent(new Event('play'));
        v.dispatchEvent(new Event('playing'));
    });
    return v;
}

const canais = (n: number): PlayerChannel[] =>
    Array.from({ length: n }, (_, i) => ({ stream_id: 1000 + i, num: i + 1, name: `Canal ${i + 1}` }));

function abrirAoVivo(extra: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) {
    const trocas: number[] = [];
    render(
        <VideoPlayer
            src="http://provedor.invalid/live/1.ts"
            title="Globo SP"
            isLive
            contentType="live"
            autoPlay
            channelList={canais(30)}
            currentChannelId={1000}
            onSwitchChannel={(id) => trocas.push(id)}
            onClose={() => {}}
            {...extra}
        />
    );
    return trocas;
}

describe('23 — barra de progresso não prende os controles na tela', () => {
    it('pular e dar OK devolve o foco aos botões e os controles somem em 3 s', () => {
        abrirFilme();
        cima();
        expect(document.querySelector('.progress-container.seek-focused')).not.toBeNull();
        direita();
        passar(500); // o pulo acumulado é aplicado
        ok();
        expect(document.querySelector('.progress-container.seek-focused')).toBeNull();
        passar(3100);
        expect(barraVisivel(), 'os controles continuaram na frente do filme').toBe(false);
    });

    it('OK com o pulo ainda pendente confirma o pulo e não pausa', () => {
        const v = abrirFilme();
        const pausas = vi.mocked(HTMLMediaElement.prototype.pause).mock.calls.length;
        cima();
        direita();
        ok();
        expect(v.currentTime).toBe(10);
        expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.calls.length).toBe(pausas);
        expect(document.querySelector('.progress-container.seek-focused')).toBeNull();
    });

    it('barra focada e parada: depois de 6 s devolve o foco e esconde', () => {
        abrirFilme();
        cima();
        passar(3100);
        expect(barraVisivel(), 'esconder antes do prazo deixaria o seek às cegas').toBe(true);
        passar(3000);
        expect(barraVisivel()).toBe(false);
        expect(document.querySelector('.progress-container.seek-focused')).toBeNull();
    });
});

describe('23 — ⏩ segurado na barra não prende os controles', () => {
    it('com o pulo pendente quando o prazo vence, os controles ainda somem depois', () => {
        abrirFilme();
        cima();
        passar(3000);
        for (let i = 0; i < 40; i++) { tecla('MediaFastForward', 417); passar(100); }
        passar(3600000);
        expect(barraVisivel(), 'os controles ficaram na frente do filme').toBe(false);
    });

    it('um ⏩ perto do fim do prazo também some depois', () => {
        abrirFilme();
        cima();
        passar(5700);
        tecla('MediaFastForward', 417);
        passar(3600000);
        expect(barraVisivel()).toBe(false);
    });
});

describe('27 — lista de canais do player', () => {
    it('mostra 12 linhas e tira título e barra de cima da lista', () => {
        abrirAoVivo();
        expect(document.querySelector('.video-player-title')).not.toBeNull();
        act(() => { fireEvent.click(document.querySelector('button[title="Lista de canais"]')!); });
        expect(document.querySelector('.zap-overlay')).not.toBeNull();
        expect(document.querySelectorAll('.zap-item').length).toBe(12);
        expect(document.querySelector('.video-player-title')).toBeNull();
        expect(barraVisivel()).toBe(false);
        // Cada seta reacendia a barra: com a lista aberta ela continua fora
        baixo();
        expect(barraVisivel()).toBe(false);
        // Fechar a lista traz a barra de volta
        esquerda();
        expect(barraVisivel()).toBe(true);
        expect(document.querySelector('.video-player-title')).not.toBeNull();
    });
});

describe('28 — ao abrir o canal', () => {
    it('o logo não é poster do vídeo: aparece pequeno junto do "Carregando..."', () => {
        abrirAoVivo({ poster: 'http://img.invalid/logo.png' });
        expect(video().getAttribute('poster')).toBeNull();
        const tela = document.querySelector('.video-player-loading')!;
        expect(tela.querySelector('img.loading-logo')?.getAttribute('src')).toBe('http://img.invalid/logo.png');
        expect(tela.textContent).toContain('Globo SP');
        expect(tela.textContent).toContain('Carregando...');
    });

    it('engasgo no meio do canal mostra só o anel, sem o logo por cima da imagem', () => {
        abrirAoVivo({ poster: 'http://img.invalid/logo.png' });
        act(() => { video().dispatchEvent(new Event('playing')); });
        passar(60000);
        act(() => { video().dispatchEvent(new Event('waiting')); });
        const tela = document.querySelector('.video-player-loading')!;
        expect(tela).not.toBeNull();
        expect(tela.querySelector('img.loading-logo')).toBeNull();
        expect(tela.textContent).not.toContain('Globo SP');
    });

    it('logo quebrado vira 📺 em vez do ícone de imagem quebrada', () => {
        abrirAoVivo({ poster: 'http://img.invalid/morto.png' });
        act(() => { fireEvent.error(document.querySelector('img.loading-logo')!); });
        expect(document.querySelector('img.loading-logo')).toBeNull();
        expect(document.querySelector('.loading-logo-fallback')?.textContent).toBe('📺');
    });

    it('filme e série continuam com o poster no vídeo', () => {
        render(<VideoPlayer src="http://provedor.invalid/movie/1.mp4" title="F" contentType="movie" poster="http://img.invalid/capa.jpg" />);
        expect(video().getAttribute('poster')).toBe('http://img.invalid/capa.jpg');
    });

    it('arquivo do programa recebe o logo pela prop própria, sem virar poster', () => {
        render(<VideoPlayer src="http://provedor.invalid/timeshift/1.ts" title="⏮ Jornal" logo="http://img.invalid/logo.png" autoPlay />);
        expect(video().getAttribute('poster')).toBeNull();
        expect(document.querySelector('img.loading-logo')).not.toBeNull();
    });

    it('com erro na tela só um foco fica aceso (o Tentar de novo)', () => {
        abrirAoVivo({ src: 'http://provedor.invalid/live/1.ts' });
        const v = video();
        Object.defineProperty(v, 'error', { configurable: true, get: () => ({ code: 4 }) });
        act(() => { v.dispatchEvent(new Event('error')); });
        passar(1000);
        expect(document.querySelector('.video-player-error')).not.toBeNull();
        expect(document.querySelectorAll('.control-btn.focused').length).toBe(0);
    });
});

describe('29 / T122 — número que não existe', () => {
    it('avisa "Canal 402 não está nesta lista" por um instante e some', () => {
        const trocas = abrirAoVivo();
        digitar('402');
        passar(1400);
        expect(document.querySelector('.digit-osd')?.textContent).toBe('Canal 402 não está nesta lista');
        expect(trocas).toEqual([]);
        passar(1600);
        expect(document.querySelector('.digit-osd')).toBeNull();
    });

    it('acha o número entre as variantes agrupadas e troca para ela', () => {
        const variante: PlayerChannel = { stream_id: 7777, num: 402, name: 'Canal 402 HD' };
        const trocas = abrirAoVivo({ variantesDaLista: [variante] });
        digitar('402');
        passar(1400);
        expect(trocas).toEqual([7777]);
        expect(document.querySelector('.digit-osd')).toBeNull();
    });

    it('com a lista aberta, a variante agrupada não é dada como inexistente e o OK troca', () => {
        const variante: PlayerChannel = { stream_id: 7777, num: 402, name: 'Canal 402 HD' };
        const trocas = abrirAoVivo({ variantesDaLista: [variante] });
        act(() => { fireEvent.click(document.querySelector('button[title="Lista de canais"]')!); });
        digitar('402');
        passar(1400);
        expect(document.querySelector('.digit-osd')?.textContent).not.toContain('não');
        expect(trocas).toEqual([]);
        ok();
        expect(trocas).toEqual([7777]);
        expect(document.querySelector('.zap-overlay')).toBeNull();
    });

    it('com a lista aberta, digitar a variante e dar OK logo troca para ela', () => {
        const variante: PlayerChannel = { stream_id: 7777, num: 402, name: 'Canal 402 HD' };
        const trocas = abrirAoVivo({ variantesDaLista: [variante] });
        act(() => { fireEvent.click(document.querySelector('button[title="Lista de canais"]')!); });
        digitar('402');
        ok();
        expect(trocas).toEqual([7777]);
    });

    it('número da própria lista continua trocando', () => {
        const trocas = abrirAoVivo();
        digitar('7');
        passar(1400);
        expect(trocas).toEqual([1006]);
    });
});

describe('38 — cada botão diz o nome e o estado quando focado', () => {
    it('etiqueta acompanha o botão focado, com o estado', () => {
        abrirAoVivo();
        act(() => { video().dispatchEvent(new Event('play')); });
        expect(etiqueta()).toBe('Pausar');
        direita();
        expect(etiqueta(), 'sem qualidade, áudio nem legendas a etiqueta não promete').toBe('Opções');
        direita();
        expect(etiqueta()).toBe('Lista de canais');
        direita();
        expect(etiqueta()).toBe('Timer de desligamento: desligado');
        ok();
        expect(etiqueta()).toMatch(/^Timer de desligamento: 30 min$/);
        direita();
        expect(etiqueta()).toBe('Proporção da imagem: Original');
        ok();
        expect(etiqueta()).toBe('Proporção da imagem: Esticar');
    });

    it('com a lista ou o menu abertos a etiqueta não aparece', () => {
        abrirAoVivo();
        direita();
        ok();
        expect(document.querySelector('.quality-menu')).not.toBeNull();
        expect(etiqueta()).toBeNull();
    });
});

describe('38 — etiqueta só nomeia botão que está na tela', () => {
    it('no filme o ⚙ sem faixas diz só "Opções" e a etiqueta de episódio é de episódio', () => {
        abrirFilme();
        direita();
        expect(etiqueta()).toBe('Opções');
    });

    it('arquivo do programa chama ⏮/⏭ de programa', () => {
        abrirAoVivo({ logo: 'http://img.invalid/l.png', src: 'http://provedor.invalid/timeshift/1.ts', isLive: false, contentType: 'movie', canGoPrevious: true, canGoNext: true, onNextEpisode: () => {}, onPreviousEpisode: () => {} } as never);
        esquerda();
        expect(etiqueta()).toBe('Programa anterior');
    });
});

describe('T119 — CH+/CH− pelo nome da tecla', () => {
    it('ChannelUp e ChannelDown trocam de canal mesmo com keyCode zerado', () => {
        const trocas = abrirAoVivo();
        tecla('ChannelDown', 0);
        passar(700);
        expect(trocas).toEqual([1001]);
        tecla('ChannelUp', 0);
        passar(700);
        expect(trocas).toEqual([1001, 1029]);
    });
});

describe('T123 — o ✕ não é item da fileira de setas', () => {
    it('← a partir do play fica no play (nenhum foco salta para o canto do ✕)', () => {
        render(<VideoPlayer src="http://provedor.invalid/movie/1.mp4" title="F" contentType="movie" autoPlay onClose={() => {}} />);
        esquerda();
        esquerda();
        expect(document.querySelector('.video-player-close.focused')).toBeNull();
        expect(focados().length).toBe(1);
        expect(etiqueta()).toBe('Reproduzir');
    });
});

describe('T061 — logo de rádio quebrado', () => {
    it('cai no 📻 em vez do ícone de imagem quebrada', () => {
        abrirAoVivo({ isRadio: true, poster: 'http://img.invalid/morta.png' });
        act(() => { fireEvent.error(document.querySelector('img.radio-logo')!); });
        expect(document.querySelector('img.radio-logo')).toBeNull();
        expect(document.querySelector('.radio-logo-fallback')?.textContent).toBe('📻');
    });
});

describe('92 — faixas de áudio de filme', () => {
    function faixas(n: number) {
        const lista: Array<{ enabled: boolean; label: string; language: string }> =
            Array.from({ length: n }, (_, i) => ({ enabled: i === 0, label: i === 0 ? 'Dublado' : 'Original', language: i === 0 ? 'por' : 'eng' }));
        return Object.assign(lista, { addEventListener: () => {}, removeEventListener: () => {} });
    }

    it('com mais de uma faixa o menu ganha "Áudio" e a escolha liga a faixa', () => {
        const lista = faixas(2);
        Object.defineProperty(HTMLMediaElement.prototype, 'audioTracks', { configurable: true, get: () => lista });
        try {
            abrirFilme();
            act(() => { video().dispatchEvent(new Event('loadedmetadata')); });
            direita(); // ⚙
            ok();
            const itens = [...document.querySelectorAll('.quality-menu-item')].map(e => e.textContent);
            expect(itens.some(t => t?.startsWith('Áudio'))).toBe(true);
            ok(); // Qualidade não existe: a primeira linha é Áudio
            const faixasNoMenu = [...document.querySelectorAll('.quality-menu-item')].map(e => e.textContent);
            expect(faixasNoMenu[0]).toContain('Dublado');
            expect(faixasNoMenu[1]).toContain('Original');
            baixo();
            ok();
            expect(lista[0].enabled).toBe(false);
            expect(lista[1].enabled).toBe(true);
        } finally {
            delete (HTMLMediaElement.prototype as unknown as { audioTracks?: unknown }).audioTracks;
        }
    });

    it('sem audioTracks (Chrome, TV antiga) o menu segue sem "Áudio" e nada quebra', () => {
        abrirFilme();
        act(() => { video().dispatchEvent(new Event('loadedmetadata')); });
        direita();
        ok();
        const itens = [...document.querySelectorAll('.quality-menu-item')].map(e => e.textContent);
        expect(itens.some(t => t?.startsWith('Áudio'))).toBe(false);
    });

    it('uma faixa só não vira menu', () => {
        const lista = faixas(1);
        Object.defineProperty(HTMLMediaElement.prototype, 'audioTracks', { configurable: true, get: () => lista });
        try {
            abrirFilme();
            act(() => { video().dispatchEvent(new Event('loadedmetadata')); });
            direita();
            ok();
            const itens = [...document.querySelectorAll('.quality-menu-item')].map(e => e.textContent);
            expect(itens.some(t => t?.startsWith('Áudio'))).toBe(false);
        } finally {
            delete (HTMLMediaElement.prototype as unknown as { audioTracks?: unknown }).audioTracks;
        }
    });
});

// ---------------------------------------------------------------------------
// Ajuste da revisão: o OK só faz o que está na tela
// ---------------------------------------------------------------------------
const VARIANTE: PlayerChannel = { stream_id: 7777, num: 402, name: 'Canal 402 HD' };
const tocando = () => {
    Object.defineProperty(video(), 'paused', { configurable: true, get: () => false });
    act(() => { video().dispatchEvent(new Event('play')); video().dispatchEvent(new Event('playing')); });
};
const falhar = (code: number) => {
    const v = video();
    Object.defineProperty(v, 'error', { configurable: true, get: () => ({ code }) });
    act(() => { v.dispatchEvent(new Event('error')); });
};
const abrirLista = () => act(() => { fireEvent.click(document.querySelector('button[title="Lista de canais"]')!); });
const osd = () => document.querySelector('.digit-osd')?.textContent ?? null;

describe('29 — variante digitada com a lista aberta: o OK só troca enquanto o aviso está na tela', () => {
    it('o aviso fica aceso até a próxima tecla, e o OK troca para a variante', () => {
        const trocas = abrirAoVivo({ variantesDaLista: [VARIANTE] });
        abrirLista();
        digitar('402');
        passar(1400);
        passar(60000);
        expect(osd()).toContain('402');
        expect(osd()).toContain('OK troca');
        ok();
        expect(trocas).toEqual([7777]);
    });

    it('digitar depois o número da própria linha acesa: o OK abre a linha, não a variante', () => {
        const trocas = abrirAoVivo({ variantesDaLista: [VARIANTE] });
        abrirLista();
        digitar('402');
        passar(1400);
        digitar('1');
        passar(1500);
        expect(osd()).toBeNull();
        ok();
        expect(trocas).toEqual([1000]);
    });

    it('digitar depois um número inexistente: o OK não abre a variante', () => {
        const trocas = abrirAoVivo({ variantesDaLista: [VARIANTE] });
        abrirLista();
        digitar('402');
        passar(1400);
        digitar('999');
        passar(1400);
        expect(osd()).toBe('Canal 999 não está nesta lista');
        ok();
        expect(trocas).toEqual([1000]);
    });

    it('seta no topo da lista (sem mudar a linha) cancela o OK troca', () => {
        const trocas = abrirAoVivo({ variantesDaLista: [VARIANTE] });
        abrirLista();
        digitar('402');
        passar(1400);
        cima();
        expect(osd()).toBeNull();
        ok();
        expect(trocas).toEqual([1000]);
    });

    it('CH− na lista cancela o OK troca', () => {
        const trocas = abrirAoVivo({ variantesDaLista: [VARIANTE] });
        abrirLista();
        digitar('402');
        passar(1400);
        tecla('ChannelDown', 428);
        expect(osd()).toBeNull();
        ok();
        expect(trocas).toHaveLength(1);
        expect(trocas).not.toContain(7777);
    });

    it('fechar com Voltar e reabrir a lista: sem aviso, e o OK abre a linha acesa', () => {
        const trocas = abrirAoVivo({ variantesDaLista: [VARIANTE] });
        abrirLista();
        digitar('402');
        passar(1400);
        tecla('Escape', 27);
        abrirLista();
        expect(osd()).toBeNull();
        ok();
        expect(trocas).toEqual([1000]);
    });

    it('← fecha a lista e leva o aviso junto', () => {
        abrirAoVivo({ variantesDaLista: [VARIANTE] });
        abrirLista();
        digitar('402');
        passar(1400);
        esquerda();
        expect(document.querySelector('.zap-overlay')).toBeNull();
        expect(osd()).toBeNull();
    });
});

describe('29 — número digitado com a lista fechada', () => {
    it('o banner mostra o número da variante que abriu, não o do representante', () => {
        const trocas: number[] = [];
        const lista = canais(30);
        const props = {
            isLive: true, contentType: 'live', autoPlay: true, channelList: lista,
            variantesDaLista: [VARIANTE] as PlayerChannel[], onSwitchChannel: (id: number) => { trocas.push(id); }, onClose: () => {},
        } as const;
        const { rerender } = render(<VideoPlayer {...props} src="http://provedor.invalid/live/1.ts" title="Canal 1" currentChannelId={1000} />);
        tocando();
        passar(3100); // o banner só aparece com a barra escondida
        rerender(<VideoPlayer {...props} src="http://provedor.invalid/live/7777.ts" title="Canal 402 HD" currentChannelId={1000} />);
        expect(document.querySelector('.zap-banner-num')?.textContent).toBe('402');
    });

    it('dois canais com o MESMO nome: o banner mostra o número do que abriu', () => {
        const gemeo = (id: number, num: number) => ({ stream_id: id, num, name: 'Globo SP HD' }) as PlayerChannel;
        const props = {
            isLive: true, contentType: 'live', autoPlay: true, channelList: [...canais(5), gemeo(2002, 402)] as PlayerChannel[],
            variantesDaLista: [gemeo(2003, 403)] as PlayerChannel[], onSwitchChannel: () => {}, onClose: () => {}, currentChannelId: 2002,
        } as const;
        const { rerender } = render(<VideoPlayer {...props} src="http://provedor.invalid/live/1.ts" title="Canal 1" contentKey="live-1000" />);
        tocando();
        passar(3100);
        rerender(<VideoPlayer {...props} src="http://provedor.invalid/live/2003.ts" title="Globo SP HD" contentKey="live-2003" />);
        expect(document.querySelector('.zap-banner-num')?.textContent).toBe('403');
    });

    it('com a lista de canais aberta o banner da troca não aparece por cima dela', () => {
        const props = {
            isLive: true, contentType: 'live', autoPlay: true, channelList: canais(30), onSwitchChannel: () => {}, onClose: () => {},
        } as const;
        const { rerender } = render(<VideoPlayer {...props} src="http://provedor.invalid/live/1.ts" title="Canal 1" currentChannelId={1000} />);
        tocando();
        rerender(<VideoPlayer {...props} src="http://provedor.invalid/live/2.ts" title="Canal 2" currentChannelId={1001} />);
        abrirLista();
        tocando();
        passar(3100);
        expect(document.querySelector('.zap-overlay')).not.toBeNull();
        expect(document.querySelector('.zap-banner')).toBeNull();
    });

    it('número + OK na barra troca de canal e não pausa', () => {
        const trocas = abrirAoVivo();
        const pausa = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>;
        tocando();
        pausa.mockClear();
        esquerda();
        digitar('7');
        ok();
        expect(trocas).toEqual([1006]);
        passar(2000);
        expect(trocas).toEqual([1006]);
        expect(pausa).not.toHaveBeenCalled();
    });

    it('número inexistente + OK avisa e não pausa', () => {
        abrirAoVivo();
        const pausa = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>;
        tocando();
        pausa.mockClear();
        esquerda();
        digitar('999');
        ok();
        expect(osd()).toBe('Canal 999 não está nesta lista');
        expect(pausa).not.toHaveBeenCalled();
    });
});

describe('28 — erro: um único foco aceso', () => {
    // Queda de rede em série até o player desistir (2, 4, 8 e 16 s de espera)
    function erro() {
        for (const espera of [2000, 4000, 8000, 16000]) { falhar(2); passar(espera); }
        falhar(2);
        passar(100);
    }

    it('filme que cai com a barra focada: o foco da barra se apaga', () => {
        // O pause() do navegador dispara o evento: sem ele o prazo de 6 s tirava o foco da barra antes do erro
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')); });
        abrirFilme();
        cima();
        erro();
        expect(document.querySelector('.video-player-error')).not.toBeNull();
        expect(document.querySelector('.progress-container.seek-focused')).toBeNull();
        expect(document.querySelector('.seek-hint')).toBeNull();
    });

    it('canal que cai com a lista aberta: o Tentar de novo não fica aceso junto', () => {
        abrirAoVivo();
        abrirLista();
        erro();
        expect(document.querySelector('.zap-item.focused')).not.toBeNull();
        expect(document.querySelector('.video-player-error .tv-focused')).toBeNull();
    });
});

describe('38 — botão que sumiu não segura o foco', () => {
    it('Voltar ao vivo some na troca de canal: o foco volta ao play de verdade', () => {
        const REPLAY = 'http://provedor.invalid/timeshift/x.ts';
        const props = {
            isLive: true, contentType: 'live', autoPlay: true, channelList: canais(30),
            onSwitchChannel: () => {}, onRequestPauseLive: () => REPLAY, onClose: () => {},
        } as const;
        const { rerender } = render(<VideoPlayer {...props} src="http://provedor.invalid/live/1.ts" title="Globo SP" currentChannelId={1000} />);
        tocando();
        ok(); // pausa: nasce o botão Voltar ao vivo
        direita();
        expect(etiqueta()).toBe('Voltar ao vivo');
        rerender(<VideoPlayer {...props} src="http://provedor.invalid/live/2.ts" title="Outro" currentChannelId={1001} />);
        tocando();
        ok(); // pausa de novo: o botão reaparece, mas o foco é do play
        expect(etiqueta()).not.toBe('Voltar ao vivo');
        expect(etiqueta()).toBe('Reproduzir');
    });

    it('arquivo do programa: o leitor de voz diz programa, como a tela', () => {
        abrirAoVivo({ logo: 'http://img.invalid/l.png', src: 'http://provedor.invalid/timeshift/1.ts', isLive: false, contentType: 'movie', canGoPrevious: true, canGoNext: true, onNextEpisode: () => {}, onPreviousEpisode: () => {} } as never);
        direita();
        expect(etiqueta()).toBe('Próximo programa');
        const foco = document.querySelector('.control-btn.focused');
        expect(foco?.getAttribute('aria-label')).toBe(etiqueta());
    });
});

describe('71 — o menu rola até a linha focada', () => {
    it('abrir o menu pede a rolagem da linha focada, no mínimo necessário', () => {
        const rolou: Element[] = [];
        (Element.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = function (this: Element, opcoes: unknown) {
            expect(opcoes).toEqual({ block: 'nearest' });
            rolou.push(this);
        };
        try {
            abrirAoVivo();
            direita();
            ok();
            expect(rolou.length).toBeGreaterThan(0);
            expect(rolou[rolou.length - 1].classList.contains('quality-menu-item')).toBe(true);
            expect(rolou[rolou.length - 1].classList.contains('focused')).toBe(true);
        } finally {
            delete (Element.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
        }
    });
});

describe('28 — carregando', () => {
    it('com a reconexão em curso só o aviso de reconexão, sem o anel por baixo', () => {
        abrirFilme();
        falhar(2);
        passar(2000); // a recarga deixa o vídeo em "carregando"
        expect(document.querySelector('.reconnect-overlay')).not.toBeNull();
        expect(document.querySelector('.video-player-loading')).toBeNull();
    });

    it('filme pausado com o pulo na tela: o play central não tapa o tempo de destino', () => {
        const v = abrirFilme();
        act(() => { v.dispatchEvent(new Event('pause')); });
        cima();
        direita();
        expect(document.querySelector('.seek-osd')).not.toBeNull();
        expect(document.querySelector('.central-play-button')).toBeNull();
    });
});
