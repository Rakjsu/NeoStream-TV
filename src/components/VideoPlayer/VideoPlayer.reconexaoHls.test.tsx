// @vitest-environment jsdom
//
// Reconexão do canal HLS pelo player de verdade: o que só aparece com o hls.js (dublê), o <video> e o tempo juntos.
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
        // Trecho em download: o teste decide se os bytes crescem
        static baixando: { sn: number; loaded: number } | null = null;
        get inFlightFragments() {
            return { main: { frag: FakeHls.baixando ? { sn: FakeHls.baixando.sn, stats: { loaded: FakeHls.baixando.loaded } } : null } };
        }
        religacoes = 0;
        constructor() { FakeHls.instancias.push(this); }
        loadSource(src: string) { this.src = src; }
        attachMedia(video: HTMLVideoElement) { this.video = video; }
        on(evento: string, fn: Ouvinte) { this.ouvintes.set(evento, [...(this.ouvintes.get(evento) ?? []), fn]); }
        emit(evento: string, dados: unknown = {}) { (this.ouvintes.get(evento) ?? []).forEach(fn => fn(evento, dados)); }
        destroy() { this.ouvintes.clear(); }
        startLoad() { this.religacoes++; }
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

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    FakeHls.instancias = [];
    FakeHls.endSN = 100;
    FakeHls.baixando = null;
    pausado = true;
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
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => { pausado = true; erroDoVideo = null; });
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

const erro = (type: string, extra: Record<string, unknown> = {}) => ({ fatal: true, type, ...extra });
const rede = () => act(() => ultimo().emit('error', erro('networkError', { response: { code: 500 } })));
const evento = (video: HTMLVideoElement, nome: string) => act(() => { video.dispatchEvent(new Event(nome)); });
/** Passa o tempo com a imagem andando (sem isso o vigia acusa travamento). */
const assistir = (video: HTMLVideoElement, segundos: number) => {
    for (let i = 0; i < segundos; i++) { video.currentTime += 1; passar(1000); }
};
const carregou = (video: HTMLVideoElement) => act(() => {
    ultimo().emit('manifestParsed', { levels: [] });
    video.dispatchEvent(new Event('loadedmetadata'));
});


const botaoDoErro = () => document.querySelector<HTMLButtonElement>('.video-player-error button')!;

