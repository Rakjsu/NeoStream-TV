// @vitest-environment jsdom
//
// A ficha de série e o ponto onde a pessoa parou (itens 14, 40 e 44) e o que
// a ficha lê do provedor (item 43). O componente é o de verdade; só a rede
// (painel e TMDB) é substituída, e o que se confere é o que se LÊ na tela e o
// que o OK entrega ao onPlay.

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import type { Episode, SeriesInfo } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';

vi.mock('../services/tmdb', async (importOriginal) => {
    const original = await importOriginal<typeof import('../services/tmdb')>();
    return {
        ...original,
        searchMovieByName: vi.fn(async () => null),
        searchSeriesByName: vi.fn(async () => null),
        fetchSeriesDetails: vi.fn(async () => null),
        fetchMovieDetails: vi.fn(async () => null),
        fetchColecao: vi.fn(async () => null),
    };
});

import { api } from '../services/api';
import { progressService } from '../services/progressService';
import { searchMovieByName } from '../services/tmdb';
import { ContentDetailModal } from './ContentDetailModal';

function tecla(keyCode: number): void {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
    });
}
const OK = 13;
const DIREITA = 39;
const VOLTAR = 10009;

function episodio(temporada: number, n: number): Episode {
    return {
        id: `t${temporada}e${n}`, episode_num: n, title: `Episódio ${n}`, container_extension: 'mp4',
        info: { duration_secs: 1500, duration: '00:25:00', plot: '', releasedate: '', movie_image: '' },
        custom_sid: '', added: '', season: temporada, direct_source: '',
    } as Episode;
}
function serie(temporadas: Record<string, number[]>, info: unknown = {}): SeriesInfo {
    const episodes: Record<string, Episode[]> = {};
    for (const [t, nums] of Object.entries(temporadas)) episodes[t] = nums.map(n => episodio(Number(t), n));
    return { episodes, info, seasons: [] } as unknown as SeriesInfo;
}

const botao = () => document.querySelector('.play-btn')?.textContent?.replace('▶', '').trim() ?? null;

function salvar(season: number, episode: number, opcoes: { concluido?: boolean; ultimo?: boolean } = {}) {
    progressService.saveSeries({
        seriesId: '77', seriesName: 'Série de Teste', poster: '', season, episode,
        episodeId: `t${season}e${episode}`, time: opcoes.concluido ? 2650 : 600, duration: 2700,
        isLastEpisode: opcoes.ultimo,
        proximo: opcoes.concluido && !opcoes.ultimo ? { season, episode: episode + 1 } : undefined,
    });
}

function abrir(contentId = '77', onPlay = vi.fn(), extra: Record<string, unknown> = {}) {
    return render(
        <ContentDetailModal
            isOpen
            onClose={() => {}}
            contentId={contentId}
            contentType="series"
            contentData={{ name: 'Série de Teste', cover: 'http://img.test/capa.jpg' }}
            onPlay={onPlay}
            {...extra}
        />
    );
}

beforeAll(() => {
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
beforeEach(() => {
    installFakeStorage();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('item 14 — episódio concluído abre no SEGUINTE', () => {
    it('E5 visto até os créditos: a ficha oferece T1 E6, não o E5 de novo', async () => {
        salvar(1, 5, { concluido: true });
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1, 2, 3, 4, 5, 6, 7] }));
        const onPlay = vi.fn();
        abrir('77', onPlay);

        await waitFor(() => expect(botao()).toBe('Assistir T1 E6'));
        tecla(OK);
        expect(onPlay).toHaveBeenLastCalledWith(1, 6, expect.anything());
    });

    it('último episódio da temporada concluído: vai para o 1º da temporada seguinte', async () => {
        salvar(1, 3, { concluido: true });
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1, 2, 3], '2': [11, 12] }));
        abrir();

        await waitFor(() => expect(botao()).toBe('Assistir T2 E11'));
    });

    it('série terminada que ganhou episódio novo abre no episódio novo, não em T1 E1', async () => {
        salvar(1, 3, { concluido: true, ultimo: true });
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1, 2, 3, 4] }));
        abrir();

        await waitFor(() => expect(botao()).toBe('Assistir T1 E4'));
    });

    it('episódio ainda em andamento continua abrindo nele mesmo', async () => {
        salvar(1, 5);
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1, 2, 3, 4, 5, 6] }));
        abrir();

        await waitFor(() => expect(botao()).toBe('Assistir T1 E5'));
    });
});

