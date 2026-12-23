// @vitest-environment jsdom
//
// Item 42: o catálogo de canais que a versão ANTIGA gravou na TV (nome nulo,
// numérico ou ausente) derrubava a TV ao Vivo ao abrir, mesmo depois da
// atualização, porque o cache é pintado antes de qualquer resposta da rede.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { writeCatalog, trimCategory } from '../services/catalogCache';
import type { Category } from '../types';
import { LiveTV } from './LiveTV';

const categorias: Category[] = [{ category_id: '1', category_name: 'Geral', parent_id: 0 }];
const inteiro = <T,>(item: T) => item;

function canalCru(id: number, extra: Record<string, unknown>) {
    return { num: id, stream_id: id, stream_icon: '', epg_channel_id: '', category_id: '1', tv_archive: 0, ...extra };
}

beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockReturnValue(new Promise(() => undefined));
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('TV ao Vivo com cache gravado pela versão antiga', () => {
    it.each([
        ['nulo', { name: null }],
        ['numérico', { name: 1917 }],
        ['ausente', {}],
    ] as [string, Record<string, unknown>][])('canal com nome %s não derruba a tela', async (_rotulo, extra) => {
        writeCatalog('live', [canalCru(1, { name: 'Canal Bom' }), canalCru(2, extra), canalCru(3, { ...extra, ...(extra.name === 1917 ? { name: 2001 } : {}) })], inteiro);
        writeCatalog('live-cats', categorias, trimCategory);

        render(<LiveTV />);

        await waitFor(() => {
            const nomes = Array.from(document.querySelectorAll('.channel-name')).map(el => el.textContent || '');
            expect(nomes.some(n => n.includes('Canal Bom'))).toBe(true);
        });
        // Os sem nome continuam na grade (dois "1917" iguais viram um grupo, como qualquer nome repetido)
        expect(document.querySelectorAll('.channel-name').length).toBeGreaterThanOrEqual(2);
    });
});
