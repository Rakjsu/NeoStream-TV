// @vitest-environment jsdom
// Editor de categorias do Kids com mais de uma playlist: a escolha é uma só por perfil e vale em todas.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { api } from '../services/api';
import { parentalService } from '../services/parentalService';
import { playlistService } from '../services/playlistService';
import { KidsCategoriasEditor } from './KidsCategoriasEditor';

const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });
const tecla = (key: string) => fireEvent.keyDown(window, { key });
const assentar = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const entradas = [
    { id: 'a', alias: 'A', addedAt: 1, url: 'http://a.tv:8080', username: 'u', password: 'p' },
    { id: 'b', alias: 'B', addedAt: 2, url: 'http://b.tv:8080', username: 'u', password: 'p' },
];

function abrir(categorias: string[], cadastradas = entradas, ativa = 'a') {
    vi.spyOn(playlistService, 'list').mockReturnValue(cadastradas);
    vi.spyOn(playlistService, 'getActiveId').mockReturnValue(ativa);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias.map((n, i) => cat(String(i + 1), n)));
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
    return render(<KidsCategoriasEditor onClose={() => undefined} />);
}

beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        activeProfileId: 'k1', profiles: [{ id: 'k1', name: 'Pequeno', avatar: '🧒', isKids: true }],
    }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('KidsCategoriasEditor com várias playlists', () => {
    const estado = (c: HTMLElement) => c.querySelector('.kids-cats-estado')?.textContent;

    async function noEditor(ativa: 'a' | 'b', faz: (c: HTMLElement) => void) {
        const tela = abrir(['ESPORTES'], entradas, ativa);
        await assentar();
        faz(tela.container);
        tela.unmount();
        vi.restoreAllMocks();
    }

    it('o que o adulto libera ou bloqueia numa playlist aparece igual na outra, e a tela diz isso', async () => {
        await noEditor('a', c => {
            expect(c.textContent).toContain('vale em todas as playlists');
            expect(estado(c)).toBe('⛔ Bloqueada');
            tecla('Enter');
        });
        await noEditor('b', c => {
            expect(estado(c)).toBe('✅ Liberada por você');
            tecla('Enter');
        });
        await noEditor('a', c => expect(estado(c)).toBe('⛔ Bloqueada'));
        expect(parentalService.getKidsEscolhas('k1')).toEqual({ liberadas: [], bloqueadas: [] });
    });
});
