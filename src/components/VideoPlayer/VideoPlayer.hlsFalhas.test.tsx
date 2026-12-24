// @vitest-environment jsdom
//
// Falhas do HLS que o player deixava passar sem avisar (itens 19, 24, 25, 93).
//
// O hls.js de verdade não roda sob jsdom (não há MSE): é a fronteira, e vira
// um dublê que expõe o que o player usa (on/emit, levels, recoverMediaError).
// O VideoPlayer e o useHls são os de verdade.
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { accountService } from '../../services/accountService';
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

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    FakeHls.instancias = [];
    FakeHls.endSN = 100;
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
const aviso = () => document.querySelector('.paused-live-badge')?.textContent ?? null;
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
/** Passa o tempo com a imagem andando (e, com `lista`, a lista de trechos do canal avançando). */
const assistir = (video: HTMLVideoElement, segundos: number, lista = 0) => {
    for (let i = 0; i < segundos; i++) {
        video.currentTime += 1;
        if (lista && i % 5 === 0) FakeHls.endSN += lista;
        passar(1000);
    }
};

describe('item 19 — erro de decodificação não deixa o canal parado', () => {
    it('um erro passageiro: recupera e VOLTA A TOCAR sozinho', () => {
        const { video } = montar();
        comecarATocar(video);
        tocar.mockClear();

        decodificacaoFalhou(video);

        expect(ultimo().recuperacoes).toBe(1);
        expect(tocar, 'religou o vídeo pausado e ninguém chamou play()').toHaveBeenCalled();
        expect(pausado).toBe(false);
    });

    it('quem tinha pausado NÃO é posto para tocar pela recuperação', () => {
        const { video } = montar();
        comecarATocar(video);
        fireEvent.click(video); // a pausa é da PESSOA (não do navegador): o play() recusado não conta
        expect(pausado).toBe(true);
        tocar.mockClear();

        decodificacaoFalhou(video);

        expect(ultimo().recuperacoes).toBe(1);
        expect(tocar).not.toHaveBeenCalled();
    });

    it('erro de mídia que se repete: avisa, reconecta e por fim passa para a outra variante', () => {
        const { video, falhou } = montar();
        comecarATocar(video);
        const midia = () => decodificacaoFalhou(video);

        midia(); // 1º: recuperado em silêncio
        passar(3000);
        midia(); // 2º em menos de 10 s: não é tropeço
        expect(overlay()).toContain('tentativa 1/4');
        expect(falhou).not.toHaveBeenCalled();
        passar(2000);
        midia(); expect(overlay()).toContain('tentativa 2/4');
        passar(4000);
        midia(); expect(overlay()).toContain('tentativa 3/4');
        passar(8000);
        midia(); expect(overlay()).toContain('tentativa 4/4');
        passar(16000);
        midia(); // passou da janela: nova recuperação
        midia(); // e de novo logo em seguida: acabou

        expect(falhou).toHaveBeenCalledTimes(1);
        expect(telaDeErro()).toBe('⚠️ Falha ao decodificar o vídeo (codec não suportado?).');
    });

    it.each(['manifestIncompatibleCodecsError', 'bufferIncompatibleCodecsError', 'bufferAddCodecError'])(
        'codec que a TV não toca (%s): vai direto para a outra variante, sem recuperar',
        (details) => {
            const { video, falhou } = montar();
            comecarATocar(video);

            act(() => ultimo().emit('error', erro('mediaError', { details })));

            expect(ultimo().recuperacoes).toBe(0);
            expect(falhou).toHaveBeenCalledTimes(1);
            expect(overlay()).toBeNull();
            expect(telaDeErro()).toContain('formato que a TV não toca');
        }
    );
});

