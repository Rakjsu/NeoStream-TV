// Filtro de conteúdo pro perfil Kids (parental).
//
// O Kids funciona por PERMISSÃO: só aparece o que está numa categoria
// reconhecida como Infantil ou Animação, ou que o adulto liberou em
// Configurações > Controle parental. O que é adulto pelo nome da categoria,
// pelo selo is_adult do provedor ou por qualquer id de category_ids fica
// bloqueado POR CIMA de tudo (inclusive de uma liberação do adulto): senão
// "ANIMAÇÃO ADULTA" entrava como Animação. Sem TMDB — funciona offline.

import { profileService } from './profileService';
import { parentalService } from './parentalService';
import { playlistService } from './playlistService';
import { generoDaCategoria } from './catalogGenres';
import type { Category } from '../types';

/** Minúsculas, sem acento, pontuação e '_' viram espaço: "XXX_HD" → "xxx hd". */
export function chaveDaCategoria(name: string): string {
    return (name || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

// Cuidado com falsos positivos: /sex/ solto casaria "Sexta"/"Essex", "18" solto
// casaria "2018", "hot" solto casaria "Hot Wheels" e "maiores" solto casaria
// "Maiores Bilheterias". Tudo ancorado de propósito, sobre o nome normalizado.
const ADULT_PATTERNS = [
    /adult/,
    /porn|erotic|hentai|playboy|onlyfans|sexyhot|sexy hot|nsfw|brazzers|xvideos/,
    /(^| )xxx/,
    /(^| )x ?rated( |$)/,
    /(^| )(sex|sexo|sexy)( |$)/,
    /(^| )18( |anos|$)/,
    /maiores de 18|somente maiores|so maiores|apenas maiores/,
    // "hot" só como o nome inteiro da categoria (com prefixo de seção ou
    // qualidade) ou em "canais hot"
    /^(canais |filmes |series |vod |tv )?hot( 4k| hd| fhd| uhd)?$/,
    /(^| )canais hot( |$)/,
];

// "A D U L T O": letras soltas viram a palavra antes de olhar os padrões.
function juntarLetrasSoltas(texto: string): string {
    return texto.replace(/(^| )((?:[a-z] ){2,}[a-z])( |$)/g, (_, antes: string, letras: string, depois: string) =>
        antes + letras.replace(/ /g, '') + depois);
}

export function isAdultCategoryName(name: string): boolean {
    const bruto = name || '';
    if (/🔞|\+\s?18|18\s?\+/.test(bruto)) return true;
    const chave = juntarLetrasSoltas(chaveDaCategoria(bruto));
    return ADULT_PATTERNS.some(pattern => pattern.test(chave));
}

/** A categoria entra no Kids sem o adulto fazer nada? (Infantil ou Animação) */
export function liberadaPorPadrao(name: string): boolean {
    if (isAdultCategoryName(name)) return false;
    const genero = generoDaCategoria(name);
    return genero === 'infantil' || genero === 'animacao';
}

export type EstadoDaCategoria = 'adulta' | 'liberada' | 'bloqueada' | 'padrao-liberada' | 'padrao-bloqueada';

export interface EscolhasAtivas {
    liberadas: ReadonlySet<string>;
    bloqueadas: ReadonlySet<string>;
}

export function estadoDaCategoria(name: string, escolhas: EscolhasAtivas): EstadoDaCategoria {
    if (isAdultCategoryName(name)) return 'adulta';
    const chave = chaveDaCategoria(name);
    if (escolhas.bloqueadas.has(chave)) return 'bloqueada';
    if (escolhas.liberadas.has(chave)) return 'liberada';
    return liberadaPorPadrao(name) ? 'padrao-liberada' : 'padrao-bloqueada';
}

export function estaLiberada(estado: EstadoDaCategoria): boolean {
    return estado === 'liberada' || estado === 'padrao-liberada';
}

/** Lista (playlist) ativa: a escolha do adulto vale por lista. */
export function listaAtivaId(): string {
    return playlistService.getActiveId() || 'default';
}

function escolhasDoPerfil(perfilId: string | undefined, listaId: string): EscolhasAtivas {
    const guardadas = perfilId
        ? parentalService.getKidsEscolhas(perfilId, listaId)
        : { liberadas: [], bloqueadas: [] };
    return { liberadas: new Set(guardadas.liberadas), bloqueadas: new Set(guardadas.bloqueadas) };
}

const marcadoAdulto = (valor: unknown): boolean =>
    valor === 1 || valor === true || valor === '1' || valor === 'true';

type ItemDeCatalogo = { category_id: string; is_adult?: unknown; category_ids?: unknown };

export const kidsFilter = {
    isKidsActive(): boolean {
        return !!profileService.getActiveProfile()?.isKids;
    },

    /** O que o adulto escolheu para o perfil ativo nesta lista. */
    getEscolhas(): EscolhasAtivas {
        return escolhasDoPerfil(profileService.getActiveProfile()?.id, listaAtivaId());
    },

    /** Ids das categorias ADULTAS (sempre calculável; só APLICAR quando kids). */
    getBlockedCategoryIds(categories: Category[]): Set<string> {
        const blocked = new Set<string>();
        for (const category of categories) {
            if (isAdultCategoryName(category.category_name || '')) {
                blocked.add(String(category.category_id));
            }
        }
        return blocked;
    },

    /** Ids das categorias que o Kids deixa passar (padrão + liberadas − bloqueadas). */
    getAllowedCategoryIds(categories: Category[], escolhasDadas?: EscolhasAtivas): Set<string> {
        const escolhas = escolhasDadas ?? this.getEscolhas();
        const allowed = new Set<string>();
        for (const category of categories) {
            if (estaLiberada(estadoDaCategoria(category.category_name || '', escolhas))) {
                allowed.add(String(category.category_id));
            }
        }
        return allowed;
    },

    /** Há categorias, mas nenhuma serve para o Kids? A tela explica em vez de ficar vazia. */
    nenhumaLiberada(categories: Category[]): boolean {
        return categories.length > 0 && this.getAllowedCategoryIds(categories).size === 0;
    },

    /**
     * Aplica o gate do perfil ativo: se kids, só passa item de categoria
     * liberada, que não seja adulto por selo (is_adult) nem tenha id adulto
     * em category_ids. Item sem categoria conhecida NÃO passa. Perfil normal
     * passa reto (sem custo).
     */
    apply<T extends ItemDeCatalogo>(
        items: T[],
        categories: Category[]
    ): { items: T[]; categories: Category[] } {
        if (!this.isKidsActive()) return { items, categories };
        // Sem categorias não há como saber o que é de criança. Falha fechado,
        // como o resto das telas já trata.
        if (items.length > 0 && categories.length === 0) {
            throw new Error('Não deu para conferir as categorias deste perfil.');
        }
        const escolhas = this.getEscolhas();
        const allowed = this.getAllowedCategoryIds(categories, escolhas);
        // category_ids lista as categorias EXTRAS do item: ele só cai se alguma
        // for adulta ou bloqueada pelo adulto (estar numa categoria que o Kids
        // simplesmente não libera não é motivo, a principal já decide isso)
        const vetadas = new Set<string>();
        for (const category of categories) {
            const estado = estadoDaCategoria(category.category_name || '', escolhas);
            if (estado === 'adulta' || estado === 'bloqueada') vetadas.add(String(category.category_id));
        }
        const passa = (item: T): boolean => {
            if (marcadoAdulto(item.is_adult)) return false;
            if (item.category_id === undefined || item.category_id === null || item.category_id === '') return false;
            if (!allowed.has(String(item.category_id))) return false;
            const extras = item.category_ids;
            // Cache de antes da atualização não traz is_adult nem category_ids:
            // sem a informação, vale só a categoria principal (não trava).
            return !Array.isArray(extras) || !extras.some(id => vetadas.has(String(id)));
        };
        return {
            items: items.filter(passa),
            categories: categories.filter(category => allowed.has(String(category.category_id))),
        };
    },
};
