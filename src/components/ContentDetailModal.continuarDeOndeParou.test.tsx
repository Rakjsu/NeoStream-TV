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

import { api, limparCacheDeCatalogo } from '../services/api';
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

    it('painel falhou: o OK refaz a lista e toca no ponto SALVO (T2 E14), nunca em T1 E1', async () => {
        salvar(2, 14);
        vi.spyOn(api, 'getSeriesInfo')
            .mockRejectedValueOnce(new Error('Failed to fetch'))
            .mockResolvedValue(serie({ '1': [1, 2], '2': [13, 14, 15] }));
        const onPlay = vi.fn();
        abrir('77', onPlay);

        await waitFor(() => expect(botao()).toBe('Continuar'));
        tecla(OK);
        await waitFor(() => expect(onPlay).toHaveBeenCalledTimes(1));
        expect(onPlay.mock.calls[0].slice(0, 2)).toEqual([2, 14]);
    });

    it('painel falhou e o OK refaz a lista: série sem progresso e com especiais toca T1 E1, não o especial', async () => {
        vi.spyOn(api, 'getSeriesInfo')
            .mockRejectedValueOnce(new Error('Failed to fetch'))
            .mockResolvedValue(serie({ '0': [1], '1': [1, 2] }));
        const onPlay = vi.fn();
        abrir('77', onPlay);

        await waitFor(() => expect(botao()).toBe('Assistir'));
        tecla(OK);
        await waitFor(() => expect(onPlay).toHaveBeenCalledTimes(1));
        expect(onPlay.mock.calls[0].slice(0, 2)).toEqual([1, 1]);
    });

    it('painel falhou e o OK refaz a lista: registro antigo concluído (sem "proximo") toca o SEGUINTE', async () => {
        progressService.saveSeries({
            seriesId: '77', seriesName: 'Série de Teste', poster: '', season: 1, episode: 5,
            episodeId: 't1e5', time: 2650, duration: 2700,
        });
        vi.spyOn(api, 'getSeriesInfo')
            .mockRejectedValueOnce(new Error('Failed to fetch'))
            .mockResolvedValue(serie({ '1': [4, 5, 6] }));
        const onPlay = vi.fn();
        abrir('77', onPlay);

        await waitFor(() => expect(botao()).toBe('Continuar'));
        tecla(OK);
        await waitFor(() => expect(onPlay).toHaveBeenCalledTimes(1));
        expect(onPlay.mock.calls[0].slice(0, 2)).toEqual([1, 6]);
    });

    it('a lista falha de novo: avisa em vez de tocar às cegas', async () => {
        salvar(2, 14);
        vi.spyOn(api, 'getSeriesInfo').mockRejectedValue(new Error('Failed to fetch'));
        const onPlay = vi.fn();
        abrir('77', onPlay);

        await waitFor(() => expect(botao()).toBe('Continuar'));
        tecla(OK);
        await waitFor(() => expect(document.querySelector('.modal-play-aviso')).not.toBeNull());
        expect(onPlay).not.toHaveBeenCalled();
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

describe('reabrir a MESMA série sem desmontar a ficha (Séries)', () => {
    it('depois de um OK que deu certo, fechar e reabrir não deixa o botão preso em "Abrindo..."', async () => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1, 2] }));
        let entregar: (aviso: null) => void = () => {};
        const onPlay = vi.fn(() => new Promise<null>(resolve => { entregar = resolve; }));
        const props = {
            onClose: () => {}, contentId: '77', contentType: 'series' as const,
            contentData: { name: 'Série de Teste', cover: '' }, onPlay,
        };
        const { rerender } = render(<ContentDetailModal isOpen {...props} />);
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));
        tecla(OK);
        expect(botao()).toBe('Abrindo...');

        // a tela fecha a ficha ao abrir o player, e só depois a fila chega
        rerender(<ContentDetailModal isOpen={false} {...props} />);
        await act(async () => { entregar(null); });
        rerender(<ContentDetailModal isOpen {...props} />);

        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));
        tecla(OK);
        expect(onPlay).toHaveBeenCalledTimes(2);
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

    it('série com dez atores: a faixa mostra os oito que cabem na ficha larga', async () => {
        const nomes = Array.from({ length: 10 }, (_, i) => `Ator ${i + 1}`).join(', ');
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1] }, { plot: 'p', cast: nomes }));
        abrir();

        await waitFor(() => expect(document.querySelectorAll('.cast-name').length).toBe(8));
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

    it('o ano do NOME é só preferência: sem resultado naquele ano, busca de novo sem ele', async () => {
        vi.spyOn(api, 'getVodInfo').mockResolvedValue({ info: [], movie_data: {} } as never);
        vi.mocked(searchMovieByName).mockClear();
        vi.mocked(searchMovieByName).mockImplementation(async (_nome, ano) => (
            ano ? null : { id: 9, title: 'Nome', overview: 'Sinopse do TMDB' } as never
        ));
        render(
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="505" contentType="movie"
                contentData={{ name: 'Nome (2023)', cover: '' }} onPlay={() => {}}
            />
        );
        await waitFor(() => expect(sinopse()).toBe('Sinopse do TMDB'));
        expect(searchMovieByName).toHaveBeenCalledWith('Nome (2023)', '2023');
        expect(searchMovieByName).toHaveBeenCalledWith('Nome (2023)');
        vi.mocked(searchMovieByName).mockImplementation(async () => null);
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

describe('reabrir com o painel ainda pendente', () => {
    it('Carregando...: ↓ e OK não tocam o 1º episódio da lista antiga', async () => {
        const info = vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1, 2, 3] }));
        const onPlay = vi.fn();
        const props = {
            onClose: () => {}, contentId: '77', contentType: 'series' as const,
            contentData: { name: 'Série de Teste', cover: '' }, onPlay,
        };
        const { rerender } = render(<ContentDetailModal isOpen {...props} />);
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));

        rerender(<ContentDetailModal isOpen={false} {...props} />);
        info.mockReturnValue(new Promise(() => {}));
        rerender(<ContentDetailModal isOpen {...props} />);
        await waitFor(() => expect(botao()).toBe('Carregando...'));

        tecla(OK);
        tecla(40);
        tecla(OK);
        expect(onPlay).not.toHaveBeenCalled();
    });
});

