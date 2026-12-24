// @vitest-environment jsdom
//
// T044 — o controle Samsung tem GUIA e INFO, e é neles que a mão vai primeiro
// para ver a programação. Nenhum dos dois fazia nada: a TV nem entregava a
// tecla ao app (sem registerKey) e o hook não conhecia o nome.
//
// A tecla chega como a TV entrega: pelo nome (event.key) ou, com 'Unidentified',
// só pelo keyCode que a própria TV informou em tvinputdevice.getKey.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { epgService } from '../services/epgService';
import { aprenderCodigoDaTecla } from '../hooks/useTVNavigation';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string }) => <div data-testid="player">{props.title}</div>,
}));

import { LiveTV } from './LiveTV';

const canal = (stream_id: number, name: string): LiveStream => ({
    num: stream_id, name, stream_type: 'live', stream_id, stream_icon: '', epg_channel_id: `epg.${stream_id}`,
    added: '', category_id: '1', custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
});
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Esportes', parent_id: 0 }];

function tecla(key: string, keyCode = 0) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })); });
}
const assentar = () => act(async () => { await Promise.resolve(); });

async function abrir(setFocusZone: (z: FocusZone) => void = () => { /* não interessa */ }, lista?: Promise<LiveStream[]>) {
    vi.spyOn(api, 'getLiveStreams').mockImplementation(() => lista ?? Promise.resolve([canal(1, 'ESPN HD'), canal(2, 'Globo HD')]));
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
    vi.spyOn(epgService, 'getDayEpg').mockResolvedValue([]);
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    if (lista) return;
    await screen.findByText('ESPN HD');
    await assentar();
}

beforeEach(() => { installFakeStorage(); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('GUIA e INFO na TV ao vivo', () => {
    it('GUIA abre o guia de programação e GUIA de novo fecha', async () => {
        await abrir();

        tecla('Guide');
        await assentar();
        expect(document.querySelector('.epgrid-overlay')).not.toBeNull();

        tecla('Guide');
        await assentar();
        expect(document.querySelector('.epgrid-overlay')).toBeNull();
    });

    it('INFO abre a agenda do canal em foco na grade', async () => {
        await abrir();
        tecla('ArrowRight'); // Globo HD
        await assentar();

        tecla('Info');
        await assentar();

        expect(document.querySelector('.agenda-title')?.textContent).toContain('Globo HD');
    });

    it('a tecla que a TV informa por código (key Unidentified) também vale', async () => {
        // Código inventado só para o teste: o app não o conhece de antemão
        aprenderCodigoDaTecla('Guide', 7771);
        aprenderCodigoDaTecla('Info', 7772);
        await abrir();

        tecla('Unidentified', 7771);
        await assentar();
        expect(document.querySelector('.epgrid-overlay')).not.toBeNull();
        tecla('Unidentified', 7771);
        await assentar();

        tecla('Unidentified', 7772);
        await assentar();
        expect(document.querySelector('.agenda-title')?.textContent).toContain('ESPN HD');
    });

    it('com o player aberto, GUIA e INFO não fazem nada', async () => {
        await abrir();
        tecla('Enter'); // abre a ficha
        await assentar();
        tecla('Enter'); // assiste
        await assentar();
        expect(screen.getByTestId('player')).toBeTruthy();

        tecla('Guide');
        tecla('Info');
        await assentar();

        expect(document.querySelector('.epgrid-overlay')).toBeNull();
        expect(document.querySelector('.agenda-title')).toBeNull();
        expect(screen.getByTestId('player')).toBeTruthy();
    });

    it('segurar a tecla não abre e fecha o guia em loop', async () => {
        await abrir();
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Guide', bubbles: true, cancelable: true })); });
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Guide', repeat: true, bubbles: true, cancelable: true })); });
        await assentar();
        expect(document.querySelector('.epgrid-overlay')).not.toBeNull();
    });

    it('INFO de novo fecha a agenda', async () => {
        await abrir();
        tecla('Info');
        await assentar();
        expect(document.querySelector('.agenda-title')).not.toBeNull();

        tecla('Info');
        await assentar();

        expect(document.querySelector('.agenda-title')).toBeNull();
    });

    it('GUIA com a lista carregando não trava o Voltar nem sobe por cima do autoplay', async () => {
        const voltar = vi.fn();
        let chegou: (l: LiveStream[]) => void = () => { /* trocado abaixo */ };
        const lista = new Promise<LiveStream[]>(r => { chegou = r; });
        sessionStorage.setItem('neostream_autoplay_last', '1');
        storage.setLastChannel(1);
        await abrir(voltar, lista);

        tecla('Guide');
        tecla('Backspace', 10009);
        await assentar();
        // Sem o conserto o hook da página ficava desligado e o Voltar morria
        expect(voltar).toHaveBeenCalledWith('sidebar');

        await act(async () => { chegou([canal(1, 'ESPN HD'), canal(2, 'Globo HD')]); await Promise.resolve(); });
        await assentar();
        expect(document.querySelector('.epgrid-overlay')).toBeNull();
    });
});
