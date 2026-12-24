// @vitest-environment jsdom
// Kids por permissão (itens 17 e 53): só passa o que está em categoria Infantil
// ou Animação (ou que o adulto liberou), e o adulto nunca vira liberado.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { kidsFilter, isAdultCategoryName, chaveDaCategoria } from './kidsFilter';
import { profileService } from './profileService';
import { playlistService } from './playlistService';
import { parentalService } from './parentalService';
import { trimLive, trimVod, trimSeries } from './catalogCache';

const cat = (id: string | number, name: string) => ({ category_id: id as string, category_name: name, parent_id: 0 });
const kids = () => vi.spyOn(profileService, 'getActiveProfile').mockReturnValue(
    { id: 'k1', name: 'Kids', avatar: '🧒', isKids: true } as never
);

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(playlistService, 'getActiveId').mockReturnValue('lista-1');
});
afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('nomes adultos que escapavam da lista (item 17)', () => {
    it.each([
        '🔞 FILMES', 'FILMES 18ANOS', 'XXX_HD', 'XXX4K', 'SEXYHOT', 'HOT', 'CANAIS HOT', 'HENTAI',
        'X-RATED', 'SOMENTE MAIORES', 'A D U L T O', 'Maiores de 18', 'Canais | Adultos', 'FILMES +18',
        'ANIMAÇÃO ADULTA', 'Séries 18+', 'Sexo e Cia',
    ])('barra: %s', (nome) => {
        expect(isAdultCategoryName(nome)).toBe(true);
    });

    it.each([
        'Sexta-feira', 'Essex TV', 'Filmes 2018', 'Hot Wheels', 'Maiores Sucessos', 'MAIORES BILHETERIAS',
        'Infantil', 'Desenhos', 'Star Wars', 'X-Men', 'Séries 2018',
    ])('não barra: %s', (nome) => {
        expect(isAdultCategoryName(nome)).toBe(false);
    });

    it('normaliza acento, _ e pontuação', () => {
        expect(chaveDaCategoria('  Desenhos_Animados!! ')).toBe('desenhos animados');
        expect(chaveDaCategoria('ANIMAÇÃO')).toBe('animacao');
    });
});

describe('Kids só mostra o que é de criança (item 53)', () => {
    const categorias = [
        cat('1', 'INFANTIS'), cat('2', 'FILMES | TERROR'), cat('3', 'Cartoon Network'),
        cat('4', 'ANIMAÇÃO ADULTA'), cat('5', 'LANÇAMENTOS 2024'), cat('6', 'Disney Junior'),
    ];
    const itens = categorias.map((c, i) => ({ category_id: c.category_id, name: `item${i + 1}` }));

    it('libera por padrão Infantil e Animação (nomes comuns de canais e coleções incluídos)', () => {
        kids();
        const saida = kidsFilter.apply(itens, categorias);
        expect(saida.items.map(i => i.name)).toEqual(['item1', 'item3', 'item6']);
        expect(saida.categories.map(c => c.category_name)).toEqual(['INFANTIS', 'Cartoon Network', 'Disney Junior']);
    });

    it('perfil normal passa reto', () => {
        vi.spyOn(profileService, 'getActiveProfile').mockReturnValue({ id: 'p', isKids: false } as never);
        const saida = kidsFilter.apply(itens, categorias);
        expect(saida.items).toBe(itens);
    });

    it('o adulto libera outra categoria e a escolha vale só para aquele perfil, em todas as playlists', () => {
        kids();
        parentalService.setKidsEscolha('k1', chaveDaCategoria('LANÇAMENTOS 2024'), 'liberar');
        expect(kidsFilter.apply(itens, categorias).items.map(i => i.name)).toEqual(['item1', 'item3', 'item5', 'item6']);

        // Outra playlist (outro provedor ou endereço novo): a escolha é pelo nome e continua valendo
        vi.mocked(playlistService.getActiveId).mockReturnValue('lista-2');
        expect(kidsFilter.apply(itens, categorias).items.map(i => i.name)).toEqual(['item1', 'item3', 'item5', 'item6']);

        // Outro perfil Kids: não vale
        vi.mocked(playlistService.getActiveId).mockReturnValue('lista-1');
        vi.spyOn(profileService, 'getActiveProfile').mockReturnValue({ id: 'k2', isKids: true } as never);
        expect(kidsFilter.apply(itens, categorias).items.map(i => i.name)).toEqual(['item1', 'item3', 'item6']);
    });

    it('a escolha acompanha o NOME da categoria, não o id (o id muda entre provedores)', () => {
        kids();
        parentalService.setKidsEscolha('k1', chaveDaCategoria('Lançamentos 2024'), 'liberar');
        const outroProvedor = [cat('900', 'LANÇAMENTOS_2024')];
        expect(kidsFilter.apply([{ category_id: '900' }], outroProvedor).items).toHaveLength(1);
    });

    it('o adulto bloqueia uma categoria que era liberada por padrão', () => {
        kids();
        parentalService.setKidsEscolha('k1', chaveDaCategoria('Disney Junior'), 'bloquear');
        expect(kidsFilter.apply(itens, categorias).items.map(i => i.name)).toEqual(['item1', 'item3']);
    });

    it('a lista de adultos vale por cima da liberação: "ANIMAÇÃO ADULTA" não entra', () => {
        kids();
        parentalService.setKidsEscolha('k1', chaveDaCategoria('ANIMAÇÃO ADULTA'), 'liberar');
        expect(kidsFilter.apply(itens, categorias).items.map(i => i.name)).not.toContain('item4');
    });

    it('nenhuma categoria reconhecida: Kids vazio, e a tela consegue saber disso', () => {
        kids();
        const so = [cat('1', 'FILMES | TERROR'), cat('2', 'LANÇAMENTOS')];
        expect(kidsFilter.apply([{ category_id: '1' }], so).items).toEqual([]);
        expect(kidsFilter.nenhumaLiberada(so)).toBe(true);
        expect(kidsFilter.nenhumaLiberada(categorias)).toBe(false);
        // sem categorias nenhuma não é "nenhuma reconhecida": é falha de leitura
        expect(kidsFilter.nenhumaLiberada([])).toBe(false);
    });
});

