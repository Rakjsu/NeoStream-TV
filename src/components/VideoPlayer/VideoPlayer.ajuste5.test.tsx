// @vitest-environment jsdom
//
// Ajustes da 5ª revisão com o player real: byte de trecho vazio, pulo da pessoa, recarga imediata, OK repetido.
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
const FILME = 'http://provedor.invalid/movie/usuario/senha/42.mp4';
const esconder = (hidden: boolean) => act(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
});
const evento = (video: HTMLVideoElement, nome: string) => act(() => { video.dispatchEvent(new Event(nome)); });
const montarFilme = () => montar({ src: FILME, isLive: false, contentType: 'movie' });
const tecla = (key: string, keyCode: number) => act(() => { fireEvent.keyDown(window, { key, keyCode }); });
/** Anuncia duração e posição como o <video> faz. */
function comDuracao(video: HTMLVideoElement, duracao = 7200) {
    Object.defineProperty(video, 'duration', { configurable: true, get: () => duracao });
    act(() => { video.dispatchEvent(new Event('durationchange')); });
}
/** Pula com a tecla e espera a confirmação (450 ms). */
function pular(direcao: 'ArrowRight' | 'ArrowLeft', vezes: number) {
    tecla('ArrowUp', 38);
    for (let i = 0; i < vezes; i++) tecla(direcao, direcao === 'ArrowRight' ? 39 : 37);
    passar(600);
}

describe('servidor mudo: trecho em voo sem nenhum byte não é vida', () => {
    it('a lista anda, o hls.js troca de trecho a cada 10 s e nenhum .m4s responde: 1/4 em cerca de 25 s', () => {
        montar();
        let sn = 7;
        const hls = ultimo() as unknown as { inFlightFragments: unknown };
        for (let s = 0; s < 24; s++) {
            if (s % 10 === 0) hls.inFlightFragments = { main: { frag: { sn: sn++, stats: { loaded: 0 } } } };
            passar(1000);
        }
        expect(overlay()).toBeNull();
        passar(2000);
        expect(overlay()).toContain('tentativa 1/4');
    });

    it('já o trecho que cresce é servidor lento, não mudo', () => {
        montar();
        const hls = ultimo() as unknown as { inFlightFragments: unknown };
        for (let s = 1; s <= 24; s++) {
            hls.inFlightFragments = { main: { frag: { sn: 7, stats: { loaded: s * 1000 } } } };
            passar(1000);
        }
        passar(2000);
        expect(overlay()).toBeNull();
    });
});

describe('o pulo da pessoa durante o "Reconectando"', () => {
    it('filme travado: pular, a recarga abrir e o filme voltar a tocar NÃO devolve ao trecho que travou', () => {
        const { video } = montarFilme();
        comDuracao(video);
        video.currentTime = 1000;
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        erroDoVideo = { code: 2 };
        evento(video, 'error'); // 1/4, vídeo ainda aberto
        pular('ArrowRight', 3);
        const alvo = video.currentTime;
        expect(alvo).toBeGreaterThan(1000);

        passar(2000); // a recarga sai (load() zera a posição)
        video.currentTime = 0;
        evento(video, 'loadedmetadata');
        expect(video.currentTime, 'abriu no ponto antigo').toBe(alvo);
        evento(video, 'playing');
        expect(video.currentTime).toBe(alvo);
    });

    it('filme que trava, a pessoa pula o trecho ruim e ele volta a tocar sozinho: fica no ponto novo', () => {
        const { video } = montarFilme();
        comDuracao(video);
        video.currentTime = 1000;
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        passar(17000); // imagem parada: o vigia conta o travamento (1/4)
        expect(overlay()).toContain('tentativa 1/4');
        pular('ArrowRight', 3);
        const alvo = video.currentTime;
        evento(video, 'playing');
        expect(video.currentTime).toBe(alvo);
        expect(overlay()).toBeNull();
    });

    it('pulo confirmado logo DEPOIS da recarga sair também vale', () => {
        const { video } = montarFilme();
        comDuracao(video);
        video.currentTime = 1000;
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        erroDoVideo = { code: 2 };
        evento(video, 'error');
        passar(2000); // recarregou: posição 1000 guardada
        video.currentTime = 0;
        pular('ArrowRight', 3); // sem metadados ainda: o alvo parte de 0 + passos
        const alvo = video.currentTime;
        evento(video, 'loadedmetadata');
        expect(video.currentTime).toBe(alvo);
    });

    it('tela que apaga e acende com o aviso no ar leva o ponto onde a pessoa estava, não o da falha', () => {
        const { video } = montarFilme();
        comDuracao(video);
        video.currentTime = 1820;
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        erroDoVideo = { code: 2 };
        evento(video, 'error');
        video.currentTime = 1850;
        esconder(true);
        esconder(false);
        video.currentTime = 0; // load() da recarga
        evento(video, 'loadedmetadata');
        expect(video.currentTime).toBe(1850);
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    });
});

