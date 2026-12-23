// @vitest-environment jsdom
//
// 📺 Banner "onde eu caí" da troca de canal (T007).
//
// O banner (número + nome do canal novo) só aparece com a barra de controles
// OCULTA — no rodapé ele empilharia em cima dela. Só que o CH± acende a barra
// junto com a troca, e o auto-hide dela só conta com o vídeo TOCANDO: enquanto
// o canal novo carrega, a barra fica. O relógio de 4 s do banner, porém,
// começava na troca. Quando o canal engatava e a barra finalmente sumia (≥ 3 s
// depois do play), o banner já tinha morrido sem nunca aparecer.
//
// Agora os 4 s contam de quando o banner fica VISÍVEL.
//
// O teste monta o VideoPlayer DE VERDADE dentro de uma página que faz o que a
// LiveTV faz no onSwitchChannel (troca src + currentChannelId) e dispara no
// <video> os eventos que a TV dispara: 'play' quando engata, 'pause' quando o
// useHls derruba o pipeline velho para montar o novo.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useState } from 'react';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { VideoPlayer, type PlayerChannel } from './VideoPlayer';

/** Espera do CH± antes de trocar (ZAP_COMMIT_MS). */
const ESPERA_ZAP_MS = 600;
/** Espera do número digitado antes de trocar. */
const ESPERA_DIGITO_MS = 1400;
/** Auto-hide da barra de controles, contado do play. */
const AUTO_HIDE_MS = 3000;
/** Quanto tempo o banner fica na tela. */
const BANNER_MS = 4000;

const canais = (n: number): PlayerChannel[] =>
    Array.from({ length: n }, (_, i) => ({ stream_id: 100 + i, num: i + 1, name: `Canal ${i + 1}` }));

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    // jsdom não implementa mídia; o player só precisa que as chamadas existam.
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.playing;
});

/** A LiveTV em miniatura: o onSwitchChannel troca o canal tocando. */
function Pagina({ lista }: { lista: PlayerChannel[] }) {
    const [atual, setAtual] = useState(lista[0].stream_id);
    const canal = lista.find(c => c.stream_id === atual)!;
    return (
        <VideoPlayer
            src={`http://provedor.invalid/live/${atual}.ts`}
            title={canal.name}
            isLive
            contentType="live"
            channelList={lista}
            currentChannelId={atual}
            onSwitchChannel={setAtual}
            onClose={() => {}}
        />
    );
}

const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const video = () => document.querySelector('video')!;
/** O canal engatou: o <video> dispara 'play'. */
const engata = () => act(() => { fireEvent.play(video()); });
/** O useHls derruba o pipeline velho (video.pause()) para montar o novo. */
const derrubaPipeline = () => act(() => { fireEvent.pause(video()); });
/** CH− do controle (428 no Tizen; PageDown no teclado) = próximo da lista. */
const chMenos = () => act(() => { fireEvent.keyDown(window, { key: 'PageDown', keyCode: 34 }); });
/** Seta para cima: qualquer tecla de navegação reacende a barra. */
const setaCima = () => act(() => { fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 }); });
/** Tecla numérica do controle. */
const digito = (d: string) => act(() => { fireEvent.keyDown(window, { key: d, keyCode: 48 + Number(d) }); });

const barraVisivel = () => document.querySelector('.video-player-title') != null;
/** O banner "onde eu caí" (não o do canal-alvo), ou null se não está na tela. */
const banner = () => document.querySelector('.zap-banner:not(.zap-banner-alvo)')?.textContent ?? null;

/** Timers de 4 s armados desde o espião, e quais deles foram desarmados. */
function espiarBanner() {
    const armar = vi.spyOn(window, 'setTimeout');
    const desarmar = vi.spyOn(window, 'clearTimeout');
    const armados = () => armar.mock.calls
        .map(([, ms], i) => (ms === BANNER_MS ? (armar.mock.results[i].value as ReturnType<typeof setTimeout>) : null))
        .filter((t): t is ReturnType<typeof setTimeout> => t != null);
    return {
        armados,
        desarmou: (timer: ReturnType<typeof setTimeout>) => desarmar.mock.calls.some(([t]) => t === timer),
    };
}

/** Canal 1 tocando e a barra já oculta (o auto-hide passou). */
function tocandoComBarraOculta() {
    engata();
    passar(AUTO_HIDE_MS);
    expect(barraVisivel(), 'a barra não sumiu com o Canal 1 tocando').toBe(false);
}

