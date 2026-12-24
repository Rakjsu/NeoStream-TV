// @vitest-environment jsdom
//
// Ficha do canal: o guia (EPG) costuma chegar DEPOIS da ficha abrir e acrescenta o
// ⏮ Reiniciar no meio dos botões, antes da Agenda. O foco vai pelo NOME do botão,
// então quem já estava na 📋 Agenda não pode ser empurrado para outro botão.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgOffset } from '../services/epgService';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({ VideoPlayer: () => <div /> }));

import { LiveTV } from './LiveTV';

const CANAL: LiveStream = {
    num: 1, name: 'Canal Um', stream_type: 'live', stream_id: 1, stream_icon: '',
    epg_channel_id: 'epg.1', added: '', category_id: '1', custom_sid: '', tv_archive: 1,
    direct_source: '', tv_archive_duration: 2,
};
const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Variedades', parent_id: 0 }];
const AGORA = new Date(2026, 8, 25, 20, 10, 20).getTime();
const ts = (ms: number) => String(Math.round(ms / 1000));

function tecla(key: string) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
const assentar = () => act(async () => { await Promise.resolve(); });
const focado = () => document.querySelector('.preview-actions .tv-focused')?.textContent?.trim();

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    epgOffset.set(0);
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    epgOffset.set(0);
    api.logout();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('ficha do canal: o guia que chega com o foco na Agenda', () => {
    it('acrescenta o ⏮ Reiniciar e o foco continua na 📋 Agenda', async () => {
        installFakeStorage();
        sessionStorage.clear();
        const login = { user_info: { auth: 1, status: 'Active' }, server_info: { timestamp_now: AGORA / 1000, time_now: '2026-09-25 20:10:20' } };
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify(login) })));
        await api.authenticate('http://provedor.invalid', 'usuario', 'senha');
        vi.unstubAllGlobals();
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue([CANAL]);
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
        let chegou: (v: unknown) => void = () => { /* trocado abaixo */ };
        vi.spyOn(api, 'getShortEpg').mockReturnValue(new Promise(resolver => { chegou = resolver; }) as never);

        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
                <LiveTV />
            </FocusContext.Provider>
        );
        await screen.findByText('Canal Um');
        await assentar();
        tecla('Enter');
        await screen.findByText('📋 Agenda');
        await assentar();
        // Sem o guia: Assistir, favorito, ocultar, Agenda
        for (let i = 0; i < 6 && !focado()?.includes('Agenda'); i++) tecla('ArrowRight');
        expect(focado()).toContain('Agenda');
        expect(screen.queryByText('⏮ Reiniciar')).toBeNull();

        await act(async () => {
            chegou({ epg_listings: [{ title: btoa('Jornal'), description: '', start_timestamp: ts(AGORA - 600000), stop_timestamp: ts(AGORA + 3000000) }] });
            await Promise.resolve();
        });
        await screen.findByText('⏮ Reiniciar');
        await assentar();

        expect(focado()).toContain('Agenda');
        // e a ordem do D-pad: o Reiniciar vem ANTES da Agenda
        tecla('ArrowLeft');
        expect(focado()).toBe('⏮ Reiniciar');
    });
});