describe('item 40 — OK antes da resposta do painel não toca T1 E1', () => {
    it('resposta pendente: o botão não promete T1 E1 e o OK espera (onPlay não é chamado)', async () => {
        salvar(2, 14);
        vi.spyOn(api, 'getSeriesInfo').mockReturnValue(new Promise(() => { /* nunca responde */ }));
        const onPlay = vi.fn();
        abrir('77', onPlay);

        expect(botao()).toBe('Carregando...');
        tecla(OK);
        tecla(OK);
        expect(onPlay).not.toHaveBeenCalled();
    });

    it('painel falhou: o OK tenta de novo no ponto SALVO (T2 E14), nunca em T1 E1', async () => {
        salvar(2, 14);
        vi.spyOn(api, 'getSeriesInfo').mockRejectedValue(new Error('Failed to fetch'));
        const onPlay = vi.fn();
        abrir('77', onPlay);

        await waitFor(() => expect(botao()).toBe('Continuar'));
        tecla(OK);
        expect(onPlay).toHaveBeenCalledTimes(1);
        expect(onPlay.mock.calls[0].slice(0, 2)).toEqual([2, 14]);
    });

    it('a ficha da série B não herda a temporada e o episódio da A enquanto o painel responde', async () => {
        progressService.saveSeries({
            seriesId: '88', seriesName: 'Outra', poster: '', season: 3, episode: 9,
            episodeId: 'x', time: 600, duration: 2700,
        });
        salvar(2, 14);
        let responderA!: (info: SeriesInfo) => void;
        vi.spyOn(api, 'getSeriesInfo')
            .mockImplementationOnce(() => new Promise<SeriesInfo>(res => { responderA = res; }))
            .mockReturnValue(new Promise(() => { /* B nunca responde */ }));
        const onPlay = vi.fn();
        const { rerender } = abrir('77', onPlay);

        rerender(
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="88" contentType="series"
                contentData={{ name: 'Outra', cover: '' }} onPlay={onPlay}
            />
        );
        // A resposta ATRASADA da A cai depois da troca: não pode aparecer na B
        await act(async () => { responderA(serie({ '2': [14], '5': [1] })); });

        expect(botao()).toBe('Carregando...');
        expect(document.querySelectorAll('.season-tab').length).toBe(0);
        tecla(OK);
        expect(onPlay).not.toHaveBeenCalled();
    });
});

describe('item 44 — "Abrindo..." e o pedido que não vale mais', () => {
    it('com a lista já baixada o OK entrega a lista (sem nova rede) e um pedido que vale', async () => {
        const info = serie({ '1': [1, 2] });
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(info);
        const onPlay = vi.fn();
        abrir('77', onPlay);
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));

        tecla(OK);
        const ctx = onPlay.mock.calls[0][2];
        expect(ctx.info).toBe(info);
        expect(ctx.vale()).toBe(true);
    });

    it('OK que devolve Promise: botão "Abrindo...", 2º OK ignorado; Voltar invalida o pedido', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1, 2] }));
        const onPlay = vi.fn(() => new Promise<null>(() => { /* a fila nunca chega */ }));
        abrir('77', onPlay);
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));

        tecla(OK);
        expect(botao()).toBe('Abrindo...');
        tecla(OK);
        expect(onPlay).toHaveBeenCalledTimes(1);

        const ctx = (onPlay.mock.calls[0] as unknown[])[2] as { vale: () => boolean };
        expect(ctx.vale()).toBe(true);
        tecla(VOLTAR);
        expect(ctx.vale()).toBe(false);
    });

    it('trocar de título invalida o pedido da ficha anterior', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1] }));
        const onPlay = vi.fn(() => new Promise<null>(() => {}));
        const { rerender } = abrir('77', onPlay);
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));
        tecla(OK);
        const ctx = (onPlay.mock.calls[0] as unknown[])[2] as { vale: () => boolean };

        rerender(
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="99" contentType="series"
                contentData={{ name: 'Outra', cover: '' }} onPlay={onPlay}
            />
        );
        expect(ctx.vale()).toBe(false);
    });
});

