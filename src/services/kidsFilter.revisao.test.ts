// @vitest-environment jsdom
// Ajustes da revisão do Kids (itens 17 e 53): nome que libera ou bloqueia sem
// querer, escolha do adulto que sobrevive ao Sair, cache enxuto e busca por perfil.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { kidsFilter, isAdultCategoryName, liberadaPorPadrao, chaveDaCategoria, listaAtivaId } from './kidsFilter';
import { profileService } from './profileService';
import { parentalService } from './parentalService';
import { playlistService } from './playlistService';
import { trimLive, trimVod, trimSeries } from './catalogCache';
import { generoDaCategoria } from './catalogGenres';
import { api } from './api';
import { loadSearchCatalog, clearSearchCatalogCache } from './searchCatalog';

const cat = (id: string, name: string) => ({ category_id: id, category_name: name, parent_id: 0 });
const perfil = (id: string) => vi.spyOn(profileService, 'getActiveProfile').mockReturnValue(
    { id, name: id, avatar: '🧒', isKids: true } as never
);

beforeEach(() => { localStorage.clear(); clearSearchCatalogCache(); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); clearSearchCatalogCache(); });

describe('o padrão do Kids não deixa Terror nem adulto entrar pela pista infantil', () => {
    it.each([
        'DISNEY+ | TERROR', 'DISNEY PLUS SUSPENSE', 'DISNEY+ CRIME', 'FAMÍLIA | TERROR', 'ANIMAÇÃO +16',
        'DESENHOS PARA MAIORES', 'DISNEY PLUS', 'STAR+ E DISNEY+', 'Disney+', 'FAMILY GUY', 'ANIMAÇÃO 16 ANOS',
        // grafias do nome do serviço e títulos adultos que a pista 'familia' deixava entrar
        'DISNEY_PLUS', 'DISNEY-PLUS', 'DISNEY | PLUS', '𝐃𝐈𝐒𝐍𝐄𝐘+', '𝐃𝐈𝐒𝐍𝐄𝐘 𝐏𝐋𝐔𝐒', 'DISNEY +', 'UMA FAMÍLIA DA PESADA', 'FAMÍLIA SOPRANO',
    ])('bloqueia: %s', (nome) => expect(liberadaPorPadrao(nome)).toBe(false));

    it.each([
        'NOVELAS INFANTIS', 'MÚSICA INFANTIL', 'COMÉDIA INFANTIL', 'AVENTURA INFANTIL', 'AVENTURA E ANIMAÇÃO',
        'AÇÃO E ANIMAÇÃO', 'INFANTO JUVENIL', 'INFANTO-JUVENIL', 'INFANTOJUVENIL', 'FAMILY', 'TV RATIMBUM',
        'RÁ TIM BUM', 'NICK', 'TOON', 'CANAL PANDA', 'PANDA', 'BIGGS', 'Disney Junior', 'DISNEY+ KIDS',
        'Disney Channel', 'DISNEY', 'Cartoon Network', 'Discovery Kids', '𝐈𝐍𝐅𝐀𝐍𝐓𝐈𝐋', 'Dibujos Animados', 'Desenhos',
    ])('libera: %s', (nome) => expect(liberadaPorPadrao(nome)).toBe(true));

    it('não libera o que só se parece: Juniores (Copa SP), Star Wars, Warner', () => {
        for (const nome of ['COPA SAO PAULO DE JUNIORES', 'STAR WARS', 'WARNER CHANNEL', 'FILMES | TERROR', 'LANÇAMENTOS']) {
            expect(liberadaPorPadrao(nome)).toBe(false);
        }
    });
});

describe('adultas que o item 17 citava e ainda escapavam', () => {
    it.each(['BRASILEIRINHAS', 'SEXPRIVE', 'CANAL HOT', 'CANAIS HOT', 'SEX PRIVE'])('barra: %s', (nome) => {
        expect(isAdultCategoryName(nome)).toBe(true);
    });
    it.each(['+18', 'FILMES +18', '18+', '+ HOT', 'FILMES + HOT'])('barra o selo: %s', (nome) => {
        expect(isAdultCategoryName(nome)).toBe(true);
    });
    it('+16 não entra pela pista infantil', () => expect(liberadaPorPadrao('INFANTIL +16')).toBe(false));
    it('Hot Wheels segue livre', () => expect(isAdultCategoryName('Hot Wheels')).toBe(false));
});

describe('a tabela de gêneros do ADULTO não mudou com o Kids', () => {
    it.each([
        ['DISNEY+ | ACAO', 'acao'], ['FILMES | DISNEY+ DRAMA', 'drama'], ['FAMÍLIA E COMÉDIA', 'comedia'],
        ['SERIES | DISNEY PLUS', null], ['COPA SAO PAULO DE JUNIORES', null],
    ])('%s → %s', (nome, genero) => expect(generoDaCategoria(nome)).toBe(genero));
});

