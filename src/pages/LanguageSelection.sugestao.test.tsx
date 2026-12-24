// @vitest-environment jsdom
//
// A primeira tela abria em português com o foco em "Português" para qualquer
// TV. Agora o idioma do aparelho (navigator.language) decide o título e o foco
// sem gravar nada antes do OK; com idioma salvo, o foco nasce nele.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { LanguageSelection } from './LanguageSelection';

function aparelhoEm(idioma: string): void {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(idioma);
}
const focado = () => document.querySelector('.language-btn.focused .language-label')?.textContent;
const titulo = () => document.querySelector('.language-subtitle')?.textContent;

async function abrir(): Promise<void> {
    render(<LanguageSelection onComplete={() => undefined} />);
    await act(async () => { await Promise.resolve(); });
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('primeira tela de idioma', () => {
    it.each([
        ['pt-BR', 'Português (Brasil)', 'Selecione seu idioma'],
        ['en-GB', 'English', 'Select your language'],
        ['es-MX', 'Español', 'Selecciona tu idioma'],
        ['de-DE', 'Deutsch', 'Wählen Sie Ihre Sprache'],
        ['fr-FR', 'English', 'Select your language'],
        ['', 'Português (Brasil)', 'Selecione seu idioma'],
    ])('TV em "%s" foca %s', async (navegador, botao, textoDoTitulo) => {
        aparelhoEm(navegador);
        await abrir();
        expect(focado()).toBe(botao);
        expect(titulo()).toBe(textoDoTitulo);
        expect(localStorage.getItem('neostream_settings'), 'nada gravado antes do OK').toBeNull();
    });

    it('com idioma já salvo o foco nasce nele, não no do aparelho', async () => {
        aparelhoEm('en-US');
        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'es' }));
        await abrir();
        expect(focado()).toBe('Español');
        expect(titulo()).toBe('Selecciona tu idioma');
    });
});