/**
 * Tocando o Canal 1 com a barra já oculta, aperta CH− e deixa o canal novo
 * levar `carregaMs` para engatar. Devolve com a barra ainda acesa, logo
 * antes do auto-hide.
 */
function zapearComCarga(carregaMs: number) {
    tocandoComBarraOculta();

    chMenos();
    expect(barraVisivel(), 'o CH− não acendeu a barra').toBe(true);
    passar(ESPERA_ZAP_MS); // a troca sai
    derrubaPipeline();
    passar(carregaMs); // o canal novo carregando: a barra fica
    expect(barraVisivel(), 'a barra sumiu com o canal ainda carregando').toBe(true);
    expect(banner(), 'o banner apareceu por cima da barra').toBeNull();
    engata();
    passar(AUTO_HIDE_MS - 1);
    expect(barraVisivel()).toBe(true);
    expect(banner(), 'o banner apareceu por cima da barra').toBeNull();
}

describe('VideoPlayer — banner "onde eu caí" na troca de canal', () => {
    it('canal que demora a engatar: o banner aparece quando a barra some, e fica os 4 s inteiros', () => {
        render(<Pagina lista={canais(5)} />);
        // Mais que os 4 s do banner: nada pode contar enquanto o canal carrega
        zapearComCarga(BANNER_MS + 1000);

        passar(1); // a barra some...
        expect(barraVisivel()).toBe(false);
        // ...e o banner, que só pode aparecer agora, está lá
        expect(banner(), 'o banner morreu antes de poder aparecer').toBe('2Canal 2');

        passar(BANNER_MS - 1);
        expect(banner(), 'o banner não ficou os 4 s na tela').toBe('2Canal 2');
        passar(1);
        expect(banner()).toBeNull();
    });

    it('canal que engata na hora: o banner também aparece quando a barra some', () => {
        render(<Pagina lista={canais(5)} />);
        zapearComCarga(0);

        passar(1);
        expect(banner()).toBe('2Canal 2');
        // Os 4 s contam daqui, não da troca (que foi 3 s atrás)
        passar(BANNER_MS - 1);
        expect(banner(), 'o banner não ficou os 4 s na tela').toBe('2Canal 2');
        passar(1);
        expect(banner()).toBeNull();
    });

    it('troca por número com a barra oculta: o banner aparece na hora e fica os 4 s', () => {
        render(<Pagina lista={canais(5)} />);
        tocandoComBarraOculta();

        digito('3');
        passar(ESPERA_DIGITO_MS); // o número assenta e a troca sai
        derrubaPipeline(); // o canal novo carregando, com a barra oculta
        expect(barraVisivel(), 'o número acendeu a barra').toBe(false);
        expect(banner(), 'a troca por número não mostrou o banner').toBe('3Canal 3');

        // Visível desde a troca: os 4 s contam daqui, carregando ou não
        passar(BANNER_MS - 1);
        expect(banner()).toBe('3Canal 3');
        passar(1);
        expect(banner(), 'o banner da troca por número não sumiu em 4 s').toBeNull();
    });

    it('a barra voltando para o relógio do banner: o timer é desarmado e recomeça quando ela some', () => {
        render(<Pagina lista={canais(5)} />);
        zapearComCarga(1000);
        const espiao = espiarBanner();

        passar(1);
        expect(banner()).toBe('2Canal 2');
        const [relogio] = espiao.armados();
        expect(relogio, 'o banner apareceu sem armar o relógio de 4 s').toBeDefined();

        passar(1000);
        setaCima(); // a barra volta (com o título do canal): o banner sai
        expect(barraVisivel()).toBe(true);
        expect(banner()).toBeNull();
        expect(espiao.desarmou(relogio), 'a barra voltou e o relógio do banner seguiu armado').toBe(true);

        passar(AUTO_HIDE_MS); // a barra some de novo
        expect(barraVisivel()).toBe(false);
        expect(banner()).toBe('2Canal 2');
        passar(BANNER_MS);
        expect(banner()).toBeNull();
    });

    it('fechar o player com o banner na tela desarma o relógio dele', () => {
        const { unmount } = render(<Pagina lista={canais(5)} />);
        zapearComCarga(1000);
        const espiao = espiarBanner();

        passar(1);
        expect(banner()).toBe('2Canal 2');
        const [relogio] = espiao.armados();
        expect(relogio, 'o banner apareceu sem armar o relógio de 4 s').toBeDefined();

        unmount();
        expect(espiao.desarmou(relogio), 'fechar o player não desarmou o relógio do banner').toBe(true);
    });
});