describe('selo is_adult e category_ids (item 17)', () => {
    const categorias = [cat('1', 'INFANTIL'), cat(2, 'XXX'), cat('3', 'Desenhos')];

    it('item marcado is_adult dentro de categoria infantil não passa', () => {
        kids();
        const saida = kidsFilter.apply([
            { category_id: '1', is_adult: 1, n: 'a' }, { category_id: '1', is_adult: '1', n: 'b' },
            { category_id: '1', is_adult: 0, n: 'c' }, { category_id: '1', n: 'd' },
        ], categorias);
        expect(saida.items.map(i => i.n)).toEqual(['c', 'd']);
    });

    it('item sem category_id não aparece (falha fechado)', () => {
        kids();
        const saida = kidsFilter.apply([
            { category_id: undefined as unknown as string }, { category_id: '' }, { category_id: '1' },
        ], categorias);
        expect(saida.items).toHaveLength(1);
    });

    it('item que só tem a categoria adulta em category_ids não passa (id numérico também)', () => {
        kids();
        const saida = kidsFilter.apply([
            { category_id: '1', category_ids: [1, 2], n: 'a' },
            { category_id: '1', category_ids: ['2'], n: 'b' },
            { category_id: '1', category_ids: [1, 3], n: 'c' },
            { category_id: '1', category_ids: [99], n: 'd' },
        ], categorias);
        expect(saida.items.map(i => i.n)).toEqual(['c', 'd']);
    });

    it('catálogo guardado antes da atualização (sem is_adult) segue valendo pela categoria', () => {
        kids();
        const velho = { category_id: '3', name: 'Desenho antigo' };
        expect(kidsFilter.apply([velho], categorias).items).toEqual([velho]);
    });

    it('a poda do cache em disco guarda is_adult e category_ids quando o provedor manda', () => {
        const live = trimLive({ num: 1, name: 'c', stream_id: 1, stream_icon: '', category_id: '1', epg_channel_id: '', tv_archive: 0, is_adult: 1, category_ids: [1, 2] });
        expect(live).toMatchObject({ is_adult: 1, category_ids: [2] });
        const vod = trimVod({ num: 1, name: 'f', stream_id: 1, stream_icon: '', category_id: '1', rating: '', rating_5based: 0, added: '', container_extension: 'mp4', is_adult: '1' });
        expect(vod).toMatchObject({ is_adult: '1' });
        const serie = trimSeries({ num: 1, name: 's', series_id: 1, cover: '', category_id: '1', rating: '', rating_5based: 0, last_modified: '', category_ids: ['2'] });
        expect(serie).toMatchObject({ category_ids: ['2'] });
        // sem o campo, a chave nem existe (quota)
        expect('is_adult' in trimLive({ num: 1, name: 'c', stream_id: 1, stream_icon: '', category_id: '1', epg_channel_id: '', tv_archive: 0 })).toBe(false);
    });
});