describe('item 25 — canal congelado e recusa passageira', () => {
    /** Um ciclo: a reconexão recarrega, o canal "toca" e trava de novo. */
    function cicloCongelado(video: HTMLVideoElement, falhou: Mock<() => void>, andou = 0) {
        const antes = FakeHls.instancias.length;
        for (let i = 0; i < 40 && FakeHls.instancias.length === antes && !falhou.mock.calls.length; i++) passar(1000);
        if (falhou.mock.calls.length) return;
        FakeHls.endSN += andou; // a lista nova do canal (depois da recarga)
        comecarATocar(video);
        // O canal toca ~28 s de imagem repetida (trechos de 10 s) antes de travar de novo:
        // imagem andando NÃO basta como saúde se a lista de trechos está parada
        if (andou) assistir(video, 16, andou); else assistir(video, 16);
    }

    it('o provedor congelou o canal (a lista de trechos não anda): chega à 4ª tentativa e troca de variante', () => {
        const { video, falhou } = montar();
        comecarATocar(video);

        for (let ciclo = 0; ciclo < 8 && !falhou.mock.calls.length; ciclo++) cicloCongelado(video, falhou);

        expect(falhou, 'repetiu o mesmo trecho para sempre, sempre na tentativa 1/4').toHaveBeenCalledTimes(1);
        expect(telaDeErro()).toBe('⚠️ O stream congelou.');
    });

    it('já a queda de verdade (a lista andou e a imagem anda 15 s) continua zerando o contador', () => {
        const { video, falhou } = montar();
        comecarATocar(video);

        for (let ciclo = 0; ciclo < 8; ciclo++) {
            cicloCongelado(video, falhou, 5); // o canal voltou a andar
        }

        expect(falhou).not.toHaveBeenCalled();
    });

    it.each([[403, /403/, /404/], [404, /404/, /403/]] as const)(
        'canal que já tocava e leva %d: recarrega pelo endereço original antes de desistir; na 2ª recusa desiste sem citar o outro código',
        (codigo, cita, naoCita) => {
            const { video, falhou } = montar();
            comecarATocar(video);
            act(() => ultimo().emit('fragLoaded'));
            const instancias = FakeHls.instancias.length;

            act(() => ultimo().emit('error', erro('networkError', { response: { code: codigo } })));

            expect(falhou, 'desistiu na 1ª recusa de um canal que tocava bem').not.toHaveBeenCalled();
            expect(overlay()).toContain('tentativa 1/4');
            passar(2000);
            expect(FakeHls.instancias.length).toBeGreaterThan(instancias);
            expect(ultimo().src).toBe(CANAL);

            act(() => ultimo().emit('error', erro('networkError', { response: { code: codigo } })));

            expect(falhou).toHaveBeenCalledTimes(1);
            expect(telaDeErro()).toMatch(cita);
            expect(telaDeErro()).not.toMatch(naoCita);
        }
    );

    it('canal que nunca tocou e leva 404: continua definitivo na hora', () => {
        const { falhou } = montar();
        act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));
        expect(falhou).toHaveBeenCalledTimes(1);
    });
});

describe('item 24 — pausar canal ao vivo não derruba o canal', () => {
    function pausarNoVivo(falhou: Mock<() => void>) {
        const aoPausar = vi.fn(() => REPLAY);
        const { video } = montar({ onRequestPauseLive: aoPausar, onStreamFailed: falhou });
        comecarATocar(video);
        fireEvent.click(video); // pausa: troca para o replay daquele minuto
        expect(ultimo().src).toBe(REPLAY);
        return video;
    }

    it('replay recusado (404): volta ao canal ao vivo, CONTINUA pausado, avisa e não aciona o failover', () => {
        const falhou = vi.fn();
        const video = pausarNoVivo(falhou);

        act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));

        expect(falhou).not.toHaveBeenCalled();
        expect(telaDeErro()).toBeNull();
        expect(ultimo().src).toBe(CANAL);
        expect(aviso()).toContain('Este canal não permitiu guardar a pausa');

        // O canal ao vivo carrega: a pausa da pessoa vale, nada toca sozinho
        comecarATocar(video);
        expect(pausado, 'o canal voltou TOCANDO apesar da pausa').toBe(true);

        // OK retoma
        fireEvent.click(video);
        expect(pausado).toBe(false);
        expect(aviso()).toBeNull();
    });

    it('replay que não carrega nas 4 tentativas também volta ao vivo, sem failover', () => {
        const falhou = vi.fn();
        pausarNoVivo(falhou);
        const rede = () => act(() => ultimo().emit('error', erro('networkError', { response: { code: 500 } })));

        for (const espera of [2000, 4000, 8000, 16000]) {
            rede(); rede(); // o 2º erro de rede seguido é entregue ao player
            passar(espera);
        }
        rede(); rede();

        expect(falhou).not.toHaveBeenCalled();
        expect(telaDeErro()).toBeNull();
        expect(ultimo().src).toBe(CANAL);
    });
});

