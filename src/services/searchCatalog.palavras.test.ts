// Busca global: 'homem aranha' não achava 'Homem-Aranha: Sem Volta para Casa'
// porque exigia a frase contígua. Também: o catálogo vencido tem de sair da
// memória sozinho, sem esperar nova busca.
import { describe, it, expect, afterEach, vi } from 'vitest';

afterEach(() => { vi.useRealTimers(); vi.resetModules(); vi.doUnmock('./api'); });

const nomes = [
    'Homem-Aranha: Sem Volta para Casa',
    'Vingadores: Ultimato',
    'Harry Potter e o Cálice de Fogo',
    'X-Men: Apocalipse',
    'Xuxa Show',
    'Ultimate Fighter',
];
const lista = nomes.map(name => ({ name }));

describe('searchIn — palavras soltas e pontuação', () => {
    it.each([
        ['homem aranha', 'Homem-Aranha: Sem Volta para Casa'],
        ['vingadores ultimato', 'Vingadores: Ultimato'],
        ['harry potter calice', 'Harry Potter e o Cálice de Fogo'],
        ['x men', 'X-Men: Apocalipse'],
    ])('"%s" acha %s', async (consulta, esperado) => {
        const { searchIn } = await import('./searchCatalog');
        expect(searchIn(lista, consulta, 8).map(i => i.name)).toContain(esperado);
    });

    it('"x men" não casa com tudo que tem a letra x', async () => {
        const { searchIn } = await import('./searchCatalog');
        expect(searchIn(lista, 'x men', 8).map(i => i.name)).toEqual(['X-Men: Apocalipse']);
    });

    it('casamento exato continua acima do de palavras soltas', async () => {
        const { searchIn } = await import('./searchCatalog');
        const itens = [{ name: 'Aranha e Homem' }, { name: 'O Homem Aranha' }];
        expect(searchIn(itens, 'homem aranha', 8)[0].name).toBe('O Homem Aranha');
    });

    it('erro de digitação só entra quando nada mais casou', async () => {
        const { searchIn } = await import('./searchCatalog');
        expect(searchIn(lista, 'potther', 8).map(i => i.name)).toEqual(['Harry Potter e o Cálice de Fogo']);
    });
});

describe('loadSearchCatalog — vence sozinho', () => {
    it('depois de 5 min o catálogo some sem nova busca (e o clear cancela o relógio)', async () => {
        vi.useFakeTimers();
        const getLiveStreams = vi.fn(async () => [{ name: 'a' }]);
        vi.doMock('./api', () => ({
            api: {
                getLiveStreams, getVODStreams: async () => [], getSeries: async () => [],
                getLiveCategories: async () => [], getVodCategories: async () => [], getSeriesCategories: async () => [],
            },
            aoLimparCacheDeCatalogo: () => undefined,
        }));
        const { loadSearchCatalog, clearSearchCatalogCache } = await import('./searchCatalog');
        const a = await loadSearchCatalog();
        expect(await loadSearchCatalog()).toBe(a); // ainda em cache
        expect(vi.getTimerCount()).toBe(1);
        vi.advanceTimersByTime(5 * 60 * 1000 + 1);
        expect(vi.getTimerCount()).toBe(0);
        await loadSearchCatalog();
        expect(getLiveStreams).toHaveBeenCalledTimes(2); // soltou: baixou de novo
        clearSearchCatalogCache();
        expect(vi.getTimerCount()).toBe(0);
    });
});
