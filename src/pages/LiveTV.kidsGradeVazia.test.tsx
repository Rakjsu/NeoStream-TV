// @vitest-environment jsdom
//
// No Kids, ocultar o ÚNICO canal da grade (pela ficha ou pelo 🔵 do card)
// deixava a tela sem foco nenhum: grade vazia, OK e ↓ mudos, e só o ↑ trazia
// o anel de volta, sem nada na tela dizendo isso. E ocultar, pelo menu, a
// categoria do canal da ficha (estando em Todos) deixava a ficha aberta, com
// o ▶ Assistir tocando sem PIN o canal que o adulto acabou de ocultar.
//
// A página roda DE VERDADE e tudo sai pelo controle; só a rede e o player são dublês.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgService } from '../services/epgService';
import { parentalService } from '../services/parentalService';
import { hiddenCategories } from '../services/liveExtras';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string }) => <div data-testid="player">{props.title}</div>,
}));

import { LiveTV } from './LiveTV';

function canal(id: number, name: string, categoria = '1'): LiveStream {
    return {
        num: id, name, stream_type: 'live', stream_id: id, stream_icon: '', epg_channel_id: '', added: '',
        category_id: categoria, custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
    };
}
const CATEGORIAS: Category[] = [
    { category_id: '1', category_name: 'Infantil', parent_id: 0 },
    { category_id: '2', category_name: 'Desenhos', parent_id: 0 },
];

function tecla(key: string) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
async function assentar() { await act(async () => { await Promise.resolve(); }); }
async function abrir(canais: LiveStream[]) {
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    await screen.findByText(canais[0].name);
    await assentar();
}
const focados = () => document.querySelectorAll('.tv-focused').length;

beforeEach(async () => {
    installFakeStorage();
    sessionStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    clearSearchCatalogCache();
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [{ id: 'p', name: 'P', isKids: true, avatar: 'a', createdAt: '' }], activeProfileId: 'p',
    }));
    await parentalService.set('1234');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Kids: grade que esvazia ao ocultar', () => {
    it('ocultar pela ficha o único canal deixa o foco no botão do menu', async () => {
        await abrir([canal(1, 'Canal Alfa')]);
        tecla('Enter'); // ficha
        await assentar();
        expect(document.querySelector('.preview-details')).not.toBeNull();
        tecla('ColorF3Blue');
        await assentar();
        expect(document.querySelector('.preview-details')).toBeNull();
        expect(document.querySelectorAll('.channel-card').length).toBe(0);
        expect(focados()).toBeGreaterThan(0);
        expect(document.querySelector('.tv-focused.category-toggle-btn')).not.toBeNull();
    });

    it('ocultar pelo 🔵 na grade o único canal também deixa um foco na tela', async () => {
        await abrir([canal(1, 'Canal Alfa')]);
        tecla('ColorF3Blue');
        await assentar();
        expect(document.querySelectorAll('.channel-card').length).toBe(0);
        expect(focados()).toBeGreaterThan(0);
    });

    it('ocultar, pelo menu, a categoria do canal da ficha estando em Todos fecha a ficha', async () => {
        await abrir([canal(1, 'Canal Alfa'), canal(3, 'Canal Charlie', '2')]);
        tecla('Enter'); // ficha do Canal Alfa
        await assentar();
        expect(document.querySelector('.preview-details')).not.toBeNull();
        tecla('ArrowUp'); // da ficha para a grade
        tecla('ArrowUp'); // da grade para o topo
        tecla('ArrowRight');
        tecla('Enter'); // menu de categorias
        await assentar();
        tecla('ArrowDown'); tecla('ArrowDown'); // Infantil
        tecla('ColorF3Blue'); // oculta a categoria sob o foco
        await assentar();
        expect(hiddenCategories.get().has('1')).toBe(true);
        expect(document.querySelector('.preview-details')).toBeNull();
    });
});
