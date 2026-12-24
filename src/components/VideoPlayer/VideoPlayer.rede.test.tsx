// @vitest-environment jsdom
//
// Rede que volta no meio da reconexão, standby com tentativa pendente e
// servidor mudo (itens 20, 26 e o lado filme/episódio do 93).
//
// Monta o VideoPlayer DE VERDADE com um filme (URL direta, sem hls.js). A
// fronteira é a mídia do jsdom, que não existe: play/pause/load viram dublês.
import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { accountService } from '../../services/accountService';
import { VideoPlayer } from './VideoPlayer';

const MEDIA_ERR_NETWORK = 2;
const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;
const FILME = 'http://provedor.invalid/movie/usuario/senha/42.mp4';

let loadSpy: MockInstance<() => void>;
let pausado = false;

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    pausado = false;
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => { pausado = true; });
    loadSpy = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => { pausado = true; });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => { pausado = false; return Promise.resolve(); });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.playing;
});

const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const overlay = () => document.querySelector('.reconnect-overlay')?.textContent ?? null;
const telaDeErro = () => document.querySelector('.video-player-error p')?.textContent ?? null;

function montarFilme() {
    render(<VideoPlayer src={FILME} title="Filme" autoPlay contentType="movie" onClose={() => {}} />);
    const video = document.querySelector('video')!;
    let posicao = 0;
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => posicao, set: (v: number) => { posicao = v; } });
    Object.defineProperty(video, 'paused', { configurable: true, get: () => pausado });
    return video;
}

function falhar(video: HTMLVideoElement, code: number) {
    Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code }) });
    act(() => { video.dispatchEvent(new Event('error')); });
}
const metadados = (video: HTMLVideoElement) => act(() => { video.dispatchEvent(new Event('loadedmetadata')); });
const redeVoltou = () => act(() => { window.dispatchEvent(new Event('online')); });

function esconderTela(escondida: boolean) {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => escondida });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

describe('item 20 — a rede volta no meio da reconexão', () => {
    it('A: depois da tela de erro, o "online" recarrega e a falha seguinte continua tentando', () => {
        const video = montarFilme();
        metadados(video);
        for (const espera of [2000, 4000, 8000, 16000]) { falhar(video, MEDIA_ERR_NETWORK); passar(espera); }
        falhar(video, MEDIA_ERR_NETWORK);
        expect(telaDeErro()).toContain('Falha de rede');

        redeVoltou();
        expect(telaDeErro()).toBeNull();
        // A carga que se segue ao "online" falha de novo (o Wi-Fi voltou, a internet não)
        falhar(video, MEDIA_ERR_NETWORK);

        expect(overlay(), 'travou: nem tentativa nova nem tela de erro').toContain('tentativa 1/4');
        const cargas = loadSpy.mock.calls.length;
        passar(2000);
        expect(loadSpy.mock.calls.length).toBeGreaterThan(cargas);
    });

    it('B: "online" antes da 1ª tentativa agendada não faz o filme recomeçar do zero', () => {
        const video = montarFilme();
        metadados(video);
        video.currentTime = 4800; // 1h20
        falhar(video, MEDIA_ERR_NETWORK);
        passar(1000); // a tentativa de 2 s ainda não venceu

        redeVoltou();
        video.currentTime = 0; // o reload zera o relógio
        metadados(video);

        expect(video.currentTime).toBe(4800);
    });

    it('C: tela apagada com uma tentativa em andamento — na volta, recarrega em vez de ficar em "Carregando"', () => {
        const video = montarFilme();
        metadados(video);
        video.currentTime = 600;
        falhar(video, MEDIA_ERR_NETWORK);
        passar(2000); // a tentativa 1 já recarregou: vídeo pausado, sem timer
        expect(pausado).toBe(true);

        esconderTela(true);
        const cargas = loadSpy.mock.calls.length;
        esconderTela(false);

        expect(loadSpy.mock.calls.length, 'a volta do standby não refez nada').toBeGreaterThan(cargas);
        video.currentTime = 0;
        metadados(video);
        expect(video.currentTime).toBe(600);
    });
});

describe('item 26 — servidor que não responde', () => {
    it('filme que nunca abre nem dá erro: depois de 25 s de silêncio entra na reconexão com a tentativa 1/4', () => {
        montarFilme();

        passar(24_999);
        expect(overlay()).toBeNull();
        passar(1);
        expect(overlay()).toContain('tentativa 1/4');

        // A recarga que também fica muda não para em "1/4": segue para a 2ª
        passar(2000);
        passar(25_000);
        expect(overlay()).toContain('tentativa 2/4');
    });

    it('chegou byte (progress): o prazo recomeça — servidor lento mas vivo não é abortado', () => {
        const video = montarFilme();
        passar(20_000);
        act(() => { video.dispatchEvent(new Event('progress')); });
        passar(20_000);
        expect(overlay()).toBeNull();
        passar(5000);
        expect(overlay()).toContain('tentativa 1/4');
    });

    it('abriu (loadedmetadata): o prazo some e nada é reconectado', () => {
        const video = montarFilme();
        passar(10_000);
        metadados(video);
        pausado = true; // parado: o vigia de travamento não é o assunto
        passar(120_000);
        expect(overlay()).toBeNull();
        expect(telaDeErro()).toBeNull();
    });

    it('standby não conta como silêncio do servidor', () => {
        montarFilme();
        esconderTela(true);
        passar(60_000);
        esconderTela(false);
        // O vídeo não estava tocando: a volta não mexe em nada e o prazo só vale com a tela acesa
        expect(overlay()).toBeNull();
    });
});

describe('item 93 — filme/episódio com a lista vencida', () => {
    it('arquivo que o provedor recusa com a lista vencida: culpa a lista', () => {
        accountService.save({
            user_info: { username: 'u', status: 'Expired', exp_date: '1', is_trial: '0', active_cons: '0', max_connections: '1', created_at: '0', auth: 1 },
            server_info: { url: 'x', timezone: 'UTC' },
        } as never);
        const video = montarFilme();

        falhar(video, MEDIA_ERR_SRC_NOT_SUPPORTED);

        expect(telaDeErro()).toBe('⚠️ Sua lista venceu ou foi bloqueada. Fale com o provedor.');
    });
});
