// Escopo de DADOS por perfil (item 54) e por PROVEDOR (item 18).
//
// REGRA DO PROVEDOR: favoritos, listas, progresso, lembretes, ocultos e último
// canal guardam ids Xtream, que recomeçam em 1 em todo provedor. Por isso cada
// provedor tem a sua cópia. A marca do provedor é um hash da URL LIMPA do
// servidor (nunca o id da playlist, que renasce a cada Sair; nunca o usuário,
// que renova no mesmo painel; sem protocolo nem porta padrão, porque http e
// https do mesmo painel são o mesmo provedor). Um provedor, "o dono", mantém as chaves
// ORIGINAIS: quem tem um provedor só não vê nada mudar e nada é copiado ou
// apagado. Os outros provedores usam `<chave>[__p_<perfil>]__v_<marca>`.
// Tema, texto, PIN e estatísticas de tempo são do aparelho/gosto: sem marca.
// O dono e o registro de uso dos provedores (`KEYS_ESCOPO_PROVEDOR`) vivem
// enquanto o dado que eles descrevem existir: nenhum "apagar" os alcança.
//
// Regra central: o perfil 'default' — e o estado "nenhum perfil escolhido" —
// continuam usando as CHAVES ORIGINAIS. Isso faz a migração ser um no-op para
// quem já tinha dados: nada é copiado, nada pode se perder no meio do caminho,
// e desinstalar o recurso não órfã nenhum dado. Perfis novos nascem vazios,
// que é exatamente o que se espera de um perfil novo.

import { KEYS_PROGRESSO, KEYS_LISTAS, SUFIXO_PERFIL, SUFIXO_PROVEDOR, HOME_SNAPSHOT_BASE } from './storageKeys';
import { normalizarUrlDoServidor } from './api';
import { readJson, removeKey, writeJson, writeRaw } from './safeStorage';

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
// { marca: { em: quando foi o provedor ativo pela última vez, nome: endereço } }:
// é daqui que sai "o provedor que a pessoa usava antes", já que o Sair apaga a lista
const USO_KEY = 'neostream_provedores_usados';

/** Bases cujo conteúdo é id do provedor. O tempo assistido (usage_stats) é do gosto da pessoa. */
const BASES_POR_PROVEDOR: readonly string[] = [...KEYS_PROGRESSO, ...KEYS_LISTAS].filter(
    base => base !== 'neostream_usage_stats'
);

/** Servidor sem protocolo, usuário nem porta padrão: http://a.tv e https://a.tv:443 são o mesmo painel. */
function enderecoDoServidor(url: string): string | null {
    try {
        const u = new URL(normalizarUrlDoServidor(url));
        return `${u.host}${u.pathname.replace(/\/+$/, '')}`.toLowerCase();
    } catch {
        return null;
    }
}

