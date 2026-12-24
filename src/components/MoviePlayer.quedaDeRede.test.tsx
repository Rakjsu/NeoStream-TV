// @vitest-environment jsdom
//
// A versão salva (legendada) NÃO pode ser trocada pela principal do grupo
// (dublada) por causa de queda de rede: o próximo salvamento gravaria o
// progresso sem o streamId e a versão em que a pessoa parou se perdia.
// Só "não existe" (404/403, ou formato recusado ao abrir) troca. MoviePlayer
// e VideoPlayer de verdade; a mídia do jsdom vira dublê.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { MoviePlayer } from './MoviePlayer';

const NETWORK = 2;
const SRC_NOT_SUPPORTED = 4;

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(api, 'getVodStreamUrl').mockImplementation((id, ext) => `http://painel/movie/${id}.${ext}`);
    progressService.saveMovie({ id: '10', name: 'Duna [LEG]', container: 'mkv', streamId: 22, time: 900, duration: 7200 });
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.playing;
});

const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
function montar(extra: { versaoConfirmada?: boolean } = {}) {
    render(<MoviePlayer movieId="10" title="Duna [DUB]" container="mp4" onClose={() => {}} {...extra} />);
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 900, set: () => {} });
    Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
    return video;
}
function falhar(video: HTMLVideoElement, code: number) {
    Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code }) });
    act(() => { video.dispatchEvent(new Event('error')); });
}
const metadados = (v: HTMLVideoElement) => act(() => { v.dispatchEvent(new Event('loadedmetadata')); });
const src = () => document.querySelector('video')!.getAttribute('src');
const erro = () => document.querySelector('.video-player-error p')?.textContent ?? null;

describe('MoviePlayer — queda de rede não troca a versão salva', () => {
    it('5 erros de rede no meio do filme: continua na legendada, com a tela de rede', () => {
        const video = montar();
        expect(src()).toBe('http://painel/movie/22.mkv');
        metadados(video);
        for (const espera of [2000, 4000, 8000, 16000]) { falhar(video, NETWORK); passar(espera); }
        falhar(video, NETWORK);

        expect(erro()).toBe('⚠️ Falha de rede. Verifique a conexão da TV.');
        expect(src()).toBe('http://painel/movie/22.mkv');
    });

    it('código 4 antes do loadedmetadata sem a lista conferida: a versão sumiu, cai no grupo', () => {
        const video = montar();
        falhar(video, SRC_NOT_SUPPORTED);
        expect(src()).toBe('http://painel/movie/10.mp4');
    });

    it('o mesmo código 4 com a versão confirmada no catálogo (rede fora na abertura): fica e mostra o erro', () => {
        const video = montar({ versaoConfirmada: true });
        falhar(video, SRC_NOT_SUPPORTED);
        expect(src()).toBe('http://painel/movie/22.mkv');
        expect(erro()).not.toBeNull();
    });
});
