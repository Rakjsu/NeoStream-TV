// @vitest-environment jsdom
//
// ⏲️ Tempo no player: timer de dormir, descanso de tela e fim de filme.
//
// 1. O timer de dormir vivia dentro do VideoPlayer, que a fila de episódios
//    (key por episódio) remonta: armar 30 min e emendar o próximo episódio
//    apagava o timer sem aviso.
// 2. O app segurava o descanso de tela (e barrava o escurecimento anti
//    burn-in) enquanto o player EXISTIA: filme que acaba ou pausa esquecida
//    deixavam o último quadro por horas.
// 3. TV desligada com o timer armado: na volta (dias depois, app vivo) o
//    timer vencido fechava o canal sozinho.
//
// Monta o player de verdade, com relógio falso; só o webapis (fronteira com a
// TV) e a mídia do jsdom são dublês.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useRef } from 'react';
import { render, cleanup, act, fireEvent, screen } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { VideoPlayer } from './VideoPlayer';
import { SeriesQueuePlayer } from '../SeriesQueuePlayer';
import { FocusContext } from '../../contexts/FocusContext';
import { useTVNavigation } from '../../hooks/useTVNavigation';
import { burnIn } from '../../services/burnIn';
import { playbackPrefs } from '../../services/playbackPrefs';
import type { EpisodeQueue } from '../../services/seriesPlayback';

const SCREEN_SAVER_OFF = 0;
const SCREEN_SAVER_ON = 1;
const MIN = 60_000;

let setScreenSaver: ReturnType<typeof vi.fn>;
const ultimoPedido = () => setScreenSaver.mock.calls[setScreenSaver.mock.calls.length - 1]?.[0];
const raiz = document.documentElement;

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    setScreenSaver = vi.fn();
    (window as unknown as { webapis?: unknown }).webapis = {
        appcommon: { setScreenSaver, AppCommonScreenSaverState: { SCREEN_SAVER_OFF, SCREEN_SAVER_ON } },
    };
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as unknown as { webapis?: unknown }).webapis;
    delete raiz.dataset.playing;
    delete raiz.dataset.player;
    Reflect.deleteProperty(document, 'visibilityState');
});

const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const video = () => document.querySelector('video.video-element') as HTMLVideoElement;
const evento = (nome: string) => act(() => { video().dispatchEvent(new Event(nome)); });
const botaoDaLua = () => screen.getByTitle('Timer de desligamento');
const tocarNaLua = () => fireEvent.click(botaoDaLua());
const luaArmada = () => /\bactive\b/.test(botaoDaLua().className);

function visibilidade(estado: 'hidden' | 'visible') {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => estado });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

/** Põe o <video> em reprodução: carregou, tocou, saiu do "carregando". */
function comecarATocar() {
    evento('loadedmetadata');
    evento('play');
    evento('playing');
}

function fila(index = 0): EpisodeQueue {
    return {
        seriesId: '10',
        seriesName: 'Série 10',
        episodes: [
            { id: '1001', season: 1, episode: 1, container: 'mp4', title: 'Piloto' },
            { id: '1002', season: 1, episode: 2, container: 'mp4', title: 'Segundo' },
        ],
        index,
    };
}
const proximoEpisodio = () => act(() => { fireEvent.keyDown(window, { key: 'MediaTrackNext', keyCode: 10233 }); });

