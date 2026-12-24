// @vitest-environment jsdom
//
// Itens 14 e 44 na Home, fileira "Continuar Assistindo":
// - terminou o episódio e saiu nos créditos: a série continua na fileira,
//   apontando o PRÓXIMO, com a barra zerada, e o OK abre nele;
// - OK num card de série mostra "Abrindo...", não aceita outro OK nem setas, e
//   Voltar cancela: a lista que chega depois não abre um 2º player.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor, fireEvent } from '@testing-library/react';

vi.mock('../components/SeriesQueuePlayer', () => ({
    SeriesQueuePlayer: ({ queue }: {
        queue: { seriesName: string; episodes: Array<{ season: number; episode: number }>; index: number };
    }) => (
        <div className="player-da-serie-de-teste">
            T{queue.episodes[queue.index].season}E{queue.episodes[queue.index].episode}
        </div>
    ),
}));
vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: () => <div className="ficha-de-teste" />,
}));
vi.mock('../components/MoviePlayer', () => ({
    MoviePlayer: ({ title }: { title: string }) => <div className="player-do-filme-de-teste">{title}</div>,
}));

import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { progressService } from '../services/progressService';
import type { SeriesInfo } from '../types';
import { FocusContext } from '../contexts/FocusContext';
import { Home } from './Home';

function tecla(keyCode: number): void {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
    });
}
const OK = 13;
const DIREITA = 39;
const ESQUERDA = 37;
const VOLTAR = 10009;

let relogio = 5_000_000;
function salvarFilme(id: string, nome: string): void {
    const now = vi.spyOn(Date, 'now').mockReturnValue(relogio += 1000);
    progressService.saveMovie({ id, name: nome, poster: '', time: 600, duration: 7200 });
    now.mockRestore();
}
function salvarEpisodio(episode: number, concluido: boolean, ultimo = false): void {
    const now = vi.spyOn(Date, 'now').mockReturnValue(relogio += 1000);
    progressService.saveSeries({
        seriesId: '7', seriesName: 'Série Nova', poster: 'capa.jpg', season: 1, episode,
        episodeId: `e${episode}`, time: concluido ? 2650 : 600, duration: 2700, isLastEpisode: ultimo,
        proximo: concluido && !ultimo ? { season: 1, episode: episode + 1 } : undefined,
    });
    now.mockRestore();
}

const painel = {
    seasons: {}, info: {},
    episodes: { '1': [1, 2, 3, 4, 5, 6].map(n => ({ id: `e${n}`, episode_num: n, title: `Ep ${n}`, container_extension: 'mp4', info: {} })) },
} as unknown as SeriesInfo;

const cards = () => Array.from(document.querySelectorAll<HTMLElement>('#home-continue .content-card'));
const cardDaSerie = () => cards().find(c => c.textContent?.includes('Série Nova'));
const player = () => document.querySelector('.player-da-serie-de-teste')?.textContent?.trim() ?? null;
const playerDoFilme = () => document.querySelector('.player-do-filme-de-teste');