describe('canal HLS — o que o hls.js não conta sozinho', () => {
    it('erro de decodificação com o buffer cheio: o hls.js nada diz e o <video> pausa sozinho; em até um tick recupera e volta tocando', () => {
        const { video } = montar({ onRequestPauseLive: () => REPLAY });
        comecarATocar(video);
        fireEvent.click(video); // pausa -> replay
        comecarATocar(video);
        fireEvent.click(video); // assiste o replay
        evento(video, 'playing');
        const instancia = ultimo();

        // O Chromium pausa o <video> e põe o erro; o hls.js (buffer cheio) não emite nada
        act(() => { erroDoVideo = { code: 3 }; video.dispatchEvent(new Event('error')); video.pause(); });
        expect(instancia.recuperacoes).toBe(0);
        passar(4000);

        expect(instancia.recuperacoes, 'ficou congelado para sempre, sem aviso').toBe(1);
        expect(pausado, 'recuperou mas não voltou a tocar').toBe(false);
        expect(telaDeErro()).toBeNull();
    });

    it('lista que responde (o que antes renovava o prazo) mas nenhum trecho chega: depois de 25 s sem byte conta como falha de rede e chega à troca de variante', () => {
        const { falhou } = montar();
        // nunca abre; a lista pode responder à vontade, mas o trecho em download não cresce
        FakeHls.baixando = { sn: 7, loaded: 0 };
        for (let s = 0; s < 400 && !falhou.mock.calls.length; s++) passar(1000);
        expect(falhou).toHaveBeenCalledTimes(1);
    });

    it('trecho que cresce (servidor lento, mas entregando) NÃO é servidor mudo', () => {
        montar();
        for (let s = 1; s <= 60; s++) {
            FakeHls.baixando = { sn: 7, loaded: s * 1000 };
            passar(1000);
        }
        expect(overlay(), 'recarregou um servidor que estava entregando bytes').toBeNull();
    });

    it('servidor que manda 200 com uma página no lugar do trecho: 3 trechos ilegíveis contam como falha de mídia', () => {
        const { video, falhou } = montar();
        const ilegivel = () => act(() => ultimo().emit('error', { fatal: false, type: 'mediaError', details: 'fragParsingError' }));
        // chegam bytes o tempo todo (FRAG_LOADED) e nada abre
        for (let s = 0; s < 600 && !falhou.mock.calls.length; s++) {
            passar(1000);
            act(() => ultimo().emit('fragLoaded'));
            if (s % 2 === 0) ilegivel();
        }
        expect(falhou, 'bytes de uma página de bloqueio seguraram a carga para sempre').toHaveBeenCalledTimes(1);
        expect(telaDeErro()).toContain('decodificar');
        void video;
    });

    it('1ª falha de rede com o canal tocando: religa a carga em silêncio; o trecho que chega encerra o assunto', () => {
        const { video } = montar();
        comecarATocar(video);
        const instancias = FakeHls.instancias.length;

        rede();
        expect(ultimo().religacoes).toBe(1);
        expect(overlay()).toBeNull();
        act(() => ultimo().emit('fragLoaded'));
        assistir(video, 60);

        expect(FakeHls.instancias.length, 'recarregou um canal que se recuperou sozinho').toBe(instancias);
        expect(overlay()).toBeNull();
    });

    it('sem trecho em 5 s depois de religar: vira a tentativa 1/4', () => {
        const { video } = montar();
        comecarATocar(video);
        rede();
        passar(5000);
        expect(overlay()).toContain('tentativa 1/4');
    });

    it('canal que o provedor encerrou (o vídeo chega ao fim): reconecta em vez de ficar no último quadro', () => {
        const { video } = montar();
        comecarATocar(video);
        act(() => { video.pause(); video.dispatchEvent(new Event('ended')); });
        expect(overlay()).toContain('tentativa 1/4');
    });

    it('apertar pausa durante o "Reconectando" pausa de verdade (o load() já tinha pausado o <video>)', () => {
        const { video } = montar();
        comecarATocar(video);
        rede(); rede();   // 1/4
        passar(2000);     // recarregou: o <video> está pausado pelo load(), a intenção é tocar
        expect(pausado).toBe(true);

        fireEvent.click(video); // pausa
        carregou(video);

        expect(pausado, 'a pausa da pessoa foi engolida e o canal voltou tocando').toBe(true);
    });

    it('durante o "Reconectando" o rótulo do botão (Guia de Voz) segue o ícone: Pausar enquanto a pessoa quer tocar', () => {
        const { video } = montar();
        comecarATocar(video);
        const rotulo = () => [...document.querySelectorAll('.control-btn')]
            .map(b => b.getAttribute('aria-label')).find(l => l === 'Pausar' || l === 'Reproduzir');
        rede(); rede();
        passar(2000);
        act(() => { video.dispatchEvent(new Event('emptied')); });
        expect(overlay()).toContain('Reconectando');
        expect(rotulo(), 'a voz diria Reproduzir com o ícone de pausa e o OK pausaria').toBe('Pausar');

        fireEvent.click(video); // pausa de verdade
        expect(rotulo()).toBe('Reproduzir');
    });

    it('queda de 40 s em que cada recarga leva UM fatal só (hls.js real): volta sozinha, sem trocar de variante', () => {
        const { video, falhou } = montar();
        comecarATocar(video);
        rede(); // 1º fatal: religa
        let ultima = ultimo();
        for (let t = 0; t < 40; t++) {
            passar(1000);
            // cada recarga leva um único fatal (o startLoad do hls.js não repete o manifesto)
            if (ultimo() !== ultima) { ultima = ultimo(); rede(); }
        }
        expect(falhou, 'desistiu antes do que a main desistia').not.toHaveBeenCalled();
        expect(telaDeErro()).toBeNull();
        // a rede volta: o trecho chega e a imagem anda
        carregou(video);
        act(() => ultimo().emit('fragLoaded'));
        assistir(video, 20);
        expect(telaDeErro()).toBeNull();
    });

    it('a tecla Pause dedicada também vale durante a recarga', () => {
        const { video } = montar();
        comecarATocar(video);
        rede(); rede();
        passar(2000);
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaPause', keyCode: 19 })); });
        carregou(video);
        expect(pausado).toBe(true);
    });

    it('tela de erro: o OK tenta de novo e o ícone/estado voltam a "carregando"', () => {
        const { video } = montar();
        comecarATocar(video);
        for (const espera of [2000, 4000, 8000, 16000]) { rede(); rede(); passar(espera); }
        rede(); rede();
        expect(telaDeErro()).toContain('Falha de rede');
        const instancias = FakeHls.instancias.length;

        fireEvent.click(botaoDoErro());

        expect(telaDeErro()).toBeNull();
        expect(FakeHls.instancias.length).toBeGreaterThan(instancias);
        carregou(video);
        expect(pausado).toBe(false);
    });
});