describe('timer de dormir atravessa a troca de episódio (item 21)', () => {
    it('armado no episódio 1, continua armado no 2 e fecha na hora marcada', () => {
        const onClose = vi.fn();
        render(<SeriesQueuePlayer queue={fila()} onClose={onClose} />);
        tocarNaLua(); // 30 min
        passar(20 * MIN);

        proximoEpisodio();
        expect(video().getAttribute('src')).toContain('1002');
        expect(luaArmada(), 'o botão da lua apagou no episódio seguinte').toBe(true);
        expect(botaoDaLua().textContent).toContain('10m');

        passar(10 * MIN);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('o ciclo do botão segue de onde estava (30 -> 60), não recomeça', () => {
        render(<SeriesQueuePlayer queue={fila()} onClose={() => {}} />);
        tocarNaLua(); // 30
        proximoEpisodio();
        tocarNaLua(); // 60
        expect(botaoDaLua().textContent).toContain('60m');
    });

    it('vencido, não volta no episódio seguinte', () => {
        render(<SeriesQueuePlayer queue={fila()} onClose={() => {}} />);
        tocarNaLua();
        passar(30 * MIN);
        proximoEpisodio();
        expect(luaArmada()).toBe(false);
    });
});

describe('descanso de tela segue o tocar de verdade (item 22)', () => {
    it('pausado e esquecido, solta o descanso de tela e a marca data-playing depois da folga', () => {
        render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" onClose={() => {}} />);
        comecarATocar();
        expect(ultimoPedido()).toBe(SCREEN_SAVER_OFF);
        expect(raiz.dataset.playing).toBe('1');

        evento('pause');
        passar(60_000);
        expect(ultimoPedido(), 'a folga de alguns minutos ainda vale').toBe(SCREEN_SAVER_OFF);
        expect(raiz.dataset.playing).toBe('1');

        passar(5 * MIN);
        expect(ultimoPedido()).toBe(SCREEN_SAVER_ON);
        expect(raiz.dataset.playing).toBeUndefined();
        // As animações de trás do vídeo seguem presas enquanto o player existe
        expect(raiz.dataset.player).toBe('1');
    });

    it('voltar a tocar dentro da folga não solta nada; depois dela, segura de novo', () => {
        render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" onClose={() => {}} />);
        comecarATocar();
        evento('pause');
        passar(MIN);
        evento('play');
        passar(10 * MIN);
        expect(ultimoPedido()).toBe(SCREEN_SAVER_OFF);

        evento('pause');
        passar(5 * MIN);
        expect(ultimoPedido()).toBe(SCREEN_SAVER_ON);
        evento('play');
        expect(ultimoPedido()).toBe(SCREEN_SAVER_OFF);
        expect(raiz.dataset.playing).toBe('1');
    });

    it('rádio tocando segura o descanso de tela sem precisar de pausa nem de imagem', () => {
        render(<VideoPlayer src="http://provedor.invalid/radio" title="Rádio" isLive isRadio autoPlay contentType="live" onClose={() => {}} />);
        comecarATocar();
        passar(30 * MIN);
        expect(ultimoPedido()).toBe(SCREEN_SAVER_OFF);
        expect(raiz.dataset.playing).toBe('1');
    });

    it('rádio pausada solta depois da folga', () => {
        render(<VideoPlayer src="http://provedor.invalid/radio" title="Rádio" isLive isRadio autoPlay contentType="live" onClose={() => {}} />);
        comecarATocar();
        evento('pause');
        passar(5 * MIN);
        expect(ultimoPedido()).toBe(SCREEN_SAVER_ON);
        expect(raiz.dataset.playing).toBeUndefined();
    });

    it('pausa esquecida num "Carregando" mudo (sem erro) também solta', () => {
        render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" autoPlay onClose={() => {}} />);
        comecarATocar();
        evento('waiting');
        // jsdom não move `paused` sozinho: a tecla decide pelo estado do elemento
        Object.defineProperty(video(), 'paused', { configurable: true, value: false });
        act(() => { fireEvent.keyDown(window, { key: 'MediaPause', keyCode: 19 }); });
        evento('pause'); // o elemento avisa, como no Chromium
        passar(8 * 60 * MIN);
        expect(ultimoPedido()).toBe(SCREEN_SAVER_ON);
        expect(raiz.dataset.playing).toBeUndefined();
    });

    it('ao fechar, solta tudo', () => {
        const { unmount } = render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" onClose={() => {}} />);
        comecarATocar();
        unmount();
        expect(ultimoPedido()).toBe(SCREEN_SAVER_ON);
        expect(raiz.dataset.playing).toBeUndefined();
        expect(raiz.dataset.player).toBeUndefined();
    });
});

describe('fim de filme ou do último episódio (item 22)', () => {
    it('avisa e fecha em ~10 s', () => {
        const onClose = vi.fn();
        render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" onClose={onClose} />);
        comecarATocar();
        evento('pause');
        evento('ended');
        expect(screen.getByText('Acabou')).toBeTruthy();

        passar(9_000);
        expect(onClose).not.toHaveBeenCalled();
        passar(2_000);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('qualquer tecla cancela: some o aviso e o player fica', () => {
        const onClose = vi.fn();
        render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" onClose={onClose} />);
        comecarATocar();
        evento('ended');
        act(() => { fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 }); });

        expect(screen.queryByText('Acabou')).toBeNull();
        passar(60_000);
        expect(onClose).not.toHaveBeenCalled();
    });

    it('último episódio da fila também fecha', () => {
        const onClose = vi.fn();
        render(<SeriesQueuePlayer queue={fila(1)} onClose={onClose} />);
        comecarATocar();
        evento('ended');
        passar(11_000);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('com próximo episódio emendando, não fecha: segue para o próximo', () => {
        const onClose = vi.fn();
        render(<SeriesQueuePlayer queue={fila(0)} onClose={onClose} />);
        comecarATocar();
        evento('ended');
        expect(video().getAttribute('src')).toContain('1002');
        passar(30_000);
        expect(onClose).not.toHaveBeenCalled();
    });

    it('tecla segurada: a repetição da mesma pressão não age depois de cancelar', () => {
        const onClose = vi.fn();
        render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" autoPlay onClose={onClose} />);
        comecarATocar();
        evento('ended');
        act(() => { fireEvent.keyDown(window, { key: 'Escape', keyCode: 10009 }); });
        act(() => { fireEvent.keyDown(window, { key: 'Escape', keyCode: 10009, repeat: true }); });
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.queryByText('Acabou')).toBeNull();
        // Soltou e apertou de novo: agora é Voltar de verdade
        act(() => { fireEvent.keyUp(window, { key: 'Escape', keyCode: 10009 }); });
        act(() => { fireEvent.keyDown(window, { key: 'Escape', keyCode: 10009 }); });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('com o aviso de lembrete por cima, a tecla é dele: o fim cancela sem engolir', () => {
        const onEnterDoAviso = vi.fn();
        function Aviso() {
            useTVNavigation({ onNavigate: () => {}, onEnter: onEnterDoAviso, enabled: true });
            return null;
        }
        render(
            <FocusContext.Provider value={{ focusZone: 'overlay', setFocusZone: () => {} }}>
                <VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" autoPlay onClose={() => {}} />
                <Aviso />
            </FocusContext.Provider>
        );
        comecarATocar();
        evento('ended');
        act(() => { fireEvent.keyDown(window, { key: 'Enter', keyCode: 13 }); });
        expect(onEnterDoAviso).toHaveBeenCalledTimes(1);
    });

    it('o aviso não reinicia os 10 s quando o foco muda de zona', () => {
        const onClose = vi.fn();
        const filho = (zona: 'overlay' | 'content') => (
            <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => {} }}>
                <VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" autoPlay onClose={onClose} />
            </FocusContext.Provider>
        );
        const { rerender } = render(filho('content'));
        comecarATocar();
        evento('ended');
        passar(8_000);
        rerender(filho('overlay'));
        passar(3_000);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('ao fechar sozinho, acorda a tela: a página não volta escurecida', () => {
        burnIn.install();
        try {
            render(<VideoPlayer src="http://provedor.invalid/filme.mp4" title="Filme" contentType="movie" autoPlay onClose={() => {}} />);
            comecarATocar();
            passar(6 * MIN);
            expect(document.documentElement.classList.contains('app-dimmed')).toBe(true);
            evento('ended');
            passar(11_000);
            expect(document.documentElement.classList.contains('app-dimmed')).toBe(false);
        } finally {
            burnIn.uninstall();
        }
    });

    it('emendar desligado com próximo episódio: não fecha, o ⏭ segue à mão', () => {
        playbackPrefs.set({ autoNextEpisode: false });
        const onClose = vi.fn();
        render(<SeriesQueuePlayer queue={fila(0)} onClose={onClose} />);
        comecarATocar();
        evento('ended');
        expect(screen.queryByText('Acabou')).toBeNull();
        passar(60_000);
        expect(onClose).not.toHaveBeenCalled();
    });

    it('ao vivo (e o replay da pausa) NÃO fecha no ended', () => {
        const onClose = vi.fn();
        render(<VideoPlayer src="http://provedor.invalid/canal.m3u8" title="Canal" isLive contentType="live" onClose={onClose} />);
        comecarATocar();
        evento('ended');
        passar(60_000);
        expect(screen.queryByText('Acabou')).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe('TV desligada com o timer armado (item 98, caso 1)', () => {
    it('venceu enquanto o app estava escondido: na volta é descartado, sem fechar o canal', () => {
        const onClose = vi.fn();
        render(<VideoPlayer src="http://provedor.invalid/canal.m3u8" title="Canal" isLive contentType="live" onClose={onClose} />);
        tocarNaLua(); // 30 min
        passar(10 * MIN);
        visibilidade('hidden');
        passar(20 * MIN); // vence com a tela escondida
        visibilidade('visible');
        passar(MIN);

        expect(onClose).not.toHaveBeenCalled();
        expect(luaArmada()).toBe(false);
    });

    it('não venceu: continua valendo a hora marcada', () => {
        const onClose = vi.fn();
        render(<VideoPlayer src="http://provedor.invalid/canal.m3u8" title="Canal" isLive contentType="live" onClose={onClose} />);
        tocarNaLua(); // 30 min
        visibilidade('hidden');
        passar(10 * MIN);
        visibilidade('visible');
        expect(luaArmada()).toBe(true);
        expect(botaoDaLua().textContent).toContain('20m');

        passar(19 * MIN);
        expect(onClose).not.toHaveBeenCalled();
        passar(MIN);
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe('"Ainda está assistindo?" fala neutro (T124)', () => {
    it('não diz "episódios" na fila de catch-up', () => {
        function Fila() {
            const contador = useRef(2);
            return (
                <VideoPlayer
                    src="http://provedor.invalid/arquivo.m3u8"
                    title="Programa"
                    contentType="live"
                    autoAdvance
                    autoAdvanceCountRef={contador}
                    onNextEpisode={() => {}}
                    canGoNext
                    onClose={() => {}}
                />
            );
        }
        render(<Fila />);
        comecarATocar();
        evento('ended');
        expect(screen.getByText('Ainda está assistindo?')).toBeTruthy();
        const texto = document.querySelector('.still-watching-sub')?.textContent ?? '';
        expect(texto).toContain('3 vídeos seguidos');
        expect(texto).not.toContain('episódios');
    });
});
