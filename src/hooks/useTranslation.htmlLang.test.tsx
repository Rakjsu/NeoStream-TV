// @vitest-environment jsdom
//
// O leitor de tela da TV escolhe a voz pelo <html lang>, que ficava fixo em
// pt-BR. Agora acompanha o idioma salvo, no boot e a cada troca.
import { describe, it, expect, beforeEach, vi } from 'vitest';

beforeEach(() => { localStorage.clear(); vi.resetModules(); });

describe('<html lang>', () => {
    it('nasce no idioma salvo e muda quando a pessoa troca', async () => {
        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'es' }));
        const { registrarTabela } = await import('../i18n');
        registrarTabela('es', (await import('../i18n/es')).es);
        registrarTabela('en', (await import('../i18n/en')).en);
        await import('./useTranslation');
        expect(document.documentElement.lang).toBe('es');

        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'en' }));
        window.dispatchEvent(new Event('neostream-lang-change'));
        expect(document.documentElement.lang).toBe('en');

        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'pt' }));
        window.dispatchEvent(new Event('neostream-lang-change'));
        expect(document.documentElement.lang).toBe('pt-BR');
    });

    it('sem a tabela do idioma salvo o texto sai em português, e o lang também', async () => {
        localStorage.setItem('neostream_settings', JSON.stringify({ language: 'es' }));
        await import('./useTranslation');
        expect(document.documentElement.lang).toBe('pt-BR');
    });
});