describe('item 93 — lista vencida ou bloqueada culpa a lista, não o canal', () => {
    const conta = (status: string, exp_date: string | number) => accountService.save({
        user_info: { username: 'u', status, exp_date: String(exp_date), is_trial: '0', active_cons: '0', max_connections: '1', created_at: '0', auth: 1 },
        server_info: { url: 'x', timezone: 'UTC' },
    } as never);

    it.each([
        ['Expired', String(Math.floor(Date.now() / 1000) + 86400 * 90)],
        ['Active', String(Math.floor(Date.now() / 1000) - 86400)],
        ['Banned', ''],
        ['Disabled', ''],
    ])('status %s / validade %s: o 404 vira "Sua lista venceu ou foi bloqueada", e o failover continua', (status, exp) => {
        conta(status, exp);
        const { falhou } = montar();

        act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));

        expect(telaDeErro()).toBe('⚠️ Sua lista venceu ou foi bloqueada. Fale com o provedor.');
        expect(falhou, 'as variantes não podem ser cortadas').toHaveBeenCalledTimes(1);
    });

    it('conta em dia: continua dizendo que o canal está indisponível', () => {
        conta('Active', String(Math.floor(Date.now() / 1000) + 86400 * 90));
        montar();
        act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));
        expect(telaDeErro()).toContain('Canal indisponível no provedor (404)');
    });
});

describe('ajustes da revisão — engasgo recuperado, replay já assistido, aviso da pausa', () => {
    /** Pausa no ao vivo e retoma o replay: a pessoa está ASSISTINDO atrasada. */
    function assistindoReplay(falhou: Mock<() => void>) {
        const { video } = montar({ onRequestPauseLive: () => REPLAY, onStreamFailed: falhou });
        comecarATocar(video);
        fireEvent.click(video); // pausa -> replay
        comecarATocar(video);   // o replay carrega e fica parado
        fireEvent.click(video); // OK -> retoma
        act(() => { video.dispatchEvent(new Event('playing')); });
        expect(ultimo().src).toBe(REPLAY);
        expect(pausado).toBe(false);
        return video;
    }
    const rede = () => act(() => ultimo().emit('error', erro('networkError', { response: { code: 500 } })));

    it('canal saudável que engasga 6 vezes e a lista anda alguns segundos depois do playing: nunca troca de variante', () => {
        const falhou = vi.fn();
        const { video } = montar({ onStreamFailed: falhou });
        comecarATocar(video);

        for (let i = 0; i < 6; i++) {
            const antes = FakeHls.instancias.length;
            for (let t = 0; t < 40 && FakeHls.instancias.length === antes; t++) passar(1000);
            comecarATocar(video); // volta com a MESMA lista
            assistir(video, 16, 5); // a imagem anda e a lista também: o engasgo acabou
        }

        expect(falhou, 'o contador ficou preso e derrubou um canal que se recuperava').not.toHaveBeenCalled();
        expect(telaDeErro()).toBeNull();
    });

    it('assistindo o replay e a rede cai: o selo "Pausado" não aparece (a pessoa não pausou) e o OK pausa de verdade', () => {
        const video = assistindoReplay(vi.fn());
        rede(); rede();
        passar(2000); // a recarga: o load() pausa o <video> e o 'emptied' derruba o playing
        act(() => { video.dispatchEvent(new Event('emptied')); });
        expect(overlay()).toContain('Reconectando');
        expect(document.querySelector('.paused-live-badge'), 'selo de pausa sem a pessoa ter pausado').toBeNull();

        fireEvent.click(video); // a pausa de verdade
        expect(document.querySelector('.paused-live-badge')?.textContent ?? '').toContain('Pausado');
    });

    it('replay já assistido com a rede caída 5 vezes: fica no replay, na tela de erro com OK, sem failover', () => {
        const falhou = vi.fn();
        assistindoReplay(falhou);

        for (const espera of [2000, 4000, 8000, 16000]) { rede(); rede(); passar(espera); }
        rede(); rede();

        expect(falhou).not.toHaveBeenCalled();
        expect(ultimo().src, 'largou o replay e jogou a pessoa no ao vivo').toBe(REPLAY);
        expect(aviso() ?? '').not.toContain('não permitiu');
        expect(telaDeErro()).not.toBeNull();
    });

    it('replay (lista fechada) com 6 engasgos isolados: continua no replay', () => {
        const falhou = vi.fn();
        const video = assistindoReplay(falhou);

        for (let i = 0; i < 6; i++) {
            const antes = FakeHls.instancias.length;
            for (let t = 0; t < 40 && FakeHls.instancias.length === antes; t++) passar(1000);
            comecarATocar(video); // o endSN do replay nunca muda
            assistir(video, 16);  // mas a imagem anda: é o que prova o engasgo recuperado
        }

        expect(falhou).not.toHaveBeenCalled();
        expect(ultimo().src).toBe(REPLAY);
        expect(telaDeErro()).toBeNull();
    });

    it('replay tocando, rede cai e o "online" chega logo depois da recarga: volta tocando', () => {
        const falhou = vi.fn();
        const video = assistindoReplay(falhou);

        rede(); rede();
        passar(2000); // a tentativa 1 recarregou
        act(() => { window.dispatchEvent(new Event('online')); });
        act(() => {
            ultimo().emit('manifestParsed', { levels: [] });
            video.dispatchEvent(new Event('loadedmetadata'));
        });

        expect(pausado, 'o replay voltou parado').toBe(false);
    });

    it('VOLTAR AO VIVO depois do replay recusado: o aviso some e a volta do standby continua tocando', () => {
        const falhou = vi.fn();
        const { video } = montar({ onRequestPauseLive: () => REPLAY, onStreamFailed: falhou });
        comecarATocar(video);
        fireEvent.click(video);
        act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));
        comecarATocar(video);
        expect(aviso()).toContain('não permitiu');

        fireEvent.click(document.querySelector('.live-badge-behind')!);

        expect(aviso()).toBeNull();
        expect(pausado).toBe(false);
        const esconder = (hidden: boolean) => act(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        esconder(true);
        esconder(false);
        comecarATocar(video);
        expect(pausado, 'o canal foi pausado sozinho ao voltar do standby').toBe(false);
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    });
});

