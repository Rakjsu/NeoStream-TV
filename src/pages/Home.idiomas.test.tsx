// @vitest-environment jsdom
//
// A Home fala o idioma da pessoa: contadores, rótulos, subtítulo, a faixa de
// validade e o aviso de lista que falhou (que não é da primeira pintura)
// saem em inglês e em alemão, e trocam com a tela aberta, sem remontar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import '../testing/idiomasCarregados';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { accountService } from '../services/accountService';
import type { AuthResponse, LiveStream } from '../types';
import { Home } from './Home';

const canais = Array.from({ length: 1234 }, (_, i) => ({ stream_id: i + 1, name: `Canal ${i}`, category_id: '1' })) as unknown as LiveStream[];

const idioma = (language: string) => {
    localStorage.setItem('neostream_settings', JSON.stringify({ language }));
};
const trocarIdioma = (language: string) => act(() => {
    idioma(language);
    window.dispatchEvent(new Event('neostream-lang-change'));
});

function guardarContaQueVenceEm(dias: number): void {
    const exp = Math.floor((Date.now() + (dias + 0.5) * 86400000) / 1000);
    accountService.save({
        user_info: { username: 'u', status: 'Active', exp_date: String(exp), is_trial: '0', active_cons: '0', max_connections: '1', created_at: '1' },
        server_info: { url: 'x', timezone: 'UTC' },
    } as unknown as AuthResponse);
}

const texto = (seletor: string) => document.querySelector(seletor)?.textContent ?? null;
const rotulos = () => Array.from(document.querySelectorAll('.stat-label')).map(l => l.textContent);
const atalhos = () => Array.from(document.querySelectorAll('.quick-label')).map(l => l.textContent);

async function abrir(): Promise<void> {
    render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
    await waitFor(() => expect(texto('.stat-card-live .stat-value')).not.toBe('...'));
    await waitFor(() => expect(document.querySelector('.home-load-error-text')).not.toBeNull());
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockRejectedValue(new Error('timeout'));
});
afterEach(async () => {
    cleanup();
    await new Promise(r => setTimeout(r, 0));
    vi.restoreAllMocks();
});

describe('Home em outros idiomas', () => {
    it('inglês: rótulos, contador, faixa de validade e aviso da lista que falhou', async () => {
        idioma('en');
        guardarContaQueVenceEm(5);
        await abrir();
        expect(rotulos()).toEqual(['Channels', 'Movies', 'Series']);
        expect(texto('.stat-card-live .stat-value')).toBe('1,234');
        expect(texto('.home-subtitle')).toBe('What do you want to watch today?');
        expect(texto('.home-expiry-text')).toBe('⚠️ Your list expires in 5 day(s).');
        expect(texto('.home-expiry-hint')).toBe('🔴 remind later');
        expect(texto('.home-load-error-text')).toBe('⚠️ Failed to load: Series. timeout');
        expect(texto('.home-load-error-hint')).toBe('🔴 snoozes the warning above');
        expect(atalhos()).toEqual(['Live TV', 'Movies', 'Series', 'Favorites', 'Settings', 'Surprise me']);
        expect(texto('.home-date')).toBe(new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()));
    });

    it('alemão: o mesmo, com o número no formato de lá', async () => {
        idioma('de');
        guardarContaQueVenceEm(5);
        await abrir();
        expect(rotulos()).toEqual(['Kanäle', 'Filme', 'Serien']);
        expect(texto('.stat-card-live .stat-value')).toBe('1.234');
        expect(texto('.home-expiry-text')).toBe('⚠️ Ihre Liste läuft in 5 Tag(en) ab.');
        expect(texto('.home-load-error-text')).toBe('⚠️ Nicht geladen: Serien. timeout');
        expect(atalhos()[0]).toBe('Live-TV');
    });

    it('um dia só usa o singular', async () => {
        idioma('en');
        guardarContaQueVenceEm(1);
        await abrir();
        expect(texto('.home-expiry-text')).toBe('⚠️ Your list expires in 1 day.');
        await trocarIdioma('de');
        expect(texto('.home-expiry-text')).toBe('⚠️ Ihre Liste läuft in 1 Tag ab.');
    });

    it('trocar o idioma com a tela aberta troca tudo, inclusive o aviso que já estava na tela', async () => {
        idioma('en');
        guardarContaQueVenceEm(5);
        await abrir();
        expect(texto('.home-load-error-text')).toBe('⚠️ Failed to load: Series. timeout');

        await trocarIdioma('de');
        expect(rotulos()).toEqual(['Kanäle', 'Filme', 'Serien']);
        expect(texto('.stat-card-live .stat-value')).toBe('1.234');
        expect(texto('.home-load-error-text')).toBe('⚠️ Nicht geladen: Serien. timeout');
        expect(texto('.home-subtitle')).toBe('Was möchten Sie heute sehen?');

        await trocarIdioma('pt');
        expect(rotulos()).toEqual(['Canais', 'Filmes', 'Séries']);
        expect(texto('.stat-card-live .stat-value')).toBe('1.234');
        expect(texto('.home-load-error-text')).toBe('⚠️ Não carregou: Séries. timeout');
        expect(texto('.home-expiry-text')).toBe('⚠️ Sua lista vence em 5 dia(s).');
    });
});
