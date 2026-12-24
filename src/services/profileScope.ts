// Escopo de DADOS por perfil (item 54) e por PROVEDOR (item 18).
//
// REGRA DO PROVEDOR: favoritos, listas, progresso, lembretes, ocultos e último
// canal guardam ids Xtream, que recomeçam em 1 em todo provedor. Por isso cada
// provedor tem a sua cópia. A marca do provedor é um hash da URL LIMPA do
// servidor (nunca o id da playlist, que renasce a cada Sair; nunca o usuário,
// que renova no mesmo painel). Um provedor, "o dono", mantém as chaves
// ORIGINAIS: quem tem um provedor só não vê nada mudar e nada é copiado ou
// apagado. Os outros provedores usam `<chave>[__p_<perfil>]__v_<marca>`.
// Tema, texto, PIN e estatísticas de tempo são do aparelho/gosto: sem marca.
//
// Regra central: o perfil 'default' — e o estado "nenhum perfil escolhido" —
// continuam usando as CHAVES ORIGINAIS. Isso faz a migração ser um no-op para
// quem já tinha dados: nada é copiado, nada pode se perder no meio do caminho,
// e desinstalar o recurso não órfã nenhum dado. Perfis novos nascem vazios,
// que é exatamente o que se espera de um perfil novo.

import { KEYS_PROGRESSO, KEYS_LISTAS, SUFIXO_PERFIL, SUFIXO_PROVEDOR, HOME_SNAPSHOT_BASE } from './storageKeys';
import { normalizarUrlDoServidor } from './api';

const PROFILES_KEY = 'neostream_tv_profiles';
const SUFFIX = SUFIXO_PERFIL;

// getItem é barato; JSON.parse não é. Só reparseia quando a string muda —
// scopedKey() é chamado em todo isFavorite()/getMovie() do app.
let cachedRaw: string | null = null;
let cachedId: string | null = null;

/** Id do perfil ativo, ou null se ainda não há perfis. */
export function activeProfileId(): string | null {
    try {
        const raw = localStorage.getItem(PROFILES_KEY);
        if (raw !== cachedRaw) {
            cachedRaw = raw;
            const parsed: unknown = raw ? JSON.parse(raw) : null;
            const id = (parsed as { activeProfileId?: unknown } | null)?.activeProfileId;
            cachedId = typeof id === 'string' ? id : null;
        }
        return cachedId;
    } catch {
        return null;
    }
}

const PLAYLISTS_KEY = 'neostream_playlists';
const CREDENTIALS_KEY = 'neostream_credentials';
const DONO_KEY = 'neostream_data_owner';
const HERANCA_KEY = 'neostream_heranca_perguntada';

/** Bases cujo conteúdo é id do provedor. O tempo assistido (usage_stats) é do gosto da pessoa. */
const BASES_POR_PROVEDOR: readonly string[] = [...KEYS_PROGRESSO, ...KEYS_LISTAS].filter(
    base => base !== 'neostream_usage_stats'
);

