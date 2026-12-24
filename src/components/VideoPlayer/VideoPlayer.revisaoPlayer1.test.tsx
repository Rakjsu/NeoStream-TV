// @vitest-environment jsdom
//
// Revisão do player: filme lento, pausa que vence a recarga, ciclos que atravessam canal/replay.
//
// O hls.js de verdade não roda sob jsdom (não há MSE): é a fronteira, e vira
// um dublê que expõe o que o player usa (on/emit, levels, recoverMediaError).
// O VideoPlayer e o useHls são os de verdade.
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { VideoPlayer } from './VideoPlayer';

type Ouvinte = (evento: string, dados: unknown) => void;

const hlsDuble = vi.hoisted(() => {
    class FakeHls {
        static instancias: FakeHls[] = [];
        static isSupported() { return true; }
        static Events = {
            AUDIO_TRACKS_UPDATED: 'a1', AUDIO_TRACK_SWITCHED: 'a2',
            SUBTITLE_TRACKS_UPDATED: 's1', SUBTITLE_TRACK_SWITCH: 's2',
            MANIFEST_PARSED: 'manifestParsed', LEVEL_SWITCHED: 'l1', FRAG_LOADED: 'fragLoaded',
            ERROR: 'error', MEDIA_ATTACHED: 'mediaAttached', MEDIA_DETACHING: 'mediaDetaching',
        };
        static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError' };
        ouvintes = new Map<string, Ouvinte[]>();
        video: HTMLVideoElement | null = null;
        src = '';
        recuperacoes = 0;
        // endSN da lista de trechos: o teste decide se anda ou congela
        static endSN = 100;
        loadLevel = 0;
        get levels() { return [{ details: { endSN: FakeHls.endSN } }]; }
        liveSyncPosition = undefined;
        constructor() { FakeHls.instancias.push(this); }
        loadSource(src: string) { this.src = src; }
        attachMedia(video: HTMLVideoElement) { this.video = video; }
        on(evento: string, fn: Ouvinte) { this.ouvintes.set(evento, [...(this.ouvintes.get(evento) ?? []), fn]); }
        emit(evento: string, dados: unknown = {}) { (this.ouvintes.get(evento) ?? []).forEach(fn => fn(evento, dados)); }
        destroy() { this.ouvintes.clear(); }
        startLoad() {}
        // Como o real (1.6): o buffer-controller dá load() ANTES do nosso
        // ouvinte de MEDIA_DETACHING, então o vídeo já está pausado ao soltar
        recoverMediaError() {
            this.recuperacoes++;
            this.video?.load();
            this.emit(FakeHls.Events.MEDIA_DETACHING);
            this.emit(FakeHls.Events.MEDIA_ATTACHED);
            // Detach + attach: a mídia religada traz um loadedmetadata NOVO
            this.video?.dispatchEvent(new Event('loadedmetadata'));
        }
    }
    return { FakeHls };
});
vi.mock('hls.js', () => ({ default: hlsDuble.FakeHls }));

const { FakeHls } = hlsDuble;
const CANAL = 'http://provedor.invalid/live/u/s/9.m3u8';
const REPLAY = 'http://provedor.invalid/timeshift/u/s/9/replay.m3u8';

let pausado: boolean;
let erroDoVideo: unknown = null;
let tocar: Mock<() => Promise<void>>;
let cargas = 0;

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    FakeHls.instancias = [];
    FakeHls.endSN = 100;
    pausado = true;
    cargas = 0;
    erroDoVideo = null;
    // O Chromium dispara 'play' e 'pause' no <video>: o player depende deles
    tocar = vi.fn(() => { pausado = false; return Promise.resolve(); });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
        const estava = pausado;
        const r = tocar();
        if (estava) this.dispatchEvent(new Event('play'));
        return r;
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
        const estava = pausado;
        pausado = true;
        if (!estava) this.dispatchEvent(new Event('pause'));
    });
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => { pausado = true; erroDoVideo = null; cargas++; });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.playing;
});

const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const ultimo = () => FakeHls.instancias[FakeHls.instancias.length - 1];
const overlay = () => document.querySelector('.reconnect-overlay')?.textContent ?? null;
const telaDeErro = () => document.querySelector('.video-player-error p')?.textContent ?? null;

