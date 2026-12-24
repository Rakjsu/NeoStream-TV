// @vitest-environment jsdom
//
// A TV ao vivo fala o idioma da pessoa: a barra de botões, o campo de busca, as
// dicas do rodapé, a ficha do canal (programa de agora, selo AO VIVO) e o aviso
// de grade vazia (que não é da primeira pintura) saem em inglês e em alemão e
// trocam com a tela aberta. A agenda do canal cobre o que depende de data: o
// título do dia ("Hoje", "Amanhã", "sáb 27/09") muda de palavra E de formato.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import '../testing/idiomasCarregados';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgService, type EpgProgram } from '../services/epgService';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import { ChannelAgendaOverlay } from '../components/ChannelAgendaOverlay';
import type { LiveStream, Category } from '../types';
import { LiveTV } from './LiveTV';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string }) => <div data-testid="player">{props.title}</div>,
}));

function canal(stream_id: number, name: string): LiveStream {
    return {
        num: stream_id, name, stream_type: 'live', stream_id, stream_icon: '',
        epg_channel_id: `epg.${stream_id}`, added: '', category_id: '1', custom_sid: '',
        tv_archive: 0, direct_source: '', tv_archive_duration: 0,
    };
}

const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Variedades', parent_id: 0 }];

const idioma = (language: string) => {
    localStorage.setItem('neostream_settings', JSON.stringify({ language }));
};
const trocarIdioma = (language: string) => act(() => {
    idioma(language);
    window.dispatchEvent(new Event('neostream-lang-change'));
});

const textos = (seletor: string) => Array.from(document.querySelectorAll(seletor)).map(el => el.textContent);
const texto = (seletor: string) => document.querySelector(seletor)?.textContent ?? null;
const atributos = (seletor: string, nome: string) =>
    Array.from(document.querySelectorAll(seletor)).map(el => el.getAttribute(nome));

const AGORA = Date.now();
const MIN = 60_000;

async function abrirPagina() {
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: vi.fn<(zone: FocusZone) => void>() }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    await waitFor(() => expect(document.querySelectorAll('.channel-card').length).toBe(2));
}

