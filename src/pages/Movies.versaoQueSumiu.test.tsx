// @vitest-environment jsdom
//
// O provedor tirou (ou trocou) o id da versão em que a pessoa parou: o
// "Assistir Filme" pedia esse id morto e o filme não abria nunca. Sem a versão
// no catálogo, a página manda o representante do grupo.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';

let pedido: { movieId: string; streamId?: number } | null = null;
vi.mock('../components/MoviePlayer', () => ({
    MoviePlayer: (props: { movieId: string; streamId?: number }) => {
        pedido = { movieId: props.movieId, streamId: props.streamId };
        return <div className="player-de-teste" />;
    },
}));

import { api } from '../services/api';
import { progressService } from '../services/progressService';
import type { VODStream, Category } from '../types';
import { Movies } from './Movies';

function filme(id: number): VODStream {
    return {
        num: id, name: `Filme ${id}`, stream_type: 'movie', stream_id: id, stream_icon: 'capa.jpg',
        container_extension: 'mp4', custom_sid: '', direct_source: '', added: '0', category_id: '1',
        rating: '', rating_5based: 0, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
        cover: '', plot: 'p', cast: 'c', genre: 'g', runtime: '90',
    } as unknown as VODStream;
}

const tecla = (key: string, keyCode: number) => { act(() => { fireEvent.keyDown(window, { key, keyCode }); }); };

beforeEach(() => {
    localStorage.clear();
    pedido = null;
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(Array.from({ length: 10 }, (_, i) => filme(i + 1)));
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([{ category_id: '1', category_name: 'Filmes', parent_id: 0 } as Category]);
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

async function assistirOPrimeiro(): Promise<void> {
    render(<Movies />);
    await waitFor(() => expect(document.querySelectorAll('.movie-card').length).toBeGreaterThan(0));
    await act(async () => { await Promise.resolve(); });
    tecla('Enter', 13); // abre a ficha do 1º filme
    await waitFor(() => expect(document.querySelector('.play-btn')).not.toBeNull());
    await act(async () => { await Promise.resolve(); });
    tecla('Enter', 13); // Assistir
    await waitFor(() => expect(pedido).not.toBeNull());
}

describe('Filmes — Assistir com a versão salva fora do catálogo', () => {
    it('a versão salva sumiu do provedor: toca o representante, não o id morto', async () => {
        progressService.saveMovie({ id: '1', name: 'Filme 1', container: 'mkv', streamId: 99999, time: 900, duration: 7200 });
        await assistirOPrimeiro();
        expect(pedido).toEqual({ movieId: '1', streamId: 1 });
    });

    it('a versão salva ainda existe no catálogo: o player a retoma (nenhum streamId forçado)', async () => {
        progressService.saveMovie({ id: '1', name: 'Filme 1', container: 'mkv', streamId: 2, time: 900, duration: 7200 });
        await assistirOPrimeiro();
        expect(pedido).toEqual({ movieId: '1', streamId: undefined });
    });
});