describe('2ª revisão — lista que anda sem o vídeo tocar, retomada entre tentativas, replay recusado', () => {
    function assistindoReplay(falhou: Mock<() => void>) {
        const { video } = montar({ onRequestPauseLive: () => REPLAY, onStreamFailed: falhou });
        comecarATocar(video);
        fireEvent.click(video);
        comecarATocar(video);
        fireEvent.click(video);
        act(() => { video.dispatchEvent(new Event('playing')); });
        expect(ultimo().src).toBe(REPLAY);
        return video;
    }
    const rede = () => act(() => ultimo().emit('error', erro('networkError', { response: { code: 500 } })));
    const carregou = (video: HTMLVideoElement) => act(() => {
        ultimo().emit('manifestParsed', { levels: [] });
        video.dispatchEvent(new Event('loadedmetadata'));
    });
    const esconder = (hidden: boolean) => act(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event('visibilitychange'));
    });

    it('lista que anda a cada 4 s mas o vídeo nunca volta a tocar (trechos com 500): ainda troca de variante', () => {
        const { video, falhou } = montar();
        comecarATocar(video);
        let vistas = FakeHls.instancias.length;

        for (let s = 1; s <= 600 && !falhou.mock.calls.length; s++) {
            passar(1000);
            if (s % 4 === 0) FakeHls.endSN += 1;
            if (FakeHls.instancias.length !== vistas) { vistas = FakeHls.instancias.length; carregou(video); } // carrega, mas não toca
        }

        expect(falhou, 'a lista andando zerou o contador mesmo sem imagem').toHaveBeenCalledTimes(1);
    });

    it('erro de mídia repetido com a lista andando e o vídeo sem tocar: chega à desistência', () => {
        const { video, falhou } = montar();
        comecarATocar(video);
        const midia = () => decodificacaoFalhou(video);
        const andar = (ms: number) => { FakeHls.endSN += 5; passar(ms); };

        midia(); andar(3000);
        midia(); andar(2000);
        midia(); andar(4000);
        midia(); andar(8000);
        midia(); andar(16000);
        midia();
        midia();

        expect(falhou).toHaveBeenCalledTimes(1);
    });

    it('replay tocando, a 1ª recarga falha e a 2ª carrega: volta tocando', () => {
        const video = assistindoReplay(vi.fn());

        rede(); rede();
        passar(2000); // tentativa 1 recarregou e não chegou a carregar
        rede(); rede();
        passar(4000); // tentativa 2
        carregou(video);

        expect(pausado, 'o replay carregou e ficou parado com "Reconectando"').toBe(false);
    });

    it('replay tocando, "online" depois da 2ª tentativa: volta tocando', () => {
        const video = assistindoReplay(vi.fn());

        rede(); rede();
        passar(2000);
        rede(); rede();
        passar(4000);
        act(() => { window.dispatchEvent(new Event('online')); });
        carregou(video);

        expect(pausado).toBe(false);
    });

    it('quem pausa o replay de propósito no meio da reconexão continua pausado', () => {
        const video = assistindoReplay(vi.fn());

        rede(); rede();
        passar(2000);
        fireEvent.click(video); // pausa de propósito, com a recarga em andamento (o load() já pausou o <video>: vale a intenção)
        expect(pausado).toBe(true);
        carregou(video);

        expect(pausado).toBe(true);
    });

    it('replay já assistido e recusado de vez (404): volta ao canal ao vivo tocando, sem aviso de "não guarda pausa"', () => {
        const falhou = vi.fn();
        const video = assistindoReplay(falhou);

        act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));
        expect(ultimo().src, 'ficou preso no replay recusado').toBe(CANAL);
        comecarATocar(video);

        expect(telaDeErro()).toBeNull();
        expect(aviso() ?? '').not.toContain('não permitiu');
        expect(pausado).toBe(false);
    });

    it('pausa e OK antes do replay carregar, replay recusado: o canal ao vivo volta tocando', () => {
        const { video } = montar({ onRequestPauseLive: () => REPLAY });
        comecarATocar(video);
        fireEvent.click(video); // pausa
        fireEvent.click(video); // OK, antes do replay carregar

        act(() => ultimo().emit('error', erro('networkError', { response: { code: 404 } })));
        comecarATocar(video);

        expect(ultimo().src).toBe(CANAL);
        expect(aviso() ?? '').not.toContain('não permitiu');
        expect(pausado, 'a pessoa já tinha pedido para ver e o canal ficou parado').toBe(false);
    });

    it('standby com o replay a 30 min: volta na mesma posição e tocando', () => {
        const video = assistindoReplay(vi.fn());
        video.currentTime = 1800;

        esconder(true);
        esconder(false);
        carregou(video);

        expect(video.currentTime).toBe(1800);
        expect(pausado).toBe(false);
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    });

    it('VOLTAR AO VIVO com o replay em "Reconectando": não aplica a posição do replay nem recarrega de novo', () => {
        const video = assistindoReplay(vi.fn());
        video.currentTime = 1800;

        rede(); rede();
        passar(2000); // recarga 1 guardou a posição 1800
        rede(); rede(); // tentativa 2 agendada
        fireEvent.click(document.querySelector('.live-badge-behind')!);
        expect(ultimo().src).toBe(CANAL);
        video.currentTime = 0; // o navegador zera ao recarregar
        carregou(video);
        const instancias = FakeHls.instancias.length;
        passar(5000);

        expect(video.currentTime, 'a posição do replay foi parar no canal ao vivo').toBe(0);
        expect(FakeHls.instancias.length, 'o timer antigo recarregou o canal de novo').toBe(instancias);
    });
});

