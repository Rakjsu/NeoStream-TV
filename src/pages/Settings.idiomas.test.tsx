// @vitest-environment jsdom
//
// As Configurações falam o idioma da pessoa: título, seções, a linha de conta
// (data e dias no idioma, sem "dia(s)" em português), os valores Ligado/Desligado
// e o aviso que aparece depois de uma ação (que não é da primeira pintura).
// Trocar o idioma com a tela aberta troca tudo, sem remontar.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import '../testing/idiomasCarregados';
import { Settings } from './Settings';

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const idioma = (language: string) => {
    localStorage.setItem('neostream_settings', JSON.stringify({ language }));
};
const trocarIdioma = (language: string) => act(() => {
    idioma(language);
    window.dispatchEvent(new Event('neostream-lang-change'));
});

const texto = (seletor: string) => document.querySelector(seletor)?.textContent ?? null;
const textos = (seletor: string) => Array.from(document.querySelectorAll(seletor)).map(el => el.textContent);
const botao = (rotulo: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(rotulo));

beforeEach(() => {
    localStorage.clear();
    // Conta válida até 15/06/2030: data e contagem de dias aparecem na linha "Validade"
    localStorage.setItem('neostream_account_info', JSON.stringify({
        username: 'ana', status: 'Active', expiresAt: new Date(2030, 5, 15, 12).getTime(), isTrial: false,
        activeConnections: 1, maxConnections: 2, createdAt: new Date(2024, 0, 31, 12).getTime(),
        timezone: '', serverUrl: 'http://prov.invalid', fetchedAt: 0,
    }));
});
afterEach(() => {
    cleanup();
    localStorage.clear();
});

describe('Settings em outros idiomas', () => {
    it('inglês: título, seções, valores, conta com data e dias no idioma e aviso depois da ação', () => {
        idioma('en');
        render(<Settings />);

        expect(texto('.settings-kicker')).toBe('Settings');
        expect(texto('h1')).toBe('Appearance, usage and integrations');
        expect(textos('.settings-section-title')).toContain('🌐 Language');
        expect(textos('.settings-value').join('|')).toContain('Off');

        const validade = textos('.settings-row').find(l => l?.startsWith('Expiry')) ?? '';
        expect(validade).toContain('15/06/2030');
        expect(validade).toMatch(/· \d+ day\(s\)/);
        expect(validade).not.toContain('dia');

        // Aviso fora da primeira pintura: aparece depois do clique
        act(() => { fireEvent.click(botao('Save key')!); });
        expect(texto('.settings-toast')).toBe('TMDB key removed.');
    });

    it('alemão: título, seções, data no formato do idioma e aviso', () => {
        idioma('de');
        render(<Settings />);

        expect(texto('.settings-kicker')).toBe('Einstellungen');
        expect(textos('.settings-section-title')).toContain('🌐 Sprache');
        expect(textos('.settings-value').join('|')).toContain('Aus');

        const validade = textos('.settings-row').find(l => l?.startsWith('Gültigkeit')) ?? '';
        expect(validade).toContain('15.6.2030');
        expect(validade).toMatch(/· \d+ Tag\(e\)/);

        act(() => { fireEvent.click(botao('Key speichern')!); });
        expect(texto('.settings-toast')).toBe('TMDB-Key entfernt.');
    });

    it('troca o idioma com a tela aberta: títulos, valores e data acompanham', () => {
        idioma('en');
        render(<Settings />);
        expect(texto('.settings-kicker')).toBe('Settings');

        trocarIdioma('de');
        expect(texto('.settings-kicker')).toBe('Einstellungen');
        expect(textos('.settings-section-title')).toContain('🌐 Sprache');
        expect(textos('.settings-row').find(l => l?.startsWith('Gültigkeit'))).toContain('15.6.2030');

        trocarIdioma('pt');
        expect(texto('.settings-kicker')).toBe('Configurações');
        expect(textos('.settings-value').join('|')).toContain('Desligado');
        expect(textos('.settings-row').find(l => l?.startsWith('Validade'))).toContain('15/06/2030');
    });
});