beforeEach(() => {
    installFakeStorage();
    sessionStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([canal(1, 'Alfa'), canal(2, 'Bravo')]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({
        now: { title: 'Jornal', description: '', start: AGORA - 10 * MIN, end: AGORA + 20 * MIN },
        next: { title: 'Novela', description: '', start: AGORA + 20 * MIN, end: AGORA + 80 * MIN },
        programs: [],
    });
});

afterEach(async () => {
    cleanup();
    // A carga da página desmontada termina depois do cleanup e grava o cache de boot
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('TV ao vivo em outros idiomas', () => {
    it('inglês: busca, botões, dicas do rodapé e a ficha do canal', async () => {
        idioma('en');
        await abrirPagina();
        expect((document.querySelector('.search-input') as HTMLInputElement).placeholder).toBe('Search channels...');
        expect(textos('.livetv-hints span')).toEqual([
            '↑↓←→ Navigate', 'CH± Page', 'OK Details / Watch', '← Back',
            '🔴 EPG only', '🟢 Random', '🟡 Favorite', '🔵 Hide',
        ]);
        expect(atributos('.toolbar-btn', 'title')).toContain('Program guide (multi-channel grid)');
        expect(textos('.toolbar-btn')).toContain('📊 Guide');
        expect(textos('.toolbar-btn')).toContain('⏰ Reminders');

        fireEvent.click(document.querySelector('.channel-card')!);
        await waitFor(() => expect(document.querySelector('.channel-preview')).not.toBeNull());
        expect(texto('.live-badge')).toBe('LIVE');
        await waitFor(() => expect(texto('.preview-epg-now .epg-label')).toBe('NOW'));
        expect(texto('.preview-epg-next .epg-label')).toBe('NEXT');
        expect(texto('.play-button')).toBe('▶ Watch');
        expect(textos('.preview-actions .info-button')).toEqual(['☆ Favorite', '🙈 Hide', '📋 Agenda']);
    });

    it('alemão: o mesmo, e o aviso de grade vazia depois de uma busca sem resultado', async () => {
        idioma('de');
        await abrirPagina();
        const busca = document.querySelector('.search-input') as HTMLInputElement;
        expect(busca.placeholder).toBe('Kanäle suchen...');
        expect(textos('.livetv-hints span')).toContain('🔴 Nur EPG');
        expect(textos('.livetv-hints span')).toContain('OK Details / Ansehen');
        expect(textos('.toolbar-btn')).toContain('⏰ Erinnerungen');

        act(() => { fireEvent.change(busca, { target: { value: 'zzzz' } }); });
        await waitFor(() => expect(texto('.no-results p')).toBe('Keine Kanäle gefunden'));
        expect(texto('.no-results span')).toBe('Anderen Suchbegriff versuchen');
        // com texto na busca o ← limpa em vez de voltar
        expect(textos('.livetv-hints span')).toContain('← Suche löschen');
    });

    it('troca de idioma com a tela aberta: botões, cards, ficha e aviso acompanham', async () => {
        idioma('en');
        await abrirPagina();
        fireEvent.click(document.querySelector('.channel-card')!);
        await waitFor(() => expect(texto('.live-badge')).toBe('LIVE'));
        expect(textos('.toolbar-btn')).toContain('⏰ Reminders');

        trocarIdioma('de');
        expect(textos('.toolbar-btn')).toContain('⏰ Erinnerungen');
        expect(texto('.live-badge')).toBe('LIVE');
        expect(texto('.play-button')).toBe('▶ Ansehen');
        expect(texto('.preview-epg-now .epg-label')).toBe('JETZT');

        const busca = document.querySelector('.search-input') as HTMLInputElement;
        act(() => { fireEvent.change(busca, { target: { value: 'zzzz' } }); });
        await waitFor(() => expect(texto('.no-results p')).toBe('Keine Kanäle gefunden'));

        trocarIdioma('es');
        expect(texto('.no-results p')).toBe('Ningún canal encontrado');
        expect(texto('.no-results span')).toBe('Intenta buscar otro término');
        expect(busca.placeholder).toBe('Buscar canales...');

        trocarIdioma('pt');
        expect(texto('.no-results p')).toBe('Nenhum canal encontrado');
        expect(textos('.toolbar-btn')).toContain('⏰ Lembretes');
    });
});

describe('Agenda do canal em outros idiomas: dia da semana e data', () => {
    const HORA = 60 * MIN;
    const DIA = 24 * HORA;

    function programa(titulo: string, inicio: number, duracao = HORA): EpgProgram {
        return { title: titulo, description: '', start: inicio, end: inicio + duracao };
    }

    function abrirAgenda() {
        // Domingo 27/09/2026, meio-dia: "hoje", "amanhã" e "terça 29/09" não dependem da hora do teste
        const meioDia = new Date(2026, 8, 27, 12, 0, 0).getTime();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(meioDia);
        vi.spyOn(epgService, 'getDayEpg').mockResolvedValue([
            programa('Jornal', meioDia - 30 * MIN),
            programa('Filme', meioDia + DIA),
            programa('Serie', meioDia + 2 * DIA),
        ]);
        const ctx = { focusZone: 'content' as FocusZone, setFocusZone: vi.fn<(zone: FocusZone) => void>() };
        render(
            <FocusContext.Provider value={ctx}>
                <ChannelAgendaOverlay channel={canal(1, 'Alfa')} onClose={() => { /* sem efeito */ }} onPlayArchive={() => { /* sem efeito */ }} />
            </FocusContext.Provider>
        );
    }

    afterEach(() => { vi.useRealTimers(); });

    it('inglês e alemão: Today/Tomorrow e o dia da semana com a data no formato do idioma', async () => {
        idioma('en');
        abrirAgenda();
        await waitFor(() => expect(textos('.agenda-day').length).toBe(3));
        expect(textos('.agenda-day')).toEqual(['Today', 'Tomorrow', 'Tue 29/09']);
        expect(texto('.agenda-badge-live')).toBe('LIVE');
        expect(textos('.agenda-hints span')).toEqual(['↑↓ Navigate', 'CH± Page', 'OK Watch / Replay / 🔔 Reminder', '← Close']);

        trocarIdioma('de');
        expect(textos('.agenda-day')).toEqual(['Heute', 'Morgen', 'Di 29.09.']);
        expect(texto('.agenda-badge-live')).toBe('LIVE');
        expect(textos('.agenda-hints span')[2]).toBe('OK Ansehen / Replay / 🔔 Erinnerung');

        trocarIdioma('pt');
        expect(textos('.agenda-day')).toEqual(['Hoje', 'Amanhã', 'ter 29/09']);
        expect(texto('.agenda-badge-live')).toBe('NO AR');
    });
});
