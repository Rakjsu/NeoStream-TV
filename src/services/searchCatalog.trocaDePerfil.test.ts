// @vitest-environment jsdom
//
// Item 58: a busca guardava o catálogo com a etiqueta do perfil do COMEÇO do
// download, mas filtrava pelo perfil do FIM. Trocar de perfil com o pedido em
// voo deixava o Kids com a lista sem filtro (ou o adulto com a filtrada) por
// 5 minutos. Os dois sentidos.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api } from './api';
import { kidsFilter } from './kidsFilter';
import { loadSearchCatalog, clearSearchCatalogCache } from './searchCatalog';

const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });

function pedidoLento<T>() {
    let resolver!: (valor: T) => void;
    const promessa = new Promise<T>(resolve => { resolver = resolve; });
    return { promessa, resolver };
}

let kidsAgora = false;

beforeEach(() => {
    localStorage.clear();
    clearSearchCatalogCache();
    kidsAgora = false;
    vi.spyOn(kidsFilter, 'isKidsActive').mockImplementation(() => kidsAgora);
    vi.spyOn(kidsFilter, 'assinatura').mockImplementation(() => (kidsAgora ? 'k1|lista|{}' : ''));
    vi.spyOn(kidsFilter, 'getEscolhas').mockReturnValue({ liberadas: new Set(), bloqueadas: new Set() });
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue([cat('1', 'INFANTIL')]);
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([cat('1', 'INFANTIL')]);
    vi.spyOn(api, 'getVodCategories').mockResolvedValue([cat('1', 'INFANTIL'), cat('9', 'ADULTOS')]);
});
afterEach(() => {
    clearSearchCatalogCache();
    vi.restoreAllMocks();
});

const filmes = [
    { name: 'Desenho', category_id: '1' },
    { name: 'Filme porno', category_id: '9' },
] as never[];

describe('busca global e troca de perfil com o catálogo em voo', () => {
    it('Kids abre a busca, o adulto assume, a lista chega, volta o Kids: sem o filme adulto', async () => {
        const lento = pedidoLento<never[]>();
        vi.spyOn(api, 'getVODStreams').mockReturnValue(lento.promessa);
        kidsAgora = true;
        const primeira = loadSearchCatalog();
        kidsAgora = false;
        lento.resolver(filmes);
        await primeira;

        kidsAgora = true;
        const dados = await loadSearchCatalog();
        expect(dados.movies.map(m => m.name)).toEqual(['Desenho']);
    });

    it('adulto abre a busca, vira Kids antes da lista chegar: o Kids não recebe o filme adulto', async () => {
        const lento = pedidoLento<never[]>();
        vi.spyOn(api, 'getVODStreams').mockReturnValue(lento.promessa);
        const primeira = loadSearchCatalog();
        kidsAgora = true;
        lento.resolver(filmes);
        const dados = await primeira;
        expect(dados.movies.map(m => m.name)).toEqual(['Desenho']);

        // E o adulto, ao voltar, não herda a lista filtrada
        kidsAgora = false;
        vi.spyOn(api, 'getVODStreams').mockResolvedValue(filmes);
        const adulto = await loadSearchCatalog();
        expect(adulto.movies).toHaveLength(2);
    });
});
