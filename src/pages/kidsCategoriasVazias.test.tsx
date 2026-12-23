// @vitest-environment jsdom
//
// Perfil Kids: o filtro só sabe o que é adulto pelo nome da categoria. Painel
// que responde null/{}/[] no lugar das categorias fazia a grade infantil
// mostrar tudo. Agora a tela cai no erro (fecha), em vez de abrir.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { kidsFilter } from '../services/kidsFilter';
import type { VODStream } from '../types';
import { Movies } from './Movies';

function filme(id: number, nome: string, cat: string): VODStream {
    return {
        num: id, name: nome, stream_type: 'movie', stream_id: id, stream_icon: 'capa.jpg',
        container_extension: 'mp4', custom_sid: '', direct_source: '', added: '0', category_id: cat,
        rating: '', rating_5based: 0, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
        cover: '', plot: '', cast: '', director: '', genre: '', release_date: '', tmdb_id: '',
    };
}

beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(kidsFilter, 'isKidsActive').mockReturnValue(true);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([filme(1, 'Desenho', '1'), filme(2, 'Filme Adulto', '9')]);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('perfil Kids sem lista de categorias', () => {
    it('o filtro recusa em vez de deixar tudo passar', () => {
        expect(() => kidsFilter.apply([filme(2, 'Filme Adulto', '9')], [])).toThrow(/categorias/);
        // Sem itens não há o que vazar
        expect(kidsFilter.apply([] as VODStream[], []).items).toEqual([]);
    });

    it.each([[null], [{}], [[]]])('Filmes com categorias %j não mostra o conteúdo adulto', async (resposta) => {
        vi.spyOn(api, 'getVodCategories').mockResolvedValue(resposta as never);
        render(<Movies />);
        await waitFor(() => expect(document.querySelector('.movies-error-container')).not.toBeNull());
        expect(document.body.textContent).not.toContain('Filme Adulto');
    });
});
