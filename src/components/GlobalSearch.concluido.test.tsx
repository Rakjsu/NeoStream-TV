// @vitest-environment jsdom
//
// Item 65: com "Concluído" (OK do teclado da TV) numa busca SEM resultado, o
// onEnter da busca global refocava o campo e o teclado reabria na hora.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { clearSearchCatalogCache } from '../services/searchCatalog';
import type { Category } from '../types';
import { GlobalSearch } from './GlobalSearch';

beforeEach(() => {
    localStorage.clear();
    clearSearchCatalogCache();
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue([] as Category[]);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([] as Category[]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([] as Category[]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

describe('busca global: Concluído do teclado da TV sem resultado', () => {
    it.each([
        ['OK', { key: 'Enter', keyCode: 13 }],
        ['Concluído', { key: 'Unidentified', keyCode: 65376 }],
    ])('%s fecha o teclado e ele não reabre sozinho', async (_nome, evento) => {
        render(<GlobalSearch onClose={() => { /* não interessa */ }} />);
        await waitFor(() => { expect(document.body.textContent).toContain('Digite pelo menos 2 letras.'); });
        const campo = document.querySelector('.gs-input') as HTMLInputElement;
        act(() => { campo.focus(); });
        act(() => { fireEvent.change(campo, { target: { value: 'zzzz' } }); });

        act(() => { fireEvent.keyDown(campo, evento); });
        await act(async () => { await Promise.resolve(); });

        expect(document.activeElement, 'o teclado tinha que ficar fechado').not.toBe(campo);
    });
});
