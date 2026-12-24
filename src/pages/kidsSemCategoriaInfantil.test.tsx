// @vitest-environment jsdom
//
// Kids por permissão (item 53): numa lista em que NENHUMA categoria é
// reconhecida como infantil, a grade não pode ficar vazia sem explicação. A
// tela diz que nenhuma categoria infantil foi achada e onde o adulto libera.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import { api } from '../services/api';
import { kidsFilter } from '../services/kidsFilter';
import type { VODStream } from '../types';
import { Movies } from './Movies';
import { writeCatalog, trimVod, trimCategory } from '../services/catalogCache';

function filme(id: number, nome: string, cat: string): VODStream {
    return {
        num: id, name: nome, stream_type: 'movie', stream_id: id, stream_icon: 'capa.jpg',
        container_extension: 'mp4', custom_sid: '', direct_source: '', added: '0', category_id: cat,
        rating: '', rating_5based: 0, backdrop_path: [], youtube_trailer: '', episode_run_time: '',
        cover: '', plot: '', cast: '', director: '', genre: '', release_date: '', tmdb_id: '',
    };
}
const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });

beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(kidsFilter, 'isKidsActive').mockReturnValue(true);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([filme(1, 'Filme de Terror', '1'), filme(2, 'Lançamento', '2')]);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('Kids sem nenhuma categoria infantil reconhecida', () => {
    it('Filmes explica que nenhuma categoria infantil foi achada e onde o adulto libera', async () => {
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([cat('1', 'FILMES | TERROR'), cat('2', 'LANÇAMENTOS')]);
        render(<Movies />);
        expect(await screen.findByText(/Nenhuma categoria de filmes liberada para o Kids/)).toBeTruthy();
        expect(screen.getByText(/Categorias que o Kids pode ver/)).toBeTruthy();
        // A causa genérica seria falsa aqui: ninguém buscou nada
        expect(document.body.textContent).not.toContain('Tente buscar por outro termo');
        expect(document.body.textContent).not.toContain('Nenhum filme encontrado');
        expect(document.body.textContent).not.toContain('Filme de Terror');
    });

    it('com uma categoria infantil, mostra só ela e não avisa nada', async () => {
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([cat('1', 'FILMES | TERROR'), cat('2', 'INFANTIL')]);
        render(<Movies />);
        expect(await screen.findByText('Lançamento')).toBeTruthy();
        expect(document.body.textContent).not.toContain('Filme de Terror');
        expect(screen.queryByText(/liberada para o Kids/)).toBeNull();
    });

    it('abrindo pelo catálogo guardado, com a rede pendente ou caída, não diz "Tente buscar por outro termo"', async () => {
        writeCatalog('vod', [{ stream_id: 1, name: 'Filme de Terror', category_id: '1' }] as never, trimVod);
        writeCatalog('vod-cats', [cat('1', 'FILMES | TERROR')], trimCategory);
        const redes = [() => new Promise<never>(() => undefined), () => Promise.reject(new Error('sem rede'))];
        for (const rede of redes) {
            vi.spyOn(api, 'getVodCategories').mockImplementation(rede as never);
            vi.spyOn(api, 'getVODStreams').mockImplementation(rede as never);
            const { unmount } = render(<Movies />);
            expect(await screen.findByText(/Nenhuma categoria de filmes liberada para o Kids/)).toBeTruthy();
            expect(document.body.textContent).not.toContain('Tente buscar por outro termo');
            unmount();
            vi.restoreAllMocks();
            vi.spyOn(kidsFilter, 'isKidsActive').mockReturnValue(true);
        }
    });
});