describe('3ª revisão — reconexão que respeita pausa, replay assistido, ciclo de erro de mídia e recusa repetida', () => {
    const rede = () => act(() => ultimo().emit('error', erro('networkError', { response: { code: 500 } })));
    const recusa = (codigo: number) => act(() => ultimo().emit('error', erro('networkError', { response: { code: codigo } })));
    const carregou = (video: HTMLVideoElement) => act(() => {
        ultimo().emit('manifestParsed', { levels: [] });
        video.dispatchEvent(new Event('loadedmetadata'));
    });
    const botaoDoErro = () => document.querySelector<HTMLButtonElement>('.video-player-error button')!;
    function assistindoReplay(falhou: Mock<() => void> = vi.fn()) {
        const { video } = montar({ onRequestPauseLive: () => REPLAY, onStreamFailed: falhou });
        comecarATocar(video);
        fireEvent.click(video);
        comecarATocar(video);
        fireEvent.click(video);
        act(() => { video.dispatchEvent(new Event('playing')); });
        expect(ultimo().src).toBe(REPLAY);
        return video;
    }

    it('VOLTAR AO VIVO em "Reconectando" de canal comum: a tentativa agendada segue e recarrega no prazo', () => {
        const { video } = montar();
        comecarATocar(video);
        rede(); rede();
        passar(2000);          // tentativa 1 recarregou e o vídeo ficou pausado
        rede(); rede();        // tentativa 2 agendada (4 s)
        passar(2100);          // o vigia vê o vídeo pausado e mostra o botão AO VIVO
        const botao = document.querySelector('.live-badge-behind');
        expect(botao, 'o botão AO VIVO não apareceu durante a reconexão').not.toBeNull();
        const instancias = FakeHls.instancias.length;

        fireEvent.click(botao!);

        expect(overlay(), 'apagou o aviso da tentativa pendente').toContain('tentativa 2/4');
        passar(2000);
        expect(FakeHls.instancias.length, 'a tentativa foi cancelada e nada recarregou').toBeGreaterThan(instancias);
    });

    it('replay tocando e erro de mídia passageiro: recupera e CONTINUA tocando (o loadedmetadata da mídia religada não pausa)', () => {
        const video = assistindoReplay();
        tocar.mockClear();

        decodificacaoFalhou(video);

        expect(ultimo().recuperacoes).toBe(1);
        expect(pausado, 'o replay foi pausado de novo pelo loadedmetadata').toBe(false);
        act(() => { video.dispatchEvent(new Event('playing')); }); // a imagem volta
        expect(telaDeErro()).toBeNull();
    });

    it('pausa e OK ANTES do replay carregar: o replay carrega e toca (o OK não é engolido)', () => {
        const { video } = montar({ onRequestPauseLive: () => REPLAY });
        comecarATocar(video);
        fireEvent.click(video); // pausa -> troca para o replay
        fireEvent.click(video); // OK antes de ele carregar

        comecarATocar(video);

        expect(ultimo().src).toBe(REPLAY);
        expect(pausado, 'o replay carregou e ficou parado').toBe(false);
    });

    it('o canal volta a tocar sozinho enquanto a tentativa por travamento espera: não recarrega por cima', () => {
        const { video } = montar();
        comecarATocar(video);
        act(() => { void video.play(); });
        for (let t = 0; t < 40 && !overlay(); t++) passar(1000); // parado até o vigia reconectar
        expect(overlay()).toContain('tentativa 1/4');
        const instancias = FakeHls.instancias.length;

        act(() => { video.dispatchEvent(new Event('playing')); });
        passar(5000);

        expect(FakeHls.instancias.length, 'recarregou um canal que já estava bom').toBe(instancias);
        expect(overlay()).toBeNull();
    });

    it('canal sem catch-up pausado de propósito: a reconexão recarrega e ele CONTINUA pausado, sem "Reconectando" sobrando', () => {
        const { video } = montar();
        comecarATocar(video);
        fireEvent.click(video); // pausa (sem onRequestPauseLive: o canal segue)
        expect(pausado).toBe(true);

        rede(); rede();
        passar(2000);
        carregou(video); // o autoplay do hook religa e o loadedmetadata devolve a pausa

        expect(pausado, 'o canal voltou a tocar sozinho').toBe(true);
        expect(overlay(), '"Reconectando" ficou na tela com a carga concluída').toBeNull();
    });

    it('canal pausado de propósito que leva a mesma recusa duas vezes: não aciona a outra variante', () => {
        const falhou = vi.fn();
        const { video } = montar({ onStreamFailed: falhou });
        comecarATocar(video);
        act(() => ultimo().emit('fragLoaded'));
        fireEvent.click(video);

        recusa(404);
        passar(2000);
        recusa(404);

        expect(falhou, 'a outra variante entrou sem a pessoa pedir').not.toHaveBeenCalled();
        expect(telaDeErro()).not.toBeNull();
    });

    it('replay pausado de propósito e depois recusado: volta ao canal CONTINUANDO pausado', () => {
        const video = assistindoReplay();
        fireEvent.click(video); // pausa o replay de propósito
        expect(pausado).toBe(true);

        recusa(404);
        comecarATocar(video);

        expect(ultimo().src).toBe(CANAL);
        expect(pausado, 'o canal voltou tocando e a pausa se perdeu').toBe(true);
        expect(aviso()).toContain('não permitiu');
    });

    it('replay pausado de propósito e reconexão que dá certo: o aviso "Reconectando" some', () => {
        const video = assistindoReplay();
        fireEvent.click(video);

        rede(); rede();
        passar(2000);
        carregou(video);

        expect(pausado).toBe(true);
        expect(overlay()).toBeNull();
    });

    it('erro de mídia que se repete com o vídeo tocando um instante entre os erros: troca de variante', () => {
        const { video, falhou } = montar();
        comecarATocar(video);

        for (let i = 0; i < 8 && !falhou.mock.calls.length; i++) {
            decodificacaoFalhou(video);
            decodificacaoFalhou(video);
            const antes = FakeHls.instancias.length;
            for (let t = 0; t < 40 && FakeHls.instancias.length === antes && !falhou.mock.calls.length; t++) passar(1000);
            if (falhou.mock.calls.length) break;
            comecarATocar(video);
            FakeHls.endSN += 5; // a lista anda
            passar(1500);
        }

        expect(falhou, 'o canal tocou 1,5 s a cada ciclo e nunca trocou de variante').toHaveBeenCalledTimes(1);
    });

    it('imagem contínua por mais de 15 s zera as tentativas do erro de mídia', () => {
        const { video, falhou } = montar();
        comecarATocar(video);
        const ciclo = () => {
            decodificacaoFalhou(video);
            decodificacaoFalhou(video);
            const antes = FakeHls.instancias.length;
            for (let t = 0; t < 40 && FakeHls.instancias.length === antes; t++) passar(1000);
            comecarATocar(video);
            passar(1500);
        };
        ciclo(); ciclo(); // tentativas 1 e 2
        assistir(video, 25, 5); // imagem contínua, com a lista andando
        expect(overlay()).toBeNull();

        ciclo(); ciclo(); ciclo(); ciclo(); // 4 novas: só chegam a 4/4 se zerou

        expect(falhou, 'o contador não zerou depois de 25 s de imagem').not.toHaveBeenCalled();
    });

    it('canal que toca uns segundos e leva 403 de novo: a 2ª recusa dentro de 60 s é definitiva', () => {
        const { video, falhou } = montar();
        comecarATocar(video);
        act(() => ultimo().emit('fragLoaded'));

        recusa(403);
        passar(2000);
        comecarATocar(video);
        act(() => ultimo().emit('fragLoaded'));
        FakeHls.endSN += 2;
        passar(4000);
        recusa(403);

        expect(falhou, 'o laço recarrega para sempre sem trocar de variante').toHaveBeenCalledTimes(1);
        expect(telaDeErro()).toMatch(/403/);
    });

    it('canal que já tocava e volta do replay: uma única recusa ainda ganha a recarga', () => {
        const falhou = vi.fn();
        const { video } = montar({ onRequestPauseLive: () => REPLAY, onStreamFailed: falhou });
        comecarATocar(video);
        act(() => ultimo().emit('fragLoaded'));
        fireEvent.click(video);
        recusa(404); // replay recusado: volta ao canal ao vivo
        expect(ultimo().src).toBe(CANAL);

        recusa(403);

        expect(telaDeErro(), 'o canal que tocava foi dado como morto de primeira').toBeNull();
        expect(overlay()).toContain('tentativa 1/4');
    });

    it('arquivo (não ao vivo) recusado com 403: texto de conteúdo, sem falar de canal ou variante', () => {
        montar({ isLive: false, contentType: 'movie', src: 'http://provedor.invalid/timeshift/u/s/9/programa.m3u8' });

        recusa(403);

        expect(telaDeErro()).toBe('⚠️ Conteúdo indisponível ou formato não suportado.');
    });

    it('OK da pessoa na tela de erro volta tocando, mesmo depois do replay recusado', () => {
        const { video } = montar({ onRequestPauseLive: () => REPLAY });
        comecarATocar(video);
        fireEvent.click(video);
        recusa(404);
        comecarATocar(video);
        expect(aviso()).toContain('não permitiu');
        for (const espera of [2000, 4000, 8000, 16000]) { rede(); rede(); passar(espera); }
        rede(); rede();
        expect(telaDeErro()).not.toBeNull();

        fireEvent.click(botaoDoErro());
        carregou(video);

        expect(pausado, 'o OK da tela de erro voltou parado').toBe(false);
        expect(aviso()).toBeNull();
    });
});