/** Hash curto e estável (FNV-1a) da URL limpa do servidor. */
function marcaDaUrl(url: string): string | null {
    let limpa: string;
    try {
        limpa = normalizarUrlDoServidor(url).toLowerCase();
    } catch {
        return null;
    }
    let h = 0x811c9dc5;
    for (let i = 0; i < limpa.length; i++) {
        h ^= limpa.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
}

// Mesmo cuidado do activeProfileId: scopedKey roda em todo isFavorite()
let marcaRaw = '';
let marcaCache: string | null = null;

/** Marca do provedor ATIVO (playlist ativa; sem lista, a credencial), ou null. */
export function marcaDoProvedorAtivo(): string | null {
    try {
        const lista = localStorage.getItem(PLAYLISTS_KEY) || '';
        const cred = localStorage.getItem(CREDENTIALS_KEY) || '';
        const raw = `${lista}|${cred}`;
        if (raw !== marcaRaw) {
            marcaRaw = raw;
            let url: string | null = null;
            try {
                const dados = JSON.parse(lista || '{}') as { activeId?: string; playlists?: Array<{ id?: string; url?: string }> };
                url = dados.playlists?.find(p => p?.id === dados.activeId)?.url ?? null;
            } catch {
                url = null;
            }
            if (!url) {
                try {
                    url = (JSON.parse(cred || 'null') as { url?: string } | null)?.url ?? null;
                } catch {
                    url = null;
                }
            }
            marcaCache = url ? marcaDaUrl(url) : null;
        }
        return marcaCache;
    } catch {
        return null;
    }
}

function donoDosDados(): string | null {
    try {
        return localStorage.getItem(DONO_KEY);
    } catch {
        return null;
    }
}

/**
 * Atribui o dado que já existe ao provedor ativo (uma gravação minúscula,
 * idempotente: nada é copiado nem apagado). Chamar no boot e ANTES de trocar
 * de provedor, para o dado antigo ficar com o provedor de onde ele veio.
 */
export function garantirDonoDosDados(): void {
    try {
        if (localStorage.getItem(DONO_KEY)) return;
        const marca = marcaDoProvedorAtivo();
        if (marca) localStorage.setItem(DONO_KEY, marca);
    } catch {
        // sem dono gravado tudo segue nas chaves originais
    }
}

/** Sufixo do provedor para esta base: vazio para o dono, para base do aparelho e antes de haver dono. */
function sufixoDoProvedor(base: string): string {
    if (!BASES_POR_PROVEDOR.includes(base)) return '';
    const dono = donoDosDados();
    const marca = marcaDoProvedorAtivo();
    if (!dono || !marca || marca === dono) return '';
    return `${SUFIXO_PROVEDOR}${marca}`;
}

/** Chave de dado no escopo do perfil (e do provedor) ativo. */
export function scopedKey(base: string): string {
    const id = activeProfileId();
    const prov = sufixoDoProvedor(base);
    if (!id || id === 'default') return `${base}${prov}`;
    return `${base}${SUFFIX}${id}${prov}`;
}

/** Base, perfil e marca de uma chave guardada (sem sufixo, o campo vem null). */
export function partesDaChave(key: string): { base: string; perfil: string | null; marca: string | null } {
    const iv = key.indexOf(SUFIXO_PROVEDOR);
    const marca = iv >= 0 ? key.slice(iv + SUFIXO_PROVEDOR.length) : null;
    const resto = iv >= 0 ? key.slice(0, iv) : key;
    const ip = resto.indexOf(SUFFIX);
    return ip >= 0
        ? { base: resto.slice(0, ip), perfil: resto.slice(ip + SUFFIX.length), marca }
        : { base: resto, perfil: null, marca };
}

/** Chave de dado no escopo de UM perfil específico (limpeza, backup). */
export function scopedKeyFor(base: string, profileId: string): string {
    return profileId === 'default' ? base : `${base}${SUFFIX}${profileId}`;
}

/**
 * Bases que são DADO do usuário e portanto vivem por perfil. Preferências de
 * aparelho (tema, acessibilidade, teto de qualidade) ficam de fora de
 * propósito: são do aparelho e da sala, não de quem está assistindo.
 */
export const SCOPED_BASES: readonly string[] = [...KEYS_PROGRESSO, ...KEYS_LISTAS];

/**
 * Apaga todo o dado de um perfil (usado ao excluir o perfil).
 * Vale também para 'default', cujo dado mora nas chaves BASE: pular esse caso
 * deixava favoritos e progresso do perfil excluído vivos no armazenamento,
 * prontos pra reaparecer no próximo perfil que virasse 'default'.
 */
export function purgeProfileData(profileId: string): void {
    for (const base of SCOPED_BASES) {
        try {
            localStorage.removeItem(scopedKeyFor(base, profileId));
        } catch {
            // segue tentando as outras
        }
    }
    // Cópias por provedor deste perfil (`..__v_<marca>`)
    try {
        const alvoPerfil = profileId === 'default' ? null : profileId;
        const alvo: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const nome = localStorage.key(i);
            if (!nome) continue;
            const p = partesDaChave(nome);
            if (p.marca !== null && p.perfil === alvoPerfil && SCOPED_BASES.includes(p.base)) alvo.push(nome);
        }
        alvo.forEach(n => localStorage.removeItem(n));
    } catch {
        // é limpeza
    }
    // Retratos da Home do perfil (um por playlist): `base__p_<perfil>_<playlist>`;
    // o do 'default' é `base_<playlist>`, sem o marcador de perfil
    try {
        const prefixo = `${scopedKeyFor(HOME_SNAPSHOT_BASE, profileId)}_`;
        const alvo: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const nome = localStorage.key(i);
            if (nome && nome.startsWith(prefixo) && (profileId !== 'default' || !nome.includes(SUFFIX))) alvo.push(nome);
        }
        alvo.forEach(n => localStorage.removeItem(n));
    } catch {
        // é limpeza: o retrato vence sozinho em 24 h
    }
}

const MIGRATED_KEY = 'neostream_scope_migrated';
// Bases que entraram no escopo DEPOIS da primeira migração. Quem já rodou a v1
// tem a flag gravada e nunca mais passaria pelo laço — a ocultação de canais
// ficaria pra trás na chave base e o usuário abriria o app com os 40 canais
// que ele escondeu de volta na grade.
const MIGRATED_V2_KEY = 'neostream_scope_migrated_v2';
const BASES_V2 = ['neostream_hidden_channels', 'neostream_hidden_categories'];

/**
 * Migração única do item 54.
 *
 * Antes do escopo por perfil, TODO dado ia para as chaves base — inclusive
 * quando o usuário já tinha criado e ativado um perfil próprio. Sem esta
 * função, atualizar o app com um perfil não-'default' ativo abriria a TV com
 * favoritos, "Continuar assistindo", lembretes e estatísticas aparentemente
 * vazios: o dado continuaria no disco, inalcançável.
 */