describe('recarga e pipeline velho', () => {
    it('o vídeo antigo é derrubado NA HORA: um playing do pipeline velho não gasta a posição guardada', () => {
        const { video } = montarFilme();
        video.currentTime = 1000;
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        erroDoVideo = { code: 2 };
        evento(video, 'error');
        const antes = cargas;
        // Fora do act: o React ainda não renderizou, e o load() já tem de ter saído
        vi.advanceTimersByTime(2000);
        expect(cargas, 'o load() da recarga esperou o próximo render').toBeGreaterThan(antes);
        act(() => { /* descarrega o que ficou agendado */ });
    });
});

describe('OK repetido na primeira carga (como na main)', () => {
    it('canal: o 2º OK não vira pausa nem pede o replay', () => {
        const pedidos = vi.fn(() => REPLAY);
        const { video } = montar({ onRequestPauseLive: pedidos } as never);
        tecla('Enter', 13);
        tecla('Enter', 13);
        comecarATocar(video);
        expect(pedidos).not.toHaveBeenCalled();
        expect(pausado).toBe(false);
    });

    it('filme: o 2º OK na carga abre tocando', () => {
        const { video } = montarFilme();
        tecla('Enter', 13);
        tecla('Enter', 13);
        evento(video, 'loadedmetadata');
        expect(pausado).toBe(false);
    });

    it('canal 404 na primeira carga com OK repetido ainda avisa o pai (troca de variante)', () => {
        const { video, falhou } = montar();
        void video;
        tecla('Enter', 13);
        tecla('Enter', 13);
        act(() => { ultimo().emit('error', erro('networkError', { response: { code: 404 } })); });
        expect(falhou).toHaveBeenCalledTimes(1);
    });
});

describe('tela apagada e fonte nova', () => {
    afterEach(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });

    it('montar com a tela apagada não abre o hls.js; ao acender, carrega uma vez', () => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        montar();
        expect(FakeHls.instancias.length).toBe(0);
        esconder(false);
        expect(FakeHls.instancias.length).toBe(1);
    });
});

describe('trocar de canal zera os contadores de fora da máquina', () => {
    it('2 trechos ilegíveis no canal A e 1 no B não viram falha de mídia', () => {
        const falhou = vi.fn();
        const { rerender } = render(
            <VideoPlayer src={CANAL} title="A" isLive autoPlay contentType="live" onStreamFailed={falhou} onClose={() => {}} />
        );
        const ilegivel = () => act(() => { ultimo().emit('error', { fatal: false, type: 'mediaError', details: 'fragParsingError' }); });
        ilegivel(); ilegivel();
        rerender(
            <VideoPlayer src={CANAL.replace('9.m3u8', '10.m3u8')} title="B" isLive autoPlay contentType="live" onStreamFailed={falhou} onClose={() => {}} />
        );
        ilegivel();
        expect((ultimo() as unknown as { recuperacoes: number }).recuperacoes).toBe(0);
    });
});

describe('trocar de episódio zera o pulo ainda não confirmado', () => {
    it('⏩ pressionado e episódio trocado dentro dos 450 ms: o episódio novo abre no começo', () => {
        const EP1 = 'http://provedor.invalid/series/u/s/1.mp4';
        const EP2 = 'http://provedor.invalid/series/u/s/2.mp4';
        const props = { title: 'Ep', isLive: false, autoPlay: true, contentType: 'series' as const, onClose: () => {} };
        const { rerender } = render(<VideoPlayer src={EP1} {...props} />);
        const video = document.querySelector('video')!;
        Object.defineProperty(video, 'paused', { configurable: true, get: () => pausado });
        let posicao = 0;
        Object.defineProperty(video, 'currentTime', { configurable: true, get: () => posicao, set: (v: number) => { posicao = v; } });
        comDuracao(video, 3000);
        posicao = 2000;
        evento(video, 'loadedmetadata');
        evento(video, 'playing');
        tecla('ArrowUp', 38);
        for (let i = 0; i < 3; i++) tecla('ArrowRight', 39);
        passar(200);
        rerender(<VideoPlayer src={EP2} {...props} />);
        posicao = 0;
        passar(600);
        evento(video, 'loadedmetadata');
        expect(posicao, 'o episódio novo herdou o pulo do anterior').toBe(0);
    });
});
