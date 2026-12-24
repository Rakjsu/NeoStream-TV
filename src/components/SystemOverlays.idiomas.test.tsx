// @vitest-environment jsdom
//
// O diagnóstico e o backup por QR falavam só português. Aqui: abrem em inglês e
// em alemão, a medição em andamento (que não é a primeira pintura) acompanha o
// idioma, e a troca com a tela aberta muda os textos na hora.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

const medida = vi.hoisted(() => ({ resolver: null as null | ((r: { ms: number | null; error?: string }) => void) }));

vi.mock('../services/diagnostics', async (original) => {
    const real = await original<typeof import('../services/diagnostics')>();
    return {
        ...real,
        measureProviderLatency: () => new Promise(resolve => { medida.resolver = resolve; }),
    };
});

import { DiagnosticsOverlay, QrBackupOverlay } from './SystemOverlays';

function usarIdioma(idioma: 'pt' | 'en' | 'de'): void {
    localStorage.setItem('neostream_settings', JSON.stringify({ language: idioma }));
}

function trocarIdioma(idioma: 'pt' | 'en' | 'de'): void {
    act(() => {
        usarIdioma(idioma);
        window.dispatchEvent(new Event('neostream-lang-change'));
    });
}

function linhas(): Record<string, string> {
    const mapa: Record<string, string> = {};
    document.querySelectorAll('.sysov-row').forEach(l => {
        mapa[l.querySelector('span')?.textContent ?? ''] = l.querySelector('b')?.textContent ?? '';
    });
    return mapa;
}

const texto = (seletor: string): string => document.querySelector(seletor)?.textContent ?? '';
const botoes = (): string[] => [...document.querySelectorAll('.sysov-btn')].map(b => b.textContent ?? '');

beforeEach(() => {
    localStorage.clear();
    medida.resolver = null;
});
afterEach(() => {
    cleanup();
    localStorage.clear();
});

describe('DiagnosticsOverlay nos idiomas', () => {
    it('em inglês: título, linhas, botões, lista de erros vazia e dica', () => {
        usarIdioma('en');
        render(<DiagnosticsOverlay onClose={() => { /* fora do teste */ }} />);
        expect(texto('.sysov-title')).toBe('🩺 Diagnostics');
        expect(Object.keys(linhas())).toEqual(expect.arrayContaining(['Version', 'Screen', 'Network', 'Provider latency']));
        expect(texto('.sysov-subtitle')).toBe('Recent errors (0)');
        expect(texto('.sysov-empty')).toBe('No errors recorded since the app opened.');
        expect(botoes()).toEqual(['📡 Measure latency', '🧹 Clear errors', '✕ Close']);
        expect(texto('.sysov-hint')).toBe('◀ ▶ choose · OK runs · Back closes');
    });

    it('em alemão: os mesmos textos no idioma da pessoa', () => {
        usarIdioma('de');
        render(<DiagnosticsOverlay onClose={() => { /* fora do teste */ }} />);
        expect(texto('.sysov-title')).toBe('🩺 Diagnose');
        expect(Object.keys(linhas())).toEqual(expect.arrayContaining(['Version', 'Bildschirm', 'Netzwerk', 'Anbieter-Latenz']));
        expect(texto('.sysov-subtitle')).toBe('Letzte Fehler (0)');
        expect(texto('.sysov-empty')).toBe('Keine Fehler seit App-Start aufgezeichnet.');
        expect(botoes()[0]).toBe('📡 Latenz messen');
    });

    it('a medição em andamento e o resultado seguem o idioma trocado com a tela aberta', async () => {
        usarIdioma('en');
        render(<DiagnosticsOverlay onClose={() => { /* fora do teste */ }} />);
        expect(linhas()['Provider latency']).toBe('—');

        act(() => { fireEvent.keyDown(window, { key: 'Enter', keyCode: 13 }); });
        expect(linhas()['Provider latency']).toBe('measuring…');

        trocarIdioma('de');
        expect(texto('.sysov-title')).toBe('🩺 Diagnose');
        expect(linhas()['Anbieter-Latenz']).toBe('messen…');

        await act(async () => { medida.resolver?.({ ms: null }); });
        expect(linhas()['Anbieter-Latenz']).toBe('fehlgeschlagen');

        trocarIdioma('pt');
        expect(linhas()['Latência do provedor']).toBe('falhou');
        expect(texto('.sysov-hint')).toBe('◀ ▶ escolhe · OK executa · Voltar fecha');
    });

    it('o número medido aparece em ms em qualquer idioma', async () => {
        usarIdioma('de');
        render(<DiagnosticsOverlay onClose={() => { /* fora do teste */ }} />);
        act(() => { fireEvent.keyDown(window, { key: 'Enter', keyCode: 13 }); });
        await act(async () => { medida.resolver?.({ ms: 87 }); });
        expect(linhas()['Anbieter-Latenz']).toBe('87 ms');
    });
});

describe('QrBackupOverlay nos idiomas', () => {
    it('legenda e dica em inglês e em alemão, e a troca com a tela aberta', () => {
        usarIdioma('en');
        render(<QrBackupOverlay onClose={() => { /* fora do teste */ }} />);
        expect(texto('.sysov-title')).toBe('📱 Preferences backup');
        expect(texto('.sysov-qr-caption')).toContain("Point your phone camera and save the code's text.");
        expect(texto('.sysov-qr-caption')).toMatch(/\d+ bytes of settings — no password, no provider address and no TMDB key, because/);
        expect(texto('.sysov-hint')).toBe('OK or Back closes');

        trocarIdioma('de');
        expect(texto('.sysov-title')).toBe('📱 Einstellungen-Backup');
        expect(texto('.sysov-qr-caption')).toMatch(/\d+ Bytes an Einstellungen — ohne Passwort, ohne Anbieteradresse und ohne TMDB-Key, denn/);
        expect(texto('.sysov-hint')).toBe('OK oder Zurück schließt');
    });
});
