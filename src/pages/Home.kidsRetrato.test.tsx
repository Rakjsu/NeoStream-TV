// @vitest-environment jsdom
//
// O retrato da Home do Kids só vale para as MESMAS escolhas do adulto: se o
// adulto bloqueia uma categoria depois, o retrato antigo (que ainda traz os
// títulos dela) não pode abrir, nem enquanto a lista baixa, nem com o provedor fora.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import type { LiveStream, Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { parentalService } from '../services/parentalService';
import { listaAtivaId } from '../services/kidsFilter';
import { Home } from './Home';

const filmes = [
    { stream_id: 1, name: 'Desenho Violento', stream_icon: 'a.jpg', category_id: '1', added: '30' },
    { stream_id: 2, name: 'Filme Bom', stream_icon: 'b.jpg', category_id: '2', added: '20' },
] as unknown as VODStream[];
const canais = [{ stream_id: 1, name: 'Canal', category_id: '1' }] as unknown as LiveStream[];
const series = [{ series_id: 7, name: 'Série', cover: 's.jpg', category_id: '1', last_modified: '10' }] as unknown as Series[];
const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });

const nomes = () => Array.from(document.querySelectorAll('#home-movies .card-title')).map(t => t.textContent);
const montar = () => render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
const espera = (ms = 0) => act(() => new Promise<void>(r => setTimeout(r, ms)));

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [{ id: 'kid', name: 'K', isKids: true, avatar: 'k', createdAt: '' }], activeProfileId: 'kid',
    }));
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getSeries').mockResolvedValue(series);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue([cat('1', 'DESENHOS')]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([cat('1', 'DESENHOS')]);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([cat('1', 'DESENHOS'), cat('2', 'INFANTIL')]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

async function primeiraVisita() {
    const r = montar();
    await waitFor(() => expect(nomes()).toContain('Desenho Violento'));
    await waitFor(() => expect(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).some(k => k.startsWith('neostream_catalog_cache_home'))).toBe(true));
    r.unmount();
}

describe('Home do Kids — retrato e escolhas do adulto', () => {
    it('categoria bloqueada depois: o retrato não abre com os títulos dela, com a lista pendente', async () => {
        await primeiraVisita();
        expect(parentalService.setKidsEscolha('kid', listaAtivaId(), 'desenhos', 'bloquear')).toBe(true);
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<never>(() => {}));
        montar();
        await espera(20);
        expect(document.body.textContent).not.toContain('Desenho Violento');
    });

    it('categoria bloqueada depois: o retrato não abre com os títulos dela, com o provedor fora', async () => {
        await primeiraVisita();
        expect(parentalService.setKidsEscolha('kid', listaAtivaId(), 'desenhos', 'bloquear')).toBe(true);
        vi.spyOn(api, 'getVODStreams').mockRejectedValue(new Error('fora'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        montar();
        await espera(20);
        expect(document.body.textContent).not.toContain('Desenho Violento');
    });

    it('sem mudança do adulto, o retrato segue abrindo na hora', async () => {
        await primeiraVisita();
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<never>(() => {}));
        montar();
        expect(nomes()).toContain('Desenho Violento');
    });
});
