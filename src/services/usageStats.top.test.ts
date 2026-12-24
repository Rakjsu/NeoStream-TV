// #51 — depois de 100 títulos o Top 10 congelava: o corte ficava com os 100 de
// MAIS tempo, e a série nova (que entra com 60 s, gravada de minuto em minuto)
// era a menor de todas e cortada na mesma chamada, sem nunca acumular.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { usageStats } from './usageStats';

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00'));
});
afterEach(() => vi.useRealTimers());

describe('usageStats — corte do Top', () => {
    it('série nova acumula mesmo com 100 títulos cheios já guardados', () => {
        for (let i = 0; i < 100; i++) usageStats.record('series', `Antiga ${i}`, 1800);
        vi.setSystemTime(new Date('2026-12-02T12:00:00'));
        for (let i = 0; i < 180; i++) usageStats.record('series', 'Nova', 60, true);

        const nova = usageStats.summary(200).topItems.find(t => t.name === 'Nova');
        expect(nova?.seconds).toBe(10_800);
        expect(usageStats.summary(200).topItems).toHaveLength(100);
    });

    it('sai primeiro quem não é visto há mais tempo, não quem tem menos segundos', () => {
        usageStats.record('movie', 'Velho e longo', 99_000);
        vi.setSystemTime(new Date('2026-12-10T12:00:00'));
        for (let i = 0; i < 99; i++) usageStats.record('movie', `Recente ${i}`, 100);
        usageStats.record('movie', 'Mais um', 60);

        const nomes = usageStats.summary(200).topItems.map(t => t.name);
        expect(nomes).not.toContain('Velho e longo');
        expect(nomes).toContain('Mais um');
        expect(nomes).toHaveLength(100);
    });

    it('lê o formato antigo (só números) e o grava de volta sem perder nada', () => {
        const antigo: Record<string, number> = {};
        for (let i = 0; i < 100; i++) antigo[`series|Antiga ${i}`] = 1800 + i;
        localStorage.setItem('neostream_usage_stats', JSON.stringify({ days: {}, top: antigo }));

        for (let i = 0; i < 3; i++) usageStats.record('series', 'Nova', 60, true);

        const itens = usageStats.summary(200).topItems;
        expect(itens.find(t => t.name === 'Nova')?.seconds).toBe(180);
        // sem data = o mais velho: saiu o de MENOS segundos entre eles
        expect(itens.find(t => t.name === 'Antiga 0')).toBeUndefined();
        expect(itens.find(t => t.name === 'Antiga 99')?.seconds).toBe(1899);
    });
});