/** Move um conjunto de bases pro escopo do perfil ativo (uma vez só). */
function moverParaOEscopo(bases: readonly string[], id: string): void {
    for (const base of bases) {
        try {
            const target = scopedKeyFor(base, id);
            if (localStorage.getItem(target) !== null) continue; // já tem dado próprio
            const value = localStorage.getItem(base);
            if (value === null) continue;
            localStorage.setItem(target, value);
            // Só larga a origem depois de conferir que o destino gravou: numa
            // TV com quota estourada, remover antes destruiria o dado de vez
            if (localStorage.getItem(target) === value) localStorage.removeItem(base);
        } catch {
            // a base que falhar continua onde está — visível de novo no perfil principal
        }
    }
}

/**
 * Segunda leva da migração de escopo: a ocultação de canais só virou dado de
 * perfil depois que a primeira migração já tinha rodado em todo mundo.
 */
export function migrateHiddenScope(): void {
    try {
        if (localStorage.getItem(MIGRATED_V2_KEY)) return;
        localStorage.setItem(MIGRATED_V2_KEY, '1');
    } catch {
        return;
    }
    const id = activeProfileId();
    if (!id || id === 'default') return;
    moverParaOEscopo(BASES_V2, id);
}

export function migrateScopeOnce(): void {
    try {
        if (localStorage.getItem(MIGRATED_KEY)) return;
        // A marca é gravada ANTES de mover: se algo falhar no meio, uma
        // segunda execução sobrescreveria dado já legítimo do perfil.
        localStorage.setItem(MIGRATED_KEY, '1');
    } catch {
        return; // sem marca confiável, não mexe em nada
    }

    const id = activeProfileId();
    if (!id || id === 'default') return; // aqui a migração é de fato um no-op

    moverParaOEscopo(SCOPED_BASES, id);
}

// ---------------------------------------------------------------------------
// Provedor que mudou de endereço: oferecer trazer os dados do outro (uma vez)
// ---------------------------------------------------------------------------

/** O que vale trazer: favoritos, listas e progresso. Lembretes e ocultos ficam: são de canais do outro provedor. */
const BASES_DA_HERANCA = [
    'neostream_favorites', 'neostream_watch_later', 'neostream_lists',
    'neostream_fav_channel_order', 'neostream_movie_progress', 'neostream_series_progress',
];

function chavesComDado(deMarca: string | null): string[] {
    const achadas: string[] = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const nome = localStorage.key(i);
            if (!nome) continue;
            const p = partesDaChave(nome);
            if (p.marca !== deMarca || !BASES_DA_HERANCA.includes(p.base)) continue;
            const valor = localStorage.getItem(nome);
            if (valor && valor !== '[]' && valor !== '{}') achadas.push(nome);
        }
    } catch {
        // sem leitura, sem oferta
    }
    return achadas;
}

function jaPerguntou(marca: string): boolean {
    try {
        const lista: unknown = JSON.parse(localStorage.getItem(HERANCA_KEY) || '[]');
        return Array.isArray(lista) && lista.includes(marca);
    } catch {
        return false;
    }
}

function marcarPerguntada(marca: string): void {
    try {
        const lista: unknown = JSON.parse(localStorage.getItem(HERANCA_KEY) || '[]');
        const novos = Array.isArray(lista) ? lista : [];
        if (!novos.includes(marca)) novos.push(marca);
        localStorage.setItem(HERANCA_KEY, JSON.stringify(novos));
    } catch {
        // sem espaço: pergunta de novo na próxima abertura, sem dano
    }
}

/** Provedor ativo sem dado nenhum, e o dono tem favoritos ou progresso: vale perguntar (uma vez). */
export function devoOferecerHeranca(): boolean {
    const marca = marcaDoProvedorAtivo();
    const dono = donoDosDados();
    if (!marca || !dono || marca === dono || jaPerguntou(marca)) return false;
    if (chavesComDado(marca).length > 0) return false;
    return chavesComDado(null).length > 0;
}

/** Responde "não": não pergunta mais para este provedor. */
export function recusarHeranca(): void {
    const marca = marcaDoProvedorAtivo();
    if (marca) marcarPerguntada(marca);
}

/**
 * Responde "sim": COPIA (nunca move) o dado do dono para o provedor ativo, de
 * todos os perfis. Sem espaço, devolve false e não marca como respondida.
 */
export function aceitarHeranca(): boolean {
    const marca = marcaDoProvedorAtivo();
    if (!marca) return false;
    for (const origem of chavesComDado(null)) {
        const destino = `${origem}${SUFIXO_PROVEDOR}${marca}`;
        try {
            if (localStorage.getItem(destino) !== null) continue;
            const valor = localStorage.getItem(origem) as string;
            localStorage.setItem(destino, valor);
            if (localStorage.getItem(destino) !== valor) return false;
        } catch {
            return false;
        }
    }
    marcarPerguntada(marca);
    return true;
}
