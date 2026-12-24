// @vitest-environment jsdom
//
// #46 — uma das três listas falhando (ou travando) zerava a Home inteira, e
// quem desligou "Filmes e Séries" continuava baixando os dois catálogos e
// vendo cartões, atalhos e fileiras da seção escondida.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, act } from '@testing-library/react';
import type { LiveStream, Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { sectionVisibility } from '../services/sectionVisibility';
import { profileService } from '../services/profileService';
import { Home } from './Home';

const canais = Array.from({ length: 4 }, (_, i) => ({ stream_id: i + 1, name: `Canal ${i}`, category_id: '1' })) as unknown as LiveStream[];
const filmes = [{ stream_id: 1, name: 'Filme Um', stream_icon: 'f.jpg', category_id: '1', added: '10' }] as unknown as VODStream[];
const series = [{ series_id: 1, name: 'Série Um', cover: 's.jpg', category_id: '2', last_modified: '10' }] as unknown as Series[];

let navegou: string[];
function montar() {
    navegou = [];
    render(<Home onNavigate={p => navegou.push(p)} onRequestExit={() => {}} onCancelExit={() => {}} />);
}
function tecla(keyCode: number) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true })); });
}
const valores = () => Array.from(document.querySelectorAll('.stat-card .stat-value')).map(v => v.textContent);

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
    vi.spyOn(api, 'getSeries').mockResolvedValue(series);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('Home — falha parcial', () => {
    it('a lista de séries falha: canais, filmes e fileiras que chegaram aparecem, e o aviso diz o que faltou', async () => {
        vi.spyOn(api, 'getSeries').mockRejectedValue(new Error('timeout'));
        montar();
        await waitFor(() => expect(valores()).toEqual(['4', '1', '0']));
        expect(document.querySelector('#home-movies .card-title')?.textContent).toBe('Filme Um');
        expect(document.querySelector('.home-load-error-text')?.textContent).toContain('Séries');
        expect(document.querySelector('.home-load-error-text')?.textContent).toContain('timeout');
    });
});

describe('Home — seção desligada', () => {
    it('Filmes e Séries desligado: não baixa os catálogos e não mostra cartão, atalho nem fileira', async () => {
        sectionVisibility.set({ vod: false });
        montar();
        await waitFor(() => expect(valores()).toEqual(['4']));
        expect(api.getVODStreams).not.toHaveBeenCalled();
        expect(api.getSeries).not.toHaveBeenCalled();
        expect(document.querySelector('#home-movies')).toBeNull();
        const atalhos = Array.from(document.querySelectorAll('.quick-label')).map(l => l.textContent);
        expect(atalhos).toEqual(['TV ao Vivo', 'Favoritos', 'Configurações']);
    });

    it('TV ao vivo desligada: o OK no primeiro cartão abre Filmes, não a TV', async () => {
        sectionVisibility.set({ tv: false });
        montar();
        await waitFor(() => expect(valores()).toEqual(['1', '1']));
        expect(api.getLiveStreams).not.toHaveBeenCalled();
        tecla(13);
        expect(navegou).toEqual(['movies']);
    });

    it('perfil Kids com as categorias falhando: a lista sai inteira, o filtro não fica aberto', async () => {
        vi.spyOn(profileService, 'getActiveProfile').mockReturnValue({ id: 'k', name: 'K', isKids: true } as never);
        vi.spyOn(api, 'getVodCategories').mockRejectedValue(new Error('x'));
        // Categorias VAZIAS com itens fazem o filtro recusar a lista (não há
        // como saber o que é adulto), então as listas que estão certas
        // precisam das categorias de verdade neste teste
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([{ category_id: '1', category_name: 'Desenhos', parent_id: 0 }]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([{ category_id: '2', category_name: 'Infantil', parent_id: 0 }]);
        montar();
        await waitFor(() => expect(valores()).toEqual(['4', '0', '1']));
        expect(document.querySelector('#home-movies')).toBeNull();
        expect(document.querySelector('.home-load-error-text')?.textContent).toContain('Filmes');
    });

    // O filtro é o do perfil que PEDIU a lista: se o perfil muda enquanto ela
    // baixa, o `apply` sem `forcar` consultaria o perfil de agora (adulto) e
    // deixaria o título adulto passar para a tela de um perfil que era Kids.
    it('perfil Kids que vira adulto durante a carga: o título adulto não aparece nem é gravado', async () => {
        const perfil = vi.spyOn(profileService, 'getActiveProfile').mockReturnValue({ id: 'k', name: 'K', isKids: true } as never);
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([{ category_id: '1', category_name: 'Desenhos', parent_id: 0 }]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([{ category_id: '2', category_name: 'Infantil', parent_id: 0 }]);
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([
            { category_id: '8', category_name: 'Desenhos', parent_id: 0 },
            { category_id: '9', category_name: 'ADULTOS', parent_id: 0 },
        ]);
        let chegou!: (lista: VODStream[]) => void;
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<VODStream[]>(res => { chegou = res; }));
        montar();
        await waitFor(() => expect(valores()[0]).toBe('4'));

        perfil.mockReturnValue({ id: 'a', name: 'A', isKids: false } as never);
        await act(async () => {
            chegou([
                { stream_id: 5, name: 'PROIBIDO', stream_icon: 'p.jpg', category_id: '9', added: '20' },
                { stream_id: 6, name: 'Filme Seguro', stream_icon: 's.jpg', category_id: '8', added: '10' },
            ] as unknown as VODStream[]);
            await new Promise(r => setTimeout(r, 0));
        });

        await waitFor(() => expect(document.body.textContent).toContain('Filme Seguro'));
        expect(document.body.textContent).not.toContain('PROIBIDO');
        const guardado = Array.from({ length: localStorage.length }, (_, k) => localStorage.getItem(localStorage.key(k)!)).join('');
        expect(guardado).not.toContain('PROIBIDO');
    });
});