/** Hash curto e estável (FNV-1a) do endereço limpo do servidor. */
function marcaDoEndereco(limpa: string): string {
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
let nomeCache = '';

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
            const endereco = url ? enderecoDoServidor(url) : null;
            marcaCache = endereco ? marcaDoEndereco(endereco) : null;
            nomeCache = endereco ?? '';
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

/** Anota o provedor ativo como "usado agora": é a ordem que decide de onde vem a herança. */
function registrarUso(): void {
    const marca = marcaDoProvedorAtivo();
    if (!marca) return;
    const mapa = readJson<Record<string, { em: number; nome: string }>>(USO_KEY, {});
    // Sempre à frente dos outros, mesmo com o relógio da TV parado ou voltando
    const maisRecente = Math.max(0, ...Object.values(mapa).map(v => v?.em ?? 0));
    mapa[marca] = { em: Math.max(Date.now(), maisRecente + 1), nome: nomeCache };
    const recentes = Object.entries(mapa).sort((x, y) => y[1].em - x[1].em).slice(0, 20);
    writeJson(USO_KEY, Object.fromEntries(recentes));
}

/** Grava o dono (pela memória que poda cache). Devolve false só se o dono era preciso e não coube. */
function gravarDono(marca: string | null): boolean {
    if (!marca || donoDosDados()) return true;
    return writeRaw(DONO_KEY, marca).ok;
}

/**
 * Atribui o dado que já existe ao provedor ativo (uma gravação minúscula,
 * idempotente: nada é copiado nem apagado) e anota o provedor como o último
 * usado. Chamar no boot e ANTES de trocar de provedor, para o dado antigo
 * ficar com o provedor de onde ele veio. Devolve false se o dono não coube:
 * quem vai trocar de provedor não deve trocar, ou o dado do anterior passaria
 * a ser do novo.
 */
export function garantirDonoDosDados(): boolean {
    try {
        registrarUso();
        return gravarDono(marcaDoProvedorAtivo());
    } catch {
        return false;
    }
}

/** Segunda tentativa do dono depois da troca, com a marca de ANTES dela. */
export function garantirDonoDe(marca: string | null): boolean {
    try {
        return gravarDono(marca);
    } catch {
        return false;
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

/**
 * O que vale trazer quando a pessoa diz que é o mesmo provedor: favoritos,
 * listas, progresso, o selo de episódios novos, lembretes e o que os pais
 * ocultaram (antes da separação a ocultação sobrevivia à troca de endereço).
 */
const BASES_DA_HERANCA = [
    'neostream_favorites', 'neostream_watch_later', 'neostream_lists',
    'neostream_fav_channel_order', 'neostream_movie_progress', 'neostream_series_progress',
    'neostream_hidden_channels', 'neostream_hidden_categories', 'neostream_reminders',
    'neostream_series_lastmod',
];

/**
 * "Provedor vazio" não conta lembrete: o app arma e dispara lembretes sozinho
 * (um aviso aberto antes de a pessoa responder não pode matar a pergunta).
 */
const BASES_DO_VAZIO = BASES_DA_HERANCA.filter(base => base !== 'neostream_reminders');

const vazio = (valor: string | null) => !valor || valor === '[]' || valor === '{}';

/** Chaves com conteúdo de verdade deste provedor (o dono guarda as sem marca). */
function chavesComDado(marca: string, bases: readonly string[] = BASES_DA_HERANCA): string[] {
    const dono = donoDosDados();
    const achadas: string[] = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const nome = localStorage.key(i);
            if (!nome) continue;
            const p = partesDaChave(nome);
            if (p.marca !== (marca === dono ? null : marca) || !bases.includes(p.base)) continue;
            if (!vazio(localStorage.getItem(nome))) achadas.push(nome);
        }
    } catch {
        // sem leitura, sem oferta
    }
    return achadas;
}

/** Marcas que já deixaram dado ou rastro de uso, fora a do provedor ativo. */
function marcasConhecidas(): Map<string, { em: number; nome: string }> {
    const mapa = new Map<string, { em: number; nome: string }>();
    const uso = readJson<Record<string, { em?: number; nome?: string }>>(USO_KEY, {});
    for (const [marca, v] of Object.entries(uso)) mapa.set(marca, { em: v?.em ?? 0, nome: v?.nome ?? '' });
    const dono = donoDosDados();
    if (dono && !mapa.has(dono)) mapa.set(dono, { em: 0, nome: '' });
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const nome = localStorage.key(i);
            const marca = nome ? partesDaChave(nome).marca : null;
            if (marca && !mapa.has(marca)) mapa.set(marca, { em: 0, nome: '' });
        }
    } catch {
        // fica com o que já achou
    }
    return mapa;
}

/** De onde vem a herança: o provedor usado mais recentemente (antes do atual) que tem dado. */
export function origemDaHeranca(): { marca: string; nome: string } | null {
    const atual = marcaDoProvedorAtivo();
    if (!atual) return null;
    const candidatas = Array.from(marcasConhecidas())
        .filter(([marca]) => marca !== atual && chavesComDado(marca).length > 0)
        .sort((x, y) => y[1].em - x[1].em);
    return candidatas.length ? { marca: candidatas[0][0], nome: candidatas[0][1].nome } : null;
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
        writeJson(HERANCA_KEY, novos);
    } catch {
        // sem espaço: pergunta de novo na próxima abertura, sem dano
    }
}

/** Provedor ativo sem dado nenhum e outro com dado: vale perguntar (uma vez). */
export function devoOferecerHeranca(): boolean {
    const marca = marcaDoProvedorAtivo();
    if (!marca || !donoDosDados() || jaPerguntou(marca)) return false;
    if (chavesComDado(marca, BASES_DO_VAZIO).length > 0) return false;
    return origemDaHeranca() !== null;
}

/** Responde "não": não pergunta mais para este provedor. */
export function recusarHeranca(): void {
    const marca = marcaDoProvedorAtivo();
    if (marca) marcarPerguntada(marca);
}

/**
 * Responde "sim": COPIA (nunca move) o dado do provedor de origem para o ativo,
 * de todos os perfis. Sem espaço, desfaz o que copiou nesta chamada, devolve
 * false e não marca como respondida: o provedor segue vazio e a pergunta volta.
 */
export function aceitarHeranca(): boolean {
    const atual = marcaDoProvedorAtivo();
    const origem = origemDaHeranca();
    if (!atual || !origem) return false;
    const sufixo = atual === donoDosDados() ? '' : `${SUFIXO_PROVEDOR}${atual}`;
    const feitas: Array<{ chave: string; antes: string | null }> = [];
    const desfazer = () => {
        for (const { chave, antes } of feitas.reverse()) {
            if (antes === null) removeKey(chave);
            else writeRaw(chave, antes);
        }
    };
    for (const nome of chavesComDado(origem.marca)) {
        const p = partesDaChave(nome);
        const destino = `${p.base}${p.perfil !== null ? `${SUFFIX}${p.perfil}` : ''}${sufixo}`;
        try {
            const antes = localStorage.getItem(destino);
            if (!vazio(antes)) continue; // já tem conteúdo próprio
            if (!writeRaw(destino, localStorage.getItem(nome) as string).ok) {
                desfazer();
                return false;
            }
            feitas.push({ chave: destino, antes });
        } catch {
            desfazer();
            return false;
        }
    }
    marcarPerguntada(atual);
    return true;
}
