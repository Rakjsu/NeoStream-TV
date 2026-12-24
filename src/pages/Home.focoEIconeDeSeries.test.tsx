// @vitest-environment jsdom
//
// Item 73 (Home): com o foco no menu lateral, o contador "Canais" continuava
// aceso junto do item do menu: dois realces ao mesmo tempo escondiam onde a
// pessoa estava. Item do T-visual: o ícone de Séries era o 📺 de TV ao vivo.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import { Home } from './Home';

async function montar(zona: FocusZone): Promise<void> {
    render(
        <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => { /* não interessa */ } }}>
            <Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />
        </FocusContext.Provider>
    );
    await waitFor(() => {
        expect(document.querySelector('.stat-card-live .stat-value')?.textContent).toBe('0');
    });
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('Home: um só realce na tela', () => {
    it('com o foco no conteúdo, exatamente um item da Home está aceso', async () => {
        await montar('content');
        expect(document.querySelectorAll('.tv-focused')).toHaveLength(1);
    });

    it('com o foco no menu lateral, nenhum item da Home fica aceso', async () => {
        await montar('sidebar');
        expect(document.querySelectorAll('.tv-focused')).toHaveLength(0);
    });
});

describe('Home: o ícone de Séries não é o de TV ao vivo', () => {
    it('os contadores mostram 📺 em Canais e 🍿 em Séries', async () => {
        await montar('content');
        expect(document.querySelector('.stat-card-live .stat-icon')?.textContent).toBe('📺');
        expect(document.querySelector('.stat-card-series .stat-icon')?.textContent).toBe('🍿');
    });

    it('o acesso rápido de Séries também usa 🍿', async () => {
        await montar('content');
        const itens = Array.from(document.querySelectorAll('.quick-item')).map(i => i.textContent ?? '');
        const serie = itens.find(t => t.includes('Séries'));
        expect(serie, `acessos: ${itens.join(' | ')}`).toBeDefined();
        expect(serie).toContain('🍿');
        expect(serie).not.toContain('📺');
    });
});
