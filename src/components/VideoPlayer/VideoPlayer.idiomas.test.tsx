// @vitest-environment jsdom
//
// O player fala o idioma da pessoa: textos da barra, da lista 📺, o aviso de
// canal que não existe (não é da primeira pintura) e os rótulos que mudam
// com o uso (proporção, timer) saem em inglês e em alemão, e trocam com o
// player aberto, sem remontar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import '../../testing/idiomasCarregados';
import { installFakeStorage } from '../../testing/fakeStorage';
import { epgService } from '../../services/epgService';
import { VideoPlayer, type PlayerChannel } from './VideoPlayer';

const canais: PlayerChannel[] = Array.from({ length: 40 }, (_, i) => ({
    stream_id: 1000 + i, num: i + 1, name: `Canal ${i + 1}`,
}));

const idioma = (language: string) => {
    localStorage.setItem('neostream_settings', JSON.stringify({ language }));
};
const trocarIdioma = (language: string) => act(() => {
    idioma(language);
    window.dispatchEvent(new Event('neostream-lang-change'));
});

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(epgService, 'getChannelEpg').mockImplementation(() => new Promise(() => {}));
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.playing;
});

const abrir = () => render(
    <VideoPlayer
        src="http://provedor.invalid/live/1000.ts"
        title="Canal 1"
        isLive
        contentType="live"
        channelList={canais}
        currentChannelId={1000}
        onSwitchChannel={() => {}}
        onClose={() => {}}
    />,
);
const botao = (titulo: string) => document.querySelector<HTMLButtonElement>(`button[title="${titulo}"]`);
const tecla = (key: string, keyCode: number) => act(() => { fireEvent.keyDown(window, { key, keyCode }); });
const osd = () => document.querySelector('.digit-osd')?.textContent ?? null;

describe('VideoPlayer em outros idiomas', () => {
    it('inglês: barra, lista de canais e aviso de canal inexistente', () => {
        idioma('en');
        abrir();
        expect(document.querySelector('.live-badge')?.textContent).toBe('LIVE');
        expect(botao('Options')).not.toBeNull();
        expect(botao('Sleep timer')).not.toBeNull();

        act(() => { fireEvent.click(botao('Channel list')!); });
        expect(document.querySelector('.zap-overlay-header')?.textContent).toBe('📺 Channels');
        expect(document.querySelector('.zap-overlay-hint')?.textContent).toContain('OK Watch');

        for (const d of '555') tecla('Unidentified', 48 + Number(d));
        tecla('Enter', 13);
        expect(osd()).toBe('Channel 555 is not in this list');
    });

    it('alemão: rótulos que mudam com o uso (proporção e timer, com número)', () => {
        idioma('de');
        abrir();
        const aspecto = botao('Seitenverhältnis')!;
        expect(aspecto.getAttribute('aria-label')).toBe('Bildseitenverhältnis: Original');
        act(() => { fireEvent.click(aspecto); });
        expect(aspecto.getAttribute('aria-label')).toBe('Bildseitenverhältnis: Strecken');

        const timer = botao('Sleep-Timer')!;
        expect(timer.getAttribute('aria-label')).toBe('Sleep-Timer: aus');
        act(() => { fireEvent.click(timer); });
        expect(timer.getAttribute('aria-label')).toMatch(/^Sleep-Timer: \d+ Min\.$/);
    });

    it('trocar o idioma com o player aberto troca a barra, a lista e o aviso na tela', () => {
        idioma('en');
        abrir();
        act(() => { fireEvent.click(botao('Channel list')!); });
        for (const d of '555') tecla('Unidentified', 48 + Number(d));
        tecla('Enter', 13);
        expect(osd()).toBe('Channel 555 is not in this list');

        trocarIdioma('de');
        expect(document.querySelector('.zap-overlay-header')?.textContent).toBe('📺 Kanäle');
        expect(osd()).toBe('Kanal 555 ist nicht in dieser Liste');
        expect(botao('Kanalliste')).not.toBeNull();
        expect(botao('Channel list')).toBeNull();

        trocarIdioma('pt');
        expect(document.querySelector('.zap-overlay-header')?.textContent).toBe('📺 Canais');
        expect(osd()).toBe('Canal 555 não está nesta lista');
    });
});