const BAIXO = 40;
const setFocusZone = vi.fn();
async function montarHome(): Promise<void> {
    setFocusZone.mockClear();
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
            <Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />
        </FocusContext.Provider>
    );
    await waitFor(() => {
        expect(document.querySelector('.stat-card-live .stat-value')?.textContent).toBe('0');
    });
}
/** Leva o foco ao 1º card de Continuar Assistindo (↓ até ele estar focado). */
async function focarFileira(): Promise<void> {
    await waitFor(() => {
        if (!document.querySelector('#home-continue .tv-focused')) {
            tecla(BAIXO);
            throw new Error('o foco ainda não chegou em Continuar Assistindo');
        }
    });
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('Continuar Assistindo — episódio concluído aponta o próximo', () => {
    it('E5 concluído: a série fica na fileira com "Próximo: T1 E6" e a barra zerada', async () => {
        salvarEpisodio(5, true);
        await montarHome();

        const card = cardDaSerie();
        expect(card?.querySelector('.card-title')?.textContent).toContain('Próximo: T1 E6');
        // nome e episódio em linhas próprias: o CSS corta o nome com reticências sem levar o episódio
        expect(card?.querySelector('.continue-nome')?.textContent).toBe('Série Nova');
        expect(card?.querySelector('.continue-episode')?.textContent).toContain('Próximo: T1 E6');
        expect(card?.querySelector<HTMLElement>('.continue-progress-fill')?.style.width).toBe('0%');
    });

    it('o OK abre a fila no E6', async () => {
        salvarEpisodio(5, true);
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(painel);
        await montarHome();
        await focarFileira();

        tecla(OK);
        await waitFor(() => expect(player()).toBe('T1E6'));
    });

    it('série terminada (último episódio concluído) sai da fileira', async () => {
        salvarEpisodio(6, true, true);
        await montarHome();
        expect(cardDaSerie()).toBeUndefined();
    });

    it('episódio em andamento segue como antes: "T1 E5" e a barra proporcional', async () => {
        salvarEpisodio(5, false);
        await montarHome();

        const card = cardDaSerie();
        expect(card?.querySelector('.card-title')?.textContent).toContain('T1 E5');
        expect(card?.querySelector('.card-title')?.textContent).not.toContain('Próximo');
    });

    it('registro antigo (concluído, sem o próximo gravado) não aparece, e nada quebra', async () => {
        localStorage.setItem('neostream_series_progress', JSON.stringify({
            '7': { seriesId: '7', seriesName: 'Série Nova', season: 1, episode: 5, episodeId: 'e5',
                time: 2650, duration: 2700, completed: true, seriesCompleted: false, updatedAt: 1 },
        }));
        await montarHome();
        expect(cardDaSerie()).toBeUndefined();
    });
});

describe('Continuar Assistindo — a espera da lista de episódios', () => {
    function segurarLista(): (info: SeriesInfo) => void {
        let resolver!: (info: SeriesInfo) => void;
        vi.spyOn(api, 'getSeriesInfo').mockReturnValue(new Promise<SeriesInfo>(res => { resolver = res; }));
        return (info) => resolver(info);
    }
    const textoDaTela = () => document.querySelector('.home-aviso-serie')?.textContent ?? '';

    it('OK mostra "Abrindo...", outro OK não abre filme e só há um player quando a lista chega', async () => {
        salvarFilme('900', 'Filme Qualquer');
        salvarEpisodio(3, false); // o mais recente vai na frente: [Série, Filme]
        const resolver = segurarLista();
        await montarHome();
        await focarFileira();

        tecla(OK);
        expect(textoDaTela()).toMatch(/Abrindo Série Nova/);

        tecla(DIREITA);   // para o card do filme...
        tecla(OK);        // ...e OK nele: tem de ser ignorado na espera
        expect(playerDoFilme()).toBeNull();

        resolver(painel);
        await waitFor(() => expect(player()).not.toBeNull());
        expect(playerDoFilme()).toBeNull();
        expect(document.querySelectorAll('.player-da-serie-de-teste').length).toBe(1);
    });

    it('← na espera não manda o foco para o menu lateral', async () => {
        salvarEpisodio(3, false);
        const resolver = segurarLista();
        await montarHome();
        await focarFileira();

        tecla(OK);
        tecla(ESQUERDA);
        // Sem a trava, o ← do menu lateral e o player recebiam a mesma tecla
        expect(setFocusZone).not.toHaveBeenCalledWith('sidebar');
        resolver(painel);
        await waitFor(() => expect(player()).not.toBeNull());
        expect(document.querySelector('#home-continue .tv-focused')).not.toBeNull();
    });

    it('Voltar cancela: a lista que chega depois não abre player', async () => {
        salvarEpisodio(3, false);
        const resolver = segurarLista();
        await montarHome();
        await focarFileira();

        tecla(OK);
        expect(textoDaTela()).toMatch(/Abrindo/);
        tecla(VOLTAR);
        expect(textoDaTela()).toBe('');

        resolver(painel);
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(player()).toBeNull();
    });

    // Abrir a ficha de outro título na espera cancela a abertura da série: sem
    // isso a lista chegava e o player da série abria POR CIMA da ficha do filme
    it('abrir a ficha de um filme na espera cancela a série: a lista que chega não abre player', async () => {
        salvarEpisodio(3, false);
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([
            { stream_id: 1, name: 'Filme Recente', stream_icon: 'f.jpg', category_id: '1', added: '10' },
        ] as never);
        const resolver = segurarLista();
        await montarHome();
        await waitFor(() => expect(document.querySelector('#home-movies .content-card')).not.toBeNull());

        fireEvent.click(cardDaSerie()!);
        expect(textoDaTela()).toMatch(/Abrindo Série Nova/);
        fireEvent.click(document.querySelector('#home-movies .content-card')!);
        expect(document.querySelector('.ficha-de-teste')).not.toBeNull();
        expect(textoDaTela()).toBe('');

        resolver(painel);
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(player()).toBeNull();
    });
});