function montar(extra: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) {
    const falhou = vi.fn();
    render(
        <VideoPlayer
            src={CANAL}
            title="Canal"
            isLive
            autoPlay
            contentType="live"
            onStreamFailed={falhou}
            onClose={() => {}}
            {...extra}
        />
    );
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'paused', { configurable: true, get: () => pausado });
    Object.defineProperty(video, 'error', { configurable: true, get: () => erroDoVideo });
    let posicao = 0;
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => posicao, set: (v: number) => { posicao = v; } });
    return { video, falhou };
}

/** Faz o canal "tocar": manifesto lido, metadados e o evento playing. */
function comecarATocar(video: HTMLVideoElement) {
    act(() => {
        ultimo().emit('manifestParsed', { levels: [] });
        video.dispatchEvent(new Event('loadedmetadata'));
        video.dispatchEvent(new Event('playing'));
    });
}

/** Erro de decodificação como o Chromium entrega: o <video> pausa sozinho (com video.error) antes do erro fatal do hls.js. */
function decodificacaoFalhou(video: HTMLVideoElement, details = 'fragParsingError') {
    act(() => {
        erroDoVideo = { code: 3 };
        video.dispatchEvent(new Event('error'));
        video.pause();
        ultimo().emit('error', erro('mediaError', { details }));
    });
}

const erro = (type: string, extra: Record<string, unknown> = {}) => ({ fatal: true, type, ...extra });
const FILME = 'http://provedor.invalid/movie/usuario/senha/42.mp4';
const rede = () => act(() => ultimo().emit('error', erro('networkError', { response: { code: 500 } })));
const esconder = (hidden: boolean) => act(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
});
const evento = (video: HTMLVideoElement, nome: string) => act(() => { video.dispatchEvent(new Event(nome)); });
/** Passa o tempo com a imagem andando (sem isso o vigia acusa travamento). */
const assistir = (video: HTMLVideoElement, segundos: number) => {
    for (let i = 0; i < segundos; i++) { video.currentTime += 1; passar(1000); }
};
const montarFilme = () => montar({ src: FILME, isLive: false, contentType: 'movie' });

describe('filme (fonte direta)', () => {
    it.each([26, 27])('servidor que demora %d s para o 1o byte: abre durante a espera da tentativa 1/4 e NÃO é recarregado', (segundos) => {
        const { video } = montarFilme();
        passar(25000); // o prazo de silêncio entrega 'network' e agenda a tentativa
        expect(overlay()).toContain('tentativa 1/4');
        const base = cargas;

        passar(segundos === 26 ? 1000 : 1500); // o servidor responde ainda dentro da espera de 2 s
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        assistir(video, 60);

        expect(cargas, 'recarregou o filme que já estava tocando').toBe(base);
        expect(pausado).toBe(false);
        expect(overlay()).toBeNull();
    });

    it('filme pausado pela pessoa + erro de rede: a recarga NÃO religa o filme', () => {
        const { video } = montarFilme();
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        fireEvent.click(video); // pausa
        expect(pausado).toBe(true);

        erroDoVideo = { code: 2 };
        evento(video, 'error');
        passar(2000); // a tentativa 1 recarrega
        tocar.mockClear();
        evento(video, 'loadedmetadata');

        expect(tocar, 'o hook deu play() num filme que a pessoa pausou').not.toHaveBeenCalled();
        expect(pausado).toBe(true);
    });

    it('filme pausado durante o "Reconectando": a recarga também não religa', () => {
        const { video } = montarFilme();
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        erroDoVideo = { code: 2 };
        evento(video, 'error');
        fireEvent.click(video); // pausa no meio do aviso
        passar(2000);
        tocar.mockClear();
        evento(video, 'loadedmetadata');

        expect(tocar).not.toHaveBeenCalled();
    });
});

describe('canal pausado + erro de mídia que se repete', () => {
    it('não zera o contador a cada carga: para na tela de erro em poucas recargas', () => {
        const { video } = montar();
        comecarATocar(video);
        fireEvent.click(video); // pausa da pessoa
        expect(pausado).toBe(true);

        for (let i = 0; i < 12; i++) {
            const antes = FakeHls.instancias.length;
            decodificacaoFalhou(video);
            decodificacaoFalhou(video);
            passar(16000);
            if (FakeHls.instancias.length === antes) break; // desistiu: ninguém recarrega mais
            act(() => {
                ultimo().emit('manifestParsed', { levels: [] });
                video.dispatchEvent(new Event('loadedmetadata')); // carregar não prova recuperação
            });
        }

        expect(FakeHls.instancias.length, 'recarregou para sempre').toBeLessThanOrEqual(7);
        expect(telaDeErro()).not.toBeNull();
    });
});

