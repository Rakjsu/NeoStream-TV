// Reset seletivo e inventário de dados (itens 61, 62, 63).
//
// As chaves são casadas por PREDICADO sobre tudo que existe no localStorage,
// nunca por uma lista fixa: o app tem chaves com sufixo de perfil (`__p_<id>`, `__v_<provedor>`)
// e com prefixo dinâmico (ordenação por aba, offset de EPG por playlist).
// Uma lista fixa deixaria lixo para trás na primeira chave nova.

import { scopedKey, partesDaChave, aoApagarDadosDeTodosOsPerfis } from './profileScope';
import {
    KEYS_CONTA,
    KEYS_PROGRESSO,
    KEYS_LISTAS,
    KEYS_PREFERENCIAS,
    KEYS_CACHE,
    PREFIXOS_CACHE,
    PREFIXOS_PREFERENCIAS,
} from './storageKeys';

export type DataGroup = 'progresso' | 'listas' | 'perfis' | 'caches' | 'preferencias' | 'conta';

/**
 * Canais e categorias ocultos são a base do controle parental na prática: ficam
 * fora de qualquer "apagar", senão um reset de favoritos devolvia à grade o que
 * os pais esconderam.
 */
const OCULTACAO = ['neostream_hidden_channels', 'neostream_hidden_categories'];
const LISTAS_SEM_OCULTACAO = KEYS_LISTAS.filter(base => !OCULTACAO.includes(base));

interface GroupDef {
    label: string;
    description: string;
    /** Bases (sem o sufixo de perfil) e prefixos que pertencem ao grupo */
    bases: string[];
    prefixes: string[];
    /** 'perfil' = só as chaves do perfil ativo; 'todos' = as de todos os perfis */
    escopo: 'perfil' | 'todos';
}

export const DATA_GROUPS: Record<DataGroup, GroupDef> = {
    progresso: {
        label: 'Progresso e histórico',
        description: 'Continuar assistindo, itens marcados como vistos e a retrospectiva.',
        bases: [...KEYS_PROGRESSO],
        prefixes: [],
        escopo: 'perfil',
    },
    listas: {
        label: 'Favoritos e Minha Lista',
        description: 'Favoritos, Minha Lista e listas nomeadas, ordem dos canais favoritos, lembretes e último canal. Os canais ocultos ficam.',
        bases: [...LISTAS_SEM_OCULTACAO],
        prefixes: [],
        escopo: 'perfil',
    },
    perfis: {
        label: 'Favoritos e progresso de TODOS os perfis',
        description: 'Favoritos, listas, lembretes e progresso de todos os perfis da casa, não só deste. Os canais ocultos ficam.',
        bases: [...KEYS_PROGRESSO, ...LISTAS_SEM_OCULTACAO],
        prefixes: [],
        escopo: 'todos',
    },
    caches: {
        label: 'Caches',
        description: 'Capas e fichas do TMDB e o catálogo guardado. Tudo volta sozinho.',
        bases: [...KEYS_CACHE],
        prefixes: [...PREFIXOS_CACHE],
        escopo: 'todos',
    },
    preferencias: {
        label: 'Preferências',
        description: 'Tema, acessibilidade, filtros, ajustes do player e da TV ao vivo.',
        bases: [...KEYS_PREFERENCIAS],
        prefixes: [...PREFIXOS_PREFERENCIAS],
        escopo: 'todos',
    },
    conta: {
        label: 'Conta e perfis',
        description: 'Credenciais, playlists, perfis, PIN e o estado da configuração inicial.',
        bases: [...KEYS_CONTA],
        prefixes: [],
        escopo: 'todos',
    },
};

export const DATA_GROUP_IDS = Object.keys(DATA_GROUPS) as DataGroup[];

function allKeys(): string[] {
    const keys: string[] = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key) keys.push(key);
        }
    } catch {
        return [];
    }
    return keys;
}

/** A chave pertence ao grupo? Aceita o sufixo de perfil `__p_<id>`. */
function belongsTo(key: string, group: GroupDef): boolean {
    const base = partesDaChave(key).base;
    // Grupo de perfil: só a chave do perfil ativo (a do 'default' é a base pura)
    if (group.escopo === 'perfil' && key !== scopedKey(base)) return false;
    return group.bases.includes(base) || group.prefixes.some(prefix => base.startsWith(prefix));
}

/** A chave (mesmo que ainda não exista no armazenamento) é do grupo? */
export function keyBelongsToGroup(key: string, group: DataGroup): boolean {
    return belongsTo(key, DATA_GROUPS[group]);
}

export function keysOfGroup(group: DataGroup): string[] {
    const def = DATA_GROUPS[group];
    return allKeys().filter(key => belongsTo(key, def));
}

export interface ResetResult {
    removed: number;
    bytes: number;
}

export function resetGroup(group: DataGroup): ResetResult {
    const keys = keysOfGroup(group);
    let bytes = 0;
    for (const key of keys) {
        try {
            bytes += (localStorage.getItem(key)?.length || 0) * 2;
            localStorage.removeItem(key);
        } catch {
            // segue removendo as outras
        }
    }
    if (group === 'perfis') aoApagarDadosDeTodosOsPerfis();
    return { removed: keys.length, bytes };
}

/** Quanto cada grupo ocupa hoje (KB) — mostrado ao lado de cada opção. */
export function groupSizeKb(group: DataGroup): number {
    const total = keysOfGroup(group).reduce(
        (sum, key) => sum + (localStorage.getItem(key)?.length || 0) * 2,
        0
    );
    return Math.round(total / 1024);
}