describe('item 43 — campo estranho do get_series_info não derruba a ficha', () => {
    it.each([
        ['gênero em lista', { genre: ['Drama'], plot: 'Sinopse boa' }],
        ['gênero número', { genre: 5, plot: 'Sinopse boa' }],
        ['sinopse em objeto', { genre: 'Drama', plot: { a: 1 } }],
    ])('%s', async (_nome, info) => {
        vi.spyOn(api, 'getSeriesInfo').mockResolvedValue(serie({ '1': [1] }, info));
        abrir();
        await waitFor(() => expect(botao()).toBe('Assistir T1 E1'));
        expect(document.querySelector('.modal-overview')).not.toBeNull();
    });
});

describe('item 49 — sinopse curta: descer do X rola o miolo até o elenco', () => {
    it('↑ (X) e ↓ rolam o miolo até o fim, mesmo sem a zona da sinopse', async () => {
        const rolar = vi.fn();
        Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, writable: true, value: rolar });
        Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
            configurable: true,
            // só o miolo tem altura: a sinopse não pode parecer cortada (isso criaria a zona da sinopse)
            get(this: HTMLElement) { return this.classList.contains('modal-corpo') ? 777 : 0; },
        });
        try {
            vi.spyOn(api, 'getVodInfo').mockResolvedValue({ info: {}, movie_data: {} } as never);
            render(
                <ContentDetailModal
                    isOpen onClose={() => {}} contentId="900" contentType="movie"
                    contentData={{ name: 'Filme Curto', cover: '', plot: 'Sinopse curta.' }} onPlay={() => {}}
                />
            );
            tecla(38);
            tecla(40);
            expect(rolar).toHaveBeenLastCalledWith(0, 777);
        } finally {
            delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
            delete (Element.prototype as unknown as Record<string, unknown>).scrollTo;
        }
    });
});

describe('cache do get_vod_info', () => {
    it('trocar de provedor (limparCacheDeCatalogo) não mostra o filme do provedor anterior', async () => {
        const vod = vi.spyOn(api, 'getVodInfo');
        const sinopse = () => document.querySelector('.modal-overview')?.textContent ?? '';
        const filme = () => (
            <ContentDetailModal
                isOpen onClose={() => {}} contentId="601" contentType="movie"
                contentData={{ name: 'Filme Z', cover: '' }} onPlay={() => {}}
            />
        );
        vod.mockResolvedValue({ info: { plot: 'Sinopse do provedor A' }, movie_data: {} } as never);
        const a = render(filme());
        await waitFor(() => expect(sinopse()).toBe('Sinopse do provedor A'));
        a.unmount();

        limparCacheDeCatalogo();
        vod.mockResolvedValue({ info: { plot: 'Sinopse do provedor B' }, movie_data: {} } as never);
        render(filme());
        await waitFor(() => expect(sinopse()).toBe('Sinopse do provedor B'));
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