describe('tela de erro com o canal pausado', () => {
    it('a tecla play/pause tenta de novo (antes dava play num pipeline morto)', () => {
        const { video } = montar();
        comecarATocar(video);
        act(() => ultimo().emit('fragLoaded'));
        fireEvent.click(video); // pausa
        const rec = () => act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));
        rec();
        passar(2000);
        rec();
        expect(telaDeErro()).not.toBeNull();
        const instancias = FakeHls.instancias.length;

        fireEvent.click(video);

        expect(FakeHls.instancias.length, 'a tecla não recarregou nada').toBeGreaterThan(instancias);
        expect(telaDeErro()).toBeNull();
    });
});

describe('ciclo de reconexão entre canal e replay', () => {
    it('VOLTAR AO VIVO com o replay em 4/4: a 1a falha do canal é 1/4, sem trocar de variante', () => {
        const falhou = vi.fn();
        const { video } = montar({ onRequestPauseLive: () => REPLAY, onStreamFailed: falhou });
        comecarATocar(video);
        fireEvent.click(video); // pausa -> replay
        comecarATocar(video);
        fireEvent.click(video); // OK -> assiste o replay
        evento(video, 'playing');
        for (const espera of [2000, 4000, 8000]) { rede(); rede(); passar(espera); }
        rede(); rede();
        expect(overlay()).toContain('tentativa 4/4');

        fireEvent.click(document.querySelector('.live-badge-behind')!);
        expect(ultimo().src).toBe(CANAL);
        rede(); rede();

        expect(falhou, 'o contador ficou em 4 e o canal ao vivo caiu direto').not.toHaveBeenCalled();
        expect(overlay()).toContain('tentativa 1/4');
    });

    it('canal com tentativa agendada + pausa com catch-up: o timer do canal não recarrega o replay', () => {
        const { video } = montar({ onRequestPauseLive: () => REPLAY });
        comecarATocar(video);
        rede(); rede(); // 1/4 agendada
        expect(overlay()).toContain('tentativa 1/4');

        fireEvent.click(video); // pausa -> replay
        comecarATocar(video);
        const instancias = FakeHls.instancias.length;
        passar(20000);

        expect(FakeHls.instancias.length, 'recarregou o replay que acabou de carregar').toBe(instancias);
        expect(ultimo().src).toBe(REPLAY);
    });
});

describe('replay tocando e erro de mídia', () => {
    it('erro de decodificação + "online" logo depois: o replay volta tocando', () => {
        const { video } = montar({ onRequestPauseLive: () => REPLAY });
        comecarATocar(video);
        fireEvent.click(video);
        comecarATocar(video);
        fireEvent.click(video); // assiste o replay
        evento(video, 'playing');
        video.currentTime = 600;

        decodificacaoFalhou(video);
        decodificacaoFalhou(video); // 1/4 por erro de mídia (o <video> já está pausado)
        expect(overlay()).toContain('tentativa 1/4');
        passar(500);
        act(() => { window.dispatchEvent(new Event('online')); });
        act(() => {
            ultimo().emit('manifestParsed', { levels: [] });
            video.dispatchEvent(new Event('loadedmetadata'));
        });

        expect(pausado, 'o replay voltou parado').toBe(false);
    });
});

describe('standby e "online"', () => {
    afterEach(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });

    it('com a tela apagada o "online" não recarrega nem religa o canal', () => {
        const { video } = montar();
        comecarATocar(video);
        rede(); rede(); // 1/4
        esconder(true);
        passar(60000);
        const instancias = FakeHls.instancias.length;

        act(() => { window.dispatchEvent(new Event('online')); });

        expect(FakeHls.instancias.length).toBe(instancias);
        expect(pausado).toBe(true);
        esconder(false); // a volta refaz o que ficou pendente
        expect(FakeHls.instancias.length).toBeGreaterThan(instancias);
    });
});
