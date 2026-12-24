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
import { storage } from './storage';
import { marcaDoProvedorAtivo, bloqueiosKidsDaReserva } from './profileScope';
import { idAntigoDaLista, idDoProvedor, type EscolhasKids } from './kidsTabela';
import type { Category } from '../types';

/** Minúsculas, sem acento, pontuação e '_' viram espaço: "XXX_HD" → "xxx hd". */
export function chaveDaCategoria(name: string): string {
    // NFKD também converte letra estilizada ("𝐈𝐍𝐅𝐀𝐍𝐓𝐈𝐋") e largura cheia em letra
    // comum, e vem ANTES do toLowerCase: a maiúscula estilizada não tem minúscula.
    // '+' vira 'plus' ANTES de limpar a pontuação: "DISNEY+" e "DISNEY" são
    // categorias diferentes (a primeira é o catálogo inteiro do serviço)
    const bruto = (name || '').normalize('NFKD').toLowerCase().replace(/\+/g, ' plus ').trim();
    const chave = bruto
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    // Cirílico, árabe, só emoji: nada sobra em a-z0-9 e a categoria sumiria da
    // lista do adulto. Sem letra latina, vale o próprio nome aparado.
    return chave || bruto.replace(/\s+/g, ' ');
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
    /brasileirinha|sexprive|sex prive/,
    /(^| )18( |anos|$)/,
    /maiores de 18|somente maiores|so maiores|apenas maiores/,
    // "hot" só como o nome inteiro da categoria (com prefixo de seção ou
    // qualidade) ou em "canais hot"
    /^(canais |filmes |series |vod |tv )?hot( 4k| hd| fhd| uhd)?$/,
    /(^| )cana(l|is) hot( |$)/,
    // "+ HOT": o '+' já virou 'plus' na chave
    /(^| )plus hot( 4k| hd| fhd| uhd)?$/,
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

// Pistas de Infantil e Animação (nomes comuns de canais e coleções de listas IPTV
// do Brasil, de Portugal, em espanhol e em inglês). Ficam AQUI e não na tabela de
// gêneros do catálogo: esta lista decide o que uma criança vê, a outra só o chip
// de gênero do adulto. Casam pelo nome normalizado, como palavra inteira (com até
// duas letras de flexão: "desenhos", "infantis").
const PISTAS_KIDS = [
    'infantil', 'infantis', 'infantiles', 'infantojuvenil', 'infanto juvenil', 'kids', 'kid', 'crianca', 'ninos',
    'children', 'miudos', 'baby', 'bebe',
    'animacao', 'animacoes', 'animation', 'animated', 'animado', 'animacion', 'desenho', 'dibujos', 'cartoon', 'toon', 'toons',
    'disney', 'pixar', 'dreamworks', 'nickelodeon', 'nick', 'nick jr', 'cartoonito', 'cartoon network', 'discovery kids', 'gloob',
    'gloobinho', 'boomerang', 'zoo moo', 'zoomoo', 'tooncast', 'clan', 'baby tv', 'babytv', 'panda', 'biggs', 'ra tim bum', 'ratimbum',
    'mundo bita', 'turma da monica', 'galinha pintadinha', 'peppa', 'patrulha canina', 'paw patrol', 'cocomelon', 'bluey', 'masha',
    'pocoyo', 'bob esponja', 'spongebob', 'familia', 'family',
];
// Se qualquer uma destas aparece, a categoria NÃO entra sozinha, mesmo com pista
// infantil em outra posição ("DISNEY+ | TERROR", "ANIMAÇÃO +16").
const PISTAS_DE_VETO = [
    'terror', 'horror', 'crime', 'policial', 'suspense', 'thriller', 'misterio', 'mystery', 'guerra', 'belico',
    '16', 'maiores', 'family guy', 'south park', 'american dad', 'familia da pesada', 'soprano',
];

const regexDePista = new Map<string, RegExp>();
function temPista(chave: string, pista: string): boolean {
    let regex = regexDePista.get(pista);
    if (!regex) {
        regex = new RegExp(`(^| )${pista}[a-z]{0,2}( |$)`);
        regexDePista.set(pista, regex);
    }
    return regex.test(chave);
}

// Nome do SERVIÇO (Disney+, Star+) é o catálogo inteiro dele, com títulos 16 e 18.
// Só entra sozinho se houver outra pista infantil ("Disney+ Kids").
// Testado sobre a chave: DISNEY_PLUS, DISNEY | PLUS, DISNEY+ e letra estilizada dão a mesma.
const NOME_DE_SERVICO = /(^| )(disney|star) ?plus( |$)/;

/** A categoria entra no Kids sem o adulto fazer nada? (Infantil ou Animação) */
export function liberadaPorPadrao(name: string): boolean {
    if (isAdultCategoryName(name)) return false;
    const chave = chaveDaCategoria(name);
    if (PISTAS_DE_VETO.some(pista => temPista(chave, pista))) return false;
    const servico = NOME_DE_SERVICO.test(chave);
    return PISTAS_KIDS.some(pista => !(servico && pista === 'disney') && temPista(chave, pista));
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

/**
 * Chave de ANTES da lista ativa (URL + usuário): só para ler o que o adulto já
 * tinha escolhido, até a escolha ser regravada na chave do provedor.
 */
export function listaAtivaIdAntigo(): string | null {
    // A credencial em uso é quem diz o provedor (listaAtivaId também parte dela). Com a memória
    // cheia no login a playlist nova não entra na lista, que ainda aponta a anterior: ler a
    // chave dela devolveria ao outro provedor a liberação do primeiro.
    const cred = storage.getCredentials();
    if (cred?.url) return idAntigoDaLista(cred.url, cred.username ?? '');
    const id = playlistService.getActiveId();
    const entrada = id ? playlistService.list().find(p => p.id === id) : undefined;
    return entrada ? idAntigoDaLista(entrada.url, entrada.username) : null;
}

/**
 * Lista ativa: a escolha do adulto vale por PROVEDOR (o servidor, sem protocolo
 * nem usuário), como os favoritos. Não pelo id da playlist, que renasce a cada
 * Sair; e não pelo usuário, que renova no mesmo painel: o que o adulto bloqueou
 * voltaria a aparecer no Kids sem aviso.
 */
export function listaAtivaId(): string {
    const marca = marcaDoProvedorAtivo();
    if (marca) return idDoProvedor(marca);
    const id = playlistService.getActiveId();
    return listaAtivaIdAntigo() ?? (id || 'default');
}

/**
 * O que o adulto escolheu para o perfil Kids na lista ativa. Enquanto o provedor não respondeu a
 * pergunta da herança e ainda não tem escolha sua, somam-se os BLOQUEIOS da origem (nunca as
 * liberações): o endereço novo não mostra à criança a categoria que o adulto bloqueou.
 */
export function escolhasDoKids(perfilId: string): EscolhasKids {
    const guardadas = parentalService.getKidsEscolhas(perfilId, listaAtivaId(), listaAtivaIdAntigo() ?? undefined);
    const extras = bloqueiosKidsDaReserva(perfilId);
    if (extras.length === 0) return guardadas;
    const bloqueadas = Array.from(new Set([...guardadas.bloqueadas, ...extras]));
    return { liberadas: guardadas.liberadas.filter(c => !bloqueadas.includes(c)), bloqueadas };
}

function escolhasDoPerfil(perfilId: string | undefined): EscolhasAtivas {
    const guardadas = perfilId ? escolhasDoKids(perfilId) : { liberadas: [], bloqueadas: [] };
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
        return escolhasDoPerfil(profileService.getActiveProfile()?.id);
    },

    /**
     * Etiqueta do que este perfil enxerga: '' para quem não é Kids; para o Kids,
     * perfil + lista + escolhas do adulto. Cache de catálogo filtrado tem de
     * carregar isto: o filtro muda com o perfil e com a edição do adulto.
     */
    assinatura(): string {
        const perfil = profileService.getActiveProfile();
        if (!perfil?.isKids) return '';
        const listaId = listaAtivaId();
        return `${perfil.id}|${listaId}|${JSON.stringify(escolhasDoKids(perfil.id))}`;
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
        categories: Category[],
        /** Quem decidiu "é Kids" antes de baixar (perfil pode trocar no meio) força o filtro. */
        forcar = false
    ): { items: T[]; categories: Category[] } {
        if (!forcar && !this.isKidsActive()) return { items, categories };
        // Sem categorias não há como saber o que é de criança. Falha fechado, como o resto das telas já trata.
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