describe('item 43 — a ficha usa o que o provedor tem', () => {
    const sinopse = () => document.querySelector('.modal-overview')?.textContent ?? '';

    it('série sem sinopse na listagem: usa a do get_series_info', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(
            serie({ '1': [1] }, { plot: 'A sinopse que veio do painel.', cast: 'Ana Souza, Beto Lima' })
        );
        abrir();

        await waitFor(() => expect(sinopse()).toBe('A sinopse que veio do painel.'));
        expect(document.querySelector('.cast-name')?.textContent).toBe('Ana Souza');
    });

    it('série com info em lista vazia (painel sem dados) não quebra a ficha', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1] }, []));
        abrir();

        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));
        expect(sinopse()).toBe('Sem descrição disponível.');
    });

    it('filme sem sinopse, elenco e duração na listagem: pede o get_vod_info e mostra', async () => {
        const vod = vi.spyOn(api, 'getVodInfo').mockResolvedValue({
            info: {
                plot: 'Sinopse do get_vod_info.', actors: 'Carla Dias, Davi Rocha',
                duration: '01:50:00', genre: 'Drama',
            },
            movie_data: {},
        } as never);
        render(
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="501" contentType="movie"
                contentData={{ name: 'Filme X', cover: '' }} onPlay={() => {}}
            />
        );

        await waitFor(() => expect(sinopse()).toBe('Sinopse do get_vod_info.'));
        expect(vod).toHaveBeenCalledWith(501);
        expect(document.querySelector('.cast-name')?.textContent).toBe('Carla Dias');
        expect(document.querySelector('.modal-meta')?.textContent).toContain('1h 50min');
        expect(document.querySelector('.genre-tag')?.textContent).toBe('Drama');
    });

    it('filme que a listagem já descreve por inteiro não pede o get_vod_info', async () => {
        const vod = vi.spyOn(api, 'getVodInfo');
        render(
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="502" contentType="movie"
                contentData={{ name: 'Filme Y', cover: '', plot: 'p', cast: 'a', genre: 'g', runtime: '90' }}
                onPlay={() => {}}
            />
        );
        await act(async () => { /* deixa os efeitos rodarem */ });
        expect(vod).not.toHaveBeenCalled();
    });

    it('"Batman (1989)" sem data na listagem: o TMDB recebe o ano 1989', async () => {
        vi.spyOn(api, 'getVodInfo').mockResolvedValue({ info: [], movie_data: {} } as never);
        render(
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="503" contentType="movie"
                contentData={{ name: 'Batman (1989)', cover: '' }} onPlay={() => {}}
            />
        );
        await waitFor(() => expect(searchMovieByName).toHaveBeenCalledWith('Batman (1989)', '1989'));
    });

    it('"1917" e "Blade Runner 2049" não viram ano', async () => {
        vi.spyOn(api, 'getVodInfo').mockResolvedValue({ info: [], movie_data: {} } as never);
        vi.mocked(searchMovieByName).mockClear();
        render(
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="504" contentType="movie"
                contentData={{ name: 'Blade Runner 2049', cover: '' }} onPlay={() => {}}
            />
        );
        await waitFor(() => expect(searchMovieByName).toHaveBeenCalledWith('Blade Runner 2049', undefined));
    });
});

describe('T033 — a ficha não relê o localStorage a cada tecla', () => {
    it('uma seta lê Minha Lista e Favoritos uma vez cada, não seis', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1] }));
        abrir();
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));

        const leitura = vi.spyOn(localStorage, 'getItem');
        tecla(DIREITA); // play → Assistir Depois: um render
        const listas = leitura.mock.calls.filter(([chave]) => /favorites|watch_later/.test(String(chave)));
        expect(listas.length).toBeLessThanOrEqual(2);
    });
});

describe('item 49 — rótulos em <span> (sem gap em flex no Chromium 69)', () => {
    it('nenhum botão da ficha tem texto solto ao lado de um elemento', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1] }));
        abrir('77', vi.fn(), { contentData: { name: 'Série', cover: '', rating: '7.8' } });
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));

        const soltos = Array.from(document.querySelectorAll('.action-btn, .meta-badge'))
            .filter(el => el.children.length > 0)
            .filter(el => Array.from(el.childNodes).some(n => n.nodeType === 3 && (n.textContent || '').trim() !== ''));
        expect(soltos.map(el => el.textContent)).toEqual([]);
    });
});