describe('chave da categoria', () => {
    it('DISNEY e DISNEY+ são categorias diferentes; DISNEY+ e DISNEY PLUS são a mesma', () => {
        expect(chaveDaCategoria('DISNEY+')).not.toBe(chaveDaCategoria('DISNEY'));
        expect(chaveDaCategoria('DISNEY+')).toBe(chaveDaCategoria('DISNEY PLUS'));
    });
    it('letra estilizada e largura cheia viram letra comum; sem letra latina vale o nome', () => {
        expect(chaveDaCategoria('𝐈𝐍𝐅𝐀𝐍𝐓𝐈𝐋')).toBe('infantil');
        expect(chaveDaCategoria('ДЕТСКИЕ')).toBe('детские');
        expect(chaveDaCategoria('🔞')).toBe('🔞');
    });
});

describe('a escolha do adulto sobrevive a Sair e entrar na mesma conta', () => {
    it('o id da playlist muda, a chave da lista não; o usuário renovado no mesmo painel mantém a escolha', () => {
        const conta = { url: 'http://prov.exemplo:8080', username: 'ana', password: 'x' };
        playlistService.registerFromLogin(conta);
        const antes = listaAtivaId();
        perfil('k1');
        parentalService.setKidsEscolha('k1', antes, 'desenhos', 'bloquear');

        playlistService.clearAll();
        playlistService.registerFromLogin({ ...conta, password: 'outra-senha' });
        expect(listaAtivaId()).toBe(antes);
        expect(kidsFilter.getEscolhas().bloqueadas.has('desenhos')).toBe(true);
        expect(antes).not.toContain('ana');

        // Usuário renovado no MESMO painel: a escolha do adulto segue o provedor, como os
        // favoritos. Com a chave por usuário, o que ele bloqueou voltava a aparecer para a
        // criança sem aviso (e a herança de "Trazer tudo" não alcançava isso).
        playlistService.clearAll();
        playlistService.registerFromLogin({ ...conta, username: 'bia' });
        expect(listaAtivaId()).toBe(antes);
        expect(kidsFilter.getEscolhas().bloqueadas.has('desenhos')).toBe(true);

        // Outro provedor de verdade tem a sua própria escolha
        playlistService.clearAll();
        playlistService.registerFromLogin({ ...conta, url: 'http://outro.exemplo:8080' });
        expect(listaAtivaId()).not.toBe(antes);
    });
});

describe('cache em disco enxuto', () => {
    const base = { num: 1, name: 'c', stream_id: 1, stream_icon: '', category_id: '5', epg_channel_id: '', tv_archive: 0 };
    it('is_adult 0 e category_ids repetindo a principal geram o mesmo JSON de antes', () => {
        const semMarca = JSON.stringify(trimLive(base));
        expect(JSON.stringify(trimLive({ ...base, is_adult: '0', category_ids: ['5'] }))).toBe(semMarca);
        expect(JSON.stringify(trimLive({ ...base, is_adult: 0, category_ids: [5] }))).toBe(semMarca);
    });
    it('guarda só o que informa', () => {
        expect(trimLive({ ...base, is_adult: 'true', category_ids: [5, 9] })).toMatchObject({ is_adult: 'true', category_ids: [9] });
        const vod = trimVod({ ...base, rating: '', rating_5based: 0, added: '', container_extension: 'mp4', is_adult: 1 });
        expect(vod).toMatchObject({ is_adult: 1 });
        const serie = trimSeries({ num: 1, name: 's', series_id: 1, cover: '', category_id: '5', rating: '', rating_5based: 0, last_modified: '', category_ids: ['5', '7'] });
        expect(serie.category_ids).toEqual(['7']);
    });
});

describe('busca global por perfil Kids e por escolha do adulto', () => {
    beforeEach(() => {
        vi.spyOn(playlistService, 'getActiveId').mockReturnValue('lista-1');
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
        vi.spyOn(api, 'getSeries').mockResolvedValue([]);
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([cat('1', 'INFANTIL'), cat('2', 'FILMES | TERROR')]);
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([
            { name: 'Desenho', category_id: '1' }, { name: 'Terror', category_id: '2' },
        ] as never);
    });
    const nomes = async () => (await loadSearchCatalog()).movies.map(m => m.name);

    it('o Kids com Terror liberado não passa o catálogo dele para o outro Kids', async () => {
        parentalService.setKidsEscolha('k1', 'lista-1', 'filmes terror', 'liberar');
        perfil('k1');
        expect(await nomes()).toEqual(['Desenho', 'Terror']);
        perfil('k2');
        expect(await nomes()).toEqual(['Desenho']);
    });

    it('o adulto bloqueia ou libera com o Kids ativo e a busca acompanha na hora', async () => {
        perfil('k1');
        expect(await nomes()).toEqual(['Desenho']);
        parentalService.setKidsEscolha('k1', 'lista-1', 'filmes terror', 'liberar');
        expect(await nomes()).toEqual(['Desenho', 'Terror']);
        parentalService.setKidsEscolha('k1', 'lista-1', 'infantil', 'bloquear');
        expect(await nomes()).toEqual(['Terror']);
    });
});
