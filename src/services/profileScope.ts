// Escopo de DADOS por perfil (item 54) e por PROVEDOR (item 18).
//
// REGRA DO PROVEDOR: favoritos, listas, progresso, lembretes, ocultos e último
// canal guardam ids Xtream, que recomeçam em 1 em todo provedor. Por isso cada
// provedor tem a sua cópia. A marca do provedor é um hash da URL LIMPA do
// servidor (nunca o id da playlist, que renasce a cada Sair; nunca o usuário,
// que renova no mesmo painel e só entra aqui como hash, para comparar contas; sem protocolo nem porta padrão, porque http e
// https do mesmo painel são o mesmo provedor). Um provedor, "o dono", mantém as chaves
// ORIGINAIS: quem tem um provedor só não vê nada mudar e nada é copiado ou
// apagado. Os outros provedores usam `<chave>[__p_<perfil>]__v_<marca>`.
// Tema, texto, PIN e estatísticas de tempo são do aparelho/gosto: sem marca.
// Exceções que também levam o provedor, por usarem o id Xtream: a qualidade e o zoom
// lembrados por conteúdo (`chaveDoConteudo`: `<marca>:live-120` fora do dono) e a
// escolha do adulto no Kids (`prov-<marca>`, no kidsTabela, trazida junto na herança).
// Dado de antes da separação que servia a mais de uma playlist fica marcado
// (`neostream_heranca_legado`) para a pergunta não aconselhar "Não" a quem só nunca o separou.
// Endereço novo do mesmo provedor: a pergunta de herança oferece o dado de cada outro
// provedor que tenha favoritos, listas, progresso ou ocultos (selo de episódios e
// lembretes o app grava sozinho: vêm junto, mas não contam), até a pessoa responder.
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
import { MAX_LISTAS, MAX_ITENS_POR_LISTA, nomeDisponivel } from './listsService';
import { semearEscolhas, mesclarEscolhas, idAntigoDaLista, idDoProvedor, lerTabelaKids, gravarTabelaKids } from './kidsTabela';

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
// A marca do provedor cujo dado já existia, para mais de uma playlist de servidores
// diferentes, ANTES da separação por provedor: quem usava duas playlists tinha tudo
// misturado nas mesmas chaves. A pergunta da herança usa isto para não dizer que o
// outro provedor "não tem nada seu" nem aconselhar "Não" a quem só nunca teve dado separado.
const LEGADO_KEY = 'neostream_heranca_legado';
// As marcas que estavam na lista nesse momento: só elas "eram do legado". Um provedor que
// entra depois da atualização é outro provedor de verdade, mesmo que o dado venha do legado.
const LEGADO_LISTA_KEY = 'neostream_heranca_legado_lista';
// Depois de apagar favoritos e progresso de TODOS os perfis só sobram os ocultos: a marca do
// legado segue (protege o Kids enquanto a pergunta pende), mas já não há favorito "de antes"
// para a pergunta falar dele.
const LEGADO_SO_OCULTOS_KEY = 'neostream_heranca_legado_so_ocultos';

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

/** `usuario` é só o hash do usuário (comparar "mesma conta"): o nome da conta não fica legível no aparelho */
export interface Provedor { marca: string; nome: string; usuario: string }

function provedorDeUrl(url: string | undefined | null, usuario: string | undefined | null): Provedor | null {
    const endereco = url ? enderecoDoServidor(url) : null;
    return endereco ? { marca: marcaDoEndereco(endereco), nome: endereco, usuario: usuario ? marcaDoEndereco(usuario.toLowerCase()) : '' } : null;
}

/** Provedor da playlist ativa na LISTA (sem olhar a credencial). */
function provedorDaLista(): Provedor | null {
    try {
        const dados = JSON.parse(localStorage.getItem(PLAYLISTS_KEY) || '{}') as {
            activeId?: string; playlists?: Array<{ id?: string; url?: string; username?: string }>;
        };
        const p = dados.playlists?.find(x => x?.id === dados.activeId);
        return provedorDeUrl(p?.url, p?.username);
    } catch {
        return null;
    }
}

// Mesmo cuidado do activeProfileId: scopedKey roda em todo isFavorite()
let marcaRaw = '';
let provedorCache: Provedor | null = null;

/** Provedor ATIVO: o da credencial em uso (é com ela que o app conversa); sem ela, o da lista. */
function provedorAtivo(): Provedor | null {
    try {
        const lista = localStorage.getItem(PLAYLISTS_KEY) || '';
        const cred = localStorage.getItem(CREDENTIALS_KEY) || '';
        const raw = `${lista}|${cred}`;
        if (raw !== marcaRaw) {
            marcaRaw = raw;
            let doCred: Provedor | null = null;
            try {
                const c = JSON.parse(cred || 'null') as { url?: string; username?: string } | null;
                doCred = provedorDeUrl(c?.url, c?.username);
            } catch {
                doCred = null;
            }
            provedorCache = doCred ?? provedorDaLista();
        }
        return provedorCache;
    } catch {
        return null;
    }
}

/**
 * Marca do provedor ATIVO, ou null. Vem da credencial, não da lista: se a
 * lista não coube na memória (login com TV cheia) a credencial já aponta o
 * provedor novo, e a marca da lista misturaria o dado dos dois.
 */
export function marcaDoProvedorAtivo(): string | null {
    return provedorAtivo()?.marca ?? null;
}

function legadoDosDados(): string | null {
    try {
        return localStorage.getItem(LEGADO_KEY);
    } catch {
        return null;
    }
}

/** O provedor ativo já existia (estava na lista) quando o dado ainda era de todas as playlists. */
export function ativoEraDoLegado(): boolean {
    const marca = marcaDoProvedorAtivo();
    return !!marca && !!legadoDosDados() && lerMarcas(LEGADO_LISTA_KEY).includes(marca);
}

/** Há favoritos, listas ou progresso de antes da separação para a pergunta mencionar (não só ocultos). */
export function legadoTemDadoCompartilhado(): boolean {
    try {
        return ativoEraDoLegado() && localStorage.getItem(LEGADO_SO_OCULTOS_KEY) === null;
    } catch {
        return false;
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
function registrarUso(p: Provedor | null): void {
    if (!p) return;
    const marca = p.marca;
    const mapa = readJson<Record<string, { em: number; nome: string; usuario?: string }>>(USO_KEY, {});
    // Sempre à frente dos outros, mesmo com o relógio da TV parado ou voltando
    const maisRecente = Math.max(0, ...Object.values(mapa).map(v => v?.em ?? 0));
    mapa[marca] = { em: Math.max(Date.now(), maisRecente + 1), nome: p.nome, usuario: p.usuario };
    const recentes = Object.entries(mapa).sort((x, y) => y[1].em - x[1].em).slice(0, 20);
    writeJson(USO_KEY, Object.fromEntries(recentes));
}

/** Marcas dos servidores das playlists guardadas na lista. */
function marcasDaLista(): Set<string> {
    const marcas = new Set<string>();
    try {
        const dados = JSON.parse(localStorage.getItem(PLAYLISTS_KEY) || '{}') as { playlists?: Array<{ url?: string }> };
        for (const p of dados.playlists ?? []) {
            const e = p?.url ? enderecoDoServidor(p.url) : null;
            if (e) marcas.add(marcaDoEndereco(e));
        }
    } catch {
        // sem lista legível, sem marca
    }
    return marcas;
}

/**
 * Grava o dono (pela memória que poda cache). Devolve false só se o dono era preciso e não coube.
 * Com dado de antes da separação e mais de um servidor na lista, esse dado é de TODAS as playlists,
 * não só do dono: as marcas do legado entram ANTES do dono e, se não couberem, o dono também fica
 * de fora. Como o dono é o que diz "já gravei", o próximo boot tenta tudo de novo, em vez de nunca
 * mais gravar as marcas.
 */
function gravarDono(marca: string | null): boolean {
    if (!marca || donoDosDados()) return true;
    if (marcasDaLista().size > 1 && chavesComDado(marca, BASES_QUE_CONTAM, marca).length > 0) {
        const gravouMarcas = writeRaw(LEGADO_KEY, marca).ok
            && writeJson(LEGADO_LISTA_KEY, Array.from(marcasDaLista())).ok;
        if (!gravouMarcas) {
            removeKey(LEGADO_KEY);
            removeKey(LEGADO_LISTA_KEY);
            return false;
        }
    }
    const gravou = writeRaw(DONO_KEY, marca).ok;
    if (!gravou) {
        removeKey(LEGADO_KEY);
        removeKey(LEGADO_LISTA_KEY);
    }
    return gravou;
}

/**
 * Copia a escolha do Kids (chave de antes: URL + usuário) para a chave do provedor de
 * CADA playlist da lista, pela marca do servidor da própria playlist (a credencial pode
 * já ser a de outro provedor, no login). Contas diferentes do mesmo servidor se juntam:
 * o bloqueio de todas vale, a liberação é só o que todas liberaram (ver semearEscolhas).
 */
function semearKidsDoProvedor(): void {
    try {
        const dados = JSON.parse(localStorage.getItem(PLAYLISTS_KEY) || '{}') as {
            playlists?: Array<{ url?: string; username?: string }>;
        };
        const porMarca = new Map<string, string[]>();
        for (const pl of dados.playlists ?? []) {
            const e = pl?.url ? enderecoDoServidor(pl.url) : null;
            if (!e) continue;
            const marca = marcaDoEndereco(e);
            porMarca.set(marca, [...(porMarca.get(marca) ?? []), idAntigoDaLista(pl.url as string, pl.username ?? '')]);
        }
        porMarca.forEach((reservas, marca) =>
            semearEscolhas(idDoProvedor(marca), reservas));
    } catch {
        // é uma cópia de cortesia: a leitura de reserva do kidsFilter cobre o resto
    }
}

/**
 * Atribui o dado que já existe ao provedor ativo (uma gravação minúscula,
 * idempotente: nada é copiado nem apagado) e anota o provedor como o último
 * usado. Chamar no boot e ANTES de trocar de provedor, para o dado antigo
 * ficar com o provedor de onde ele veio. Devolve false se o dono não coube:
 * quem vai trocar de provedor não deve trocar, ou o dado do anterior passaria
 * a ser do novo. `de`: o provedor que ERA o ativo, quando a credencial já é a
 * do novo (login); sem ele vale o ativo.
 */
export function garantirDonoDosDados(de?: Provedor | null): boolean {
    try {
        const p = de ?? provedorAtivo();
        let dono = p;
        if (!de && !donoDosDados()) {
            // Sem dono e a credencial já aponta outro servidor que a lista (login com a TV
            // cheia): o dado que existe veio do provedor da lista, não do novo
            const daLista = provedorDaLista();
            if (daLista && p && daLista.marca !== p.marca) dono = daLista;
        }
        // O dono (menos de 80 bytes) é o que não pode faltar: grava antes do registro de uso
        const gravou = gravarDono(dono?.marca ?? null);
        registrarUso(p);
        semearKidsDoProvedor();
        return gravou;
    } catch {
        return false;
    }
}

/**
 * Depois de apagar favoritos e progresso de TODOS os perfis: sem mais dado de antes da separação
 * (nem ocultos), a marca do legado perde o sentido e a pergunta volta ao texto normal. Sobrando
 * ocultos, a marca fica só para protegê-los (o Kids segue lendo por reserva), mas a pergunta
 * já não fala de favoritos que não existem.
 */
export function aoApagarDadosDeTodosOsPerfis(): void {
    try {
        if (!legadoDosDados()) return;
        const sobrou = Array.from(marcasConhecidas().keys()).some(m => chavesComDado(m, BASES_QUE_CONTAM).length > 0);
        if (sobrou) {
            writeRaw(LEGADO_SO_OCULTOS_KEY, '1');
        } else {
            removeKey(LEGADO_KEY);
            removeKey(LEGADO_LISTA_KEY);
            removeKey(LEGADO_SO_OCULTOS_KEY);
        }
    } catch {
        // é limpeza: a marca a mais só faz a pergunta falar do legado
    }
}

/** Provedor da playlist ativa na lista: o "de antes" no login, que grava a credencial nova primeiro. */
export function provedorAnterior(): Provedor | null {
    return provedorDaLista();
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

/**
 * Chave de um conteúdo (`live-120`, `movie-7`...) dentro de um mapa do APARELHO
 * (qualidade e zoom lembrados): o id é Xtream, então o canal 120 de outro provedor
 * é outro canal. O dono do dado mantém a chave de sempre (quem tem um provedor só
 * não perde nada); os outros provedores levam a marca na frente.
 */
export function chaveDoConteudo(contentKey: string): string {
    const dono = donoDosDados();
    const marca = marcaDoProvedorAtivo();
    if (!dono || !marca || marca === dono) return contentKey;
    return `${marca}:${contentKey}`;
}

const BASES_OCULTAS = ['neostream_hidden_channels', 'neostream_hidden_categories'] as const;

/** Perfis guardados (o escopo não pode depender do profileService). */
function perfisGuardados(): Array<{ id: string; kids: boolean }> {
    try {
        const dados = JSON.parse(localStorage.getItem(PROFILES_KEY) || 'null') as
            { profiles?: Array<{ id?: unknown; isKids?: unknown }> } | null;
        return (dados?.profiles ?? [])
            .filter(p => typeof p?.id === 'string')
            .map(p => ({ id: p.id as string, kids: p.isKids === true }));
    } catch {
        return [];
    }
}

/**
 * De onde o provedor ATIVO lê os ocultos de um perfil enquanto não tem os seus, ou null quando
 * não há reserva (ele já respondeu a pergunta, é o dono, ou nada a ler). Antes da separação a
 * ocultação valia para todas as playlists, e o perfil Kids (que não vê a pergunta) não pode ver
 * de volta o que os pais esconderam:
 * - provedor que já existia na separação: lê os do dono, para qualquer perfil;
 * - qualquer outro provedor ainda sem resposta (endereço novo): só o Kids, e lê os da origem que a
 *   pergunta ofereceria, a primeira que tenha os seus.
 * Ocultar a mais é o lado seguro. A escrita segue sempre na chave do provedor ativo.
 */
function reservaDosOcultos(base: string, perfilId: string | null, ehKids: boolean): string | null {
    const marca = marcaDoProvedorAtivo();
    const dono = donoDosDados();
    if (!marca || !dono || marca === dono || lerMarcas(HERANCA_KEY).includes(marca)) return null;
    const chaveDoPerfil = (m: string) =>
        `${scopedKeyFor(base, perfilId || 'default')}${m === dono ? '' : `${SUFIXO_PROVEDOR}${m}`}`;
    if (ativoEraDoLegado()) return chaveDoPerfil(dono);
    if (!ehKids) return null;
    // A primeira origem que TEM a chave daquele perfil (o "[]" de quem mostrou de volta conta): a
    // origem que só lia por reserva (endereço que mudou duas vezes, ou conta que a criança usou um
    // pouco) não tem a sua, e parar nela devolveria à criança o que os pais ocultaram.
    for (const origem of origensDaHeranca()) {
        const chave = chaveDoPerfil(origem.marca);
        if (localStorage.getItem(chave) !== null) return chave;
    }
    return null;
}

/**
 * Chave de LEITURA dos ocultos (canais e categorias): a própria do provedor ativo e, enquanto ele
 * não tem a sua (nunca gravou nada, nem um "[]" de quem mostrou de volta o último), a reserva.
 */
export function chaveDeLeituraDosOcultos(base: string): string {
    const propria = scopedKey(base);
    try {
        if (localStorage.getItem(propria) !== null) return propria;
        const id = activeProfileId();
        const kids = !!id && perfisGuardados().some(p => p.id === id && p.kids);
        return reservaDosOcultos(base, id, kids) ?? propria;
    } catch {
        return propria;
    }
}

/**
 * O que o provedor ativo lê por reserva (perfis Kids, e todos no legado) e ainda não tem na chave
 * própria, antes de responder a pergunta: depois da resposta a reserva acaba, e sem esta cópia o
 * "Não" (ou o "Sim" de outra origem) devolveria à criança o que os pais ocultaram.
 */
function ocultosDeReservaPendentes(): Array<{ base: string; propria: string; reserva: string }> {
    const marca = marcaDoProvedorAtivo();
    const achados: Array<{ base: string; propria: string; reserva: string }> = [];
    if (!marca) return achados;
    try {
        const perfis = new Map<string, boolean>([['default', false]]);
        perfisGuardados().forEach(p => perfis.set(p.id, p.kids));
        const ativo = activeProfileId();
        if (ativo && !perfis.has(ativo)) perfis.set(ativo, false);
        for (const [id, kids] of perfis) {
            for (const base of BASES_OCULTAS) {
                const propria = `${scopedKeyFor(base, id)}${SUFIXO_PROVEDOR}${marca}`;
                const origem = reservaDosOcultos(base, id, kids);
                if (!origem || localStorage.getItem(propria) !== null) continue;
                const valor = localStorage.getItem(origem);
                if (!vazio(valor)) achados.push({ base, propria, reserva: valor as string });
            }
        }
    } catch {
        // sem leitura, sem reserva
    }
    return achados;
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
 * O que decide "este provedor tem dado seu" (para perguntar, e para escolher a
 * origem). Lembrete e selo de episódios novos copiam no "sim" mas não contam:
 * o app os grava sozinho (abrir uma ficha de série já marca o selo), e um
 * provedor só com isso não tem favorito nem progresso para trazer, nem para
 * esconder a pergunta.
 */
const BASES_QUE_CONTAM = BASES_DA_HERANCA.filter(
    base => base !== 'neostream_reminders' && base !== 'neostream_series_lastmod'
);

const vazio = (valor: string | null) => !valor || valor === '[]' || valor === '{}';

/** Chaves com conteúdo de verdade deste provedor (o dono guarda as sem marca). */
function chavesComDado(marca: string, bases: readonly string[] = BASES_DA_HERANCA, donoSupondo?: string): string[] {
    const dono = donoSupondo ?? donoDosDados();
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
function marcasConhecidas(): Map<string, { em: number; nome: string; usuario: string }> {
    const mapa = new Map<string, { em: number; nome: string; usuario: string }>();
    const uso = readJson<Record<string, { em?: number; nome?: string; usuario?: string }>>(USO_KEY, {});
    for (const [marca, v] of Object.entries(uso)) mapa.set(marca, { em: v?.em ?? 0, nome: v?.nome ?? '', usuario: v?.usuario ?? '' });
    const dono = donoDosDados();
    if (dono && !mapa.has(dono)) mapa.set(dono, { em: 0, nome: '', usuario: '' });
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const nome = localStorage.key(i);
            const marca = nome ? partesDaChave(nome).marca : null;
            if (marca && !mapa.has(marca)) mapa.set(marca, { em: 0, nome: '', usuario: '' });
        }
    } catch {
        // fica com o que já achou
    }
    return mapa;
}

/** `legado`: o dado dessa origem é de ANTES da separação por provedor e era compartilhado com as outras playlists */
export interface OrigemDaHeranca { marca: string; nome: string; legado: boolean }

/**
 * De onde pode vir a herança: todo outro provedor com dado seu. Primeiro o da
 * mesma conta (mesmo usuário: é o painel que só mudou de endereço), depois o
 * usado mais recentemente.
 */
export function origensDaHeranca(): OrigemDaHeranca[] {
    const ativo = provedorAtivo();
    if (!ativo) return [];
    const mesmaConta = (v: { usuario: string }) => (ativo.usuario && v.usuario === ativo.usuario ? 1 : 0);
    const legado = legadoDosDados();
    // O provedor que já existia na separação: a origem do legado vem primeiro
    const doLegado = (marca: string) => (ativoEraDoLegado() && marca === legado ? 1 : 0);
    return Array.from(marcasConhecidas())
        .filter(([marca]) => marca !== ativo.marca && chavesComDado(marca, BASES_QUE_CONTAM).length > 0)
        .sort((x, y) => doLegado(y[0]) - doLegado(x[0]) || mesmaConta(y[1]) - mesmaConta(x[1]) || y[1].em - x[1].em)
        .map(([marca, v]) => ({ marca, nome: v.nome, legado: marca === legado }));
}

/** A origem que a pergunta oferece primeiro. */
export function origemDaHeranca(): OrigemDaHeranca | null {
    return origensDaHeranca()[0] ?? null;
}

const PENDENTE_KEY = 'neostream_heranca_pendente';

function lerMarcas(chave: string): string[] {
    try {
        const lista: unknown = JSON.parse(localStorage.getItem(chave) || '[]');
        return Array.isArray(lista) ? lista.filter((m): m is string => typeof m === 'string') : [];
    } catch {
        return [];
    }
}

function anexarMarca(chave: string, marca: string): void {
    const lista = lerMarcas(chave);
    if (lista.includes(marca)) return;
    // sem espaço: pergunta de novo na próxima abertura, sem dano
    writeJson(chave, [...lista, marca]);
}

/**
 * Provedor ativo com dado de outro e sem dado seu: vale perguntar. Pergunta
 * até a pessoa responder Sim ou Não: depois de um Voltar ("decide depois") o
 * provedor segue pendente mesmo que ela já tenha assistido algo nele.
 */
export function devoOferecerHeranca(): boolean {
    const marca = marcaDoProvedorAtivo();
    if (!marca || !donoDosDados() || lerMarcas(HERANCA_KEY).includes(marca)) return false;
    if (origensDaHeranca().length === 0) return false;
    if (lerMarcas(PENDENTE_KEY).includes(marca)) return true;
    return chavesComDado(marca, BASES_QUE_CONTAM).length === 0;
}

/** O provedor ativo já tem favoritos, listas, progresso ou ocultos seus (a pergunta só diz "nada seu" quando não). */
export function provedorAtivoTemDado(): boolean {
    const marca = marcaDoProvedorAtivo();
    return !!marca && chavesComDado(marca, BASES_QUE_CONTAM).length > 0;
}

/** "Decide depois" (Voltar, Assistir agora): segue perguntando mesmo depois de o provedor ganhar dado. */
export function adiarHeranca(): void {
    const marca = marcaDoProvedorAtivo();
    if (marca && !lerMarcas(HERANCA_KEY).includes(marca)) anexarMarca(PENDENTE_KEY, marca);
}

/**
 * Responde "não": não pergunta mais para este provedor (as Configurações reabrem). Os ocultos que
 * ele lia por reserva (os do Kids) passam para a chave dele: o "Não" não mostra de volta à criança
 * o que os pais esconderam; o adulto mostra de volta com o PIN. Sem espaço para isso, não marca
 * como respondida (pergunta de novo) e devolve false.
 */
export function recusarHeranca(): boolean {
    const marca = marcaDoProvedorAtivo();
    if (!marca) return true;
    const copiadas: string[] = [];
    const desfazerCopias = () => copiadas.forEach(removeKey);
    for (const { propria, reserva } of ocultosDeReservaPendentes()) {
        if (!writeRaw(propria, reserva).ok) {
            desfazerCopias();
            return false;
        }
        copiadas.push(propria);
    }
    const kidsAntes = localStorage.getItem(KIDS_KEY);
    if (!gravarBloqueiosDaReserva(bloqueiosPendentesDeTodos(), marca)) {
        desfazerCopias();
        if (kidsAntes === null) removeKey(KIDS_KEY);
        else writeRaw(KIDS_KEY, kidsAntes);
        return false;
    }
    anexarMarca(HERANCA_KEY, marca);
    return true;
}

/** Identidade do item guardado: o mesmo favorito tem addedAt diferente a cada vez que é favoritado */
function chaveDoItem(x: unknown): string {
    const i = x as { id?: unknown; type?: unknown } | null;
    return i && typeof i === 'object' && i.id !== undefined ? `${String(i.type ?? '')}|${String(i.id)}` : JSON.stringify(x);
}

function somarPorIdentidade(d: unknown[], o: unknown[], teto = Infinity): unknown[] {
    const tem = new Set(d.map(chaveDoItem));
    const novos: unknown[] = [];
    for (const x of o) {
        const k = chaveDoItem(x);
        if (!tem.has(k)) { tem.add(k); novos.push(x); }
    }
    return [...d, ...novos].slice(0, teto);
}

const atualizadoEm = (v: unknown) => (v && typeof v === 'object' ? Number((v as { updatedAt?: unknown }).updatedAt) || 0 : 0);

/**
 * Junta o dado do provedor de origem ao que o ativo já tem, sem perder nada
 * do ativo. Listas somam o que falta pela identidade do item (id e tipo; o
 * `addedAt` muda a cada favoritar), as listas nomeadas se unem pelo id da lista
 * e os mapas de progresso ficam com o registro mais novo de cada id.
 */
function juntar(base: string, destino: string, origem: string, relatorio?: { listasDeFora: number }): string {
    try {
        const d: unknown = JSON.parse(destino);
        const o: unknown = JSON.parse(origem);
        if (Array.isArray(d) && Array.isArray(o)) {
            if (base === 'neostream_lists') {
                const porId = new Map<string, Record<string, unknown>>();
                for (const l of d as Array<Record<string, unknown>>) porId.set(String(l?.id), { ...l });
                const novas: Array<Record<string, unknown>> = [];
                for (const l of o as Array<Record<string, unknown>>) {
                    const igual = porId.get(String(l?.id));
                    if (igual) {
                        igual.itens = somarPorIdentidade(
                            Array.isArray(igual.itens) ? igual.itens : [], Array.isArray(l?.itens) ? l.itens : [], MAX_ITENS_POR_LISTA
                        );
                    } else {
                        novas.push({ ...l, itens: Array.isArray(l?.itens) ? l.itens.slice(0, MAX_ITENS_POR_LISTA) : [] });
                    }
                }
                const listas = (d as Array<Record<string, unknown>>).map(l => porId.get(String(l?.id)) as Record<string, unknown>);
                // Duas listas com o mesmo nome e ids diferentes (a pessoa criou "Clássicos" nos dois
                // provedores): a que vem da origem ganha "Clássicos 2", como na criação
                const nomes = listas.map(l => String(l?.nome ?? ''));
                const nomeadas = novas.map(l => {
                    const nome = nomeDisponivel(String(l?.nome ?? ''), nomes);
                    nomes.push(nome);
                    return { ...l, nome };
                });
                const todas = [...listas, ...nomeadas];
                if (relatorio) relatorio.listasDeFora += Math.max(0, todas.length - MAX_LISTAS);
                return JSON.stringify(todas.slice(0, MAX_LISTAS));
            }
            // Ocultos e ordem são valores simples: a identidade é o próprio valor
            const simples = base !== 'neostream_favorites' && base !== 'neostream_watch_later' && base !== 'neostream_reminders';
            if (simples) {
                const tem = new Set(d.map(x => JSON.stringify(x)));
                return JSON.stringify([...d, ...o.filter(x => !tem.has(JSON.stringify(x)))]);
            }
            return JSON.stringify(somarPorIdentidade(d, o));
        }
        if (d && o && typeof d === 'object' && typeof o === 'object' && !Array.isArray(d) && !Array.isArray(o)) {
            const mapa: Record<string, unknown> = { ...(o as Record<string, unknown>) };
            for (const [id, v] of Object.entries(d as Record<string, unknown>)) {
                // O registro mais novo vence (o ativo, quando empata)
                if (!(id in mapa) || atualizadoEm(v) >= atualizadoEm(mapa[id])) mapa[id] = v;
            }
            return JSON.stringify(mapa);
        }
    } catch {
        // conteúdo estranho: fica o do ativo
    }
    return destino;
}

export interface ResultadoDaHeranca {
    ok: boolean;
    /** Listas nomeadas da origem que não couberam no teto de listas (continuam no provedor de origem) */
    listasDeFora: number;
}

/**
 * Responde "sim": COPIA (nunca move) o dado do provedor de origem para o ativo,
 * de todos os perfis, juntando ao que o ativo já tem. O que o adulto bloqueou no
 * Kids vem junto (o bloqueio vence). Sem espaço, desfaz o que copiou nesta
 * chamada, devolve ok=false e não marca como respondida.
 */
export function aceitarHerancaComResumo(marcaDaOrigem?: string): ResultadoDaHeranca {
    const falhou: ResultadoDaHeranca = { ok: false, listasDeFora: 0 };
    const atual = marcaDoProvedorAtivo();
    const origem = marcaDaOrigem
        ? origensDaHeranca().find(o => o.marca === marcaDaOrigem) ?? null
        : origemDaHeranca();
    if (!atual || !origem) return falhou;
    const sufixo = atual === donoDosDados() ? '' : `${SUFIXO_PROVEDOR}${atual}`;
    // Calculado ANTES de copiar: depois, a chave própria já teria dado e a reserva sumiria do cálculo
    const reservas = ocultosDeReservaPendentes();
    const bloqueiosKids = bloqueiosPendentesDeTodos();
    const relatorio = { listasDeFora: 0 };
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
            const doOrigem = localStorage.getItem(nome) as string;
            const novo = vazio(antes) ? doOrigem : juntar(p.base, antes as string, doOrigem, relatorio);
            if (novo === antes) continue;
            if (!writeRaw(destino, novo).ok) {
                desfazer();
                return falhou;
            }
            feitas.push({ chave: destino, antes });
        } catch {
            desfazer();
            return falhou;
        }
    }
    // Origem do tempo em que a ocultação valia para todas as playlists e que ainda não respondeu a
    // pergunta: ela mostrava os ocultos do dono por reserva (sem chave própria). A cópia leva isso.
    const origemLia = origem.marca !== donoDosDados() && !ativoEraDoLegado() && !lerMarcas(HERANCA_KEY).includes(origem.marca)
        && !!legadoDosDados() && lerMarcas(LEGADO_LISTA_KEY).includes(origem.marca);
    const doDono: Array<{ base: string; propria: string; reserva: string }> = [];
    if (origemLia) {
        try {
            const perfis = new Set<string>(['default', ...perfisGuardados().map(p => p.id)]);
            const ativo = activeProfileId();
            if (ativo) perfis.add(ativo);
            for (const id of perfis) {
                for (const base of BASES_OCULTAS) {
                    const daOrigem = `${scopedKeyFor(base, id)}${SUFIXO_PROVEDOR}${origem.marca}`;
                    const propria = `${scopedKeyFor(base, id)}${sufixo}`;
                    const valor = localStorage.getItem(scopedKeyFor(base, id));
                    if (localStorage.getItem(daOrigem) === null && !vazio(valor)) {
                        doDono.push({ base, propria, reserva: valor as string });
                    }
                }
            }
        } catch {
            // sem leitura, sem reserva
        }
    }
    // Quem lia os ocultos por reserva (Kids) e trouxe de OUTRA origem não perde os da reserva
    for (const { base, propria, reserva } of [...reservas, ...doDono]) {
        try {
            const antes = localStorage.getItem(propria);
            const novo = vazio(antes) ? reserva : juntar(base, antes as string, reserva);
            if (novo === antes) continue;
            if (!writeRaw(propria, novo).ok) throw new Error('sem espaço');
            feitas.push({ chave: propria, antes });
        } catch {
            desfazer();
            return falhou;
        }
    }
    // O que o adulto liberou e bloqueou no Kids é por provedor: sem isto a categoria
    // bloqueada voltaria a aparecer para a criança no endereço novo
    const kidsAntes = localStorage.getItem(KIDS_KEY);
    if (!mesclarKidsDaOrigem(origem.marca, atual, ativoEraDoLegado() && lerMarcas(LEGADO_LISTA_KEY).includes(origem.marca))
        || !gravarBloqueiosDaReserva(bloqueiosKids, atual)) {
        desfazer();
        if (kidsAntes === null) removeKey(KIDS_KEY);
        else writeRaw(KIDS_KEY, kidsAntes);
        return falhou;
    }
    anexarMarca(HERANCA_KEY, atual);
    return { ok: true, listasDeFora: relatorio.listasDeFora };
}

export function aceitarHeranca(marcaDaOrigem?: string): boolean {
    return aceitarHerancaComResumo(marcaDaOrigem).ok;
}

const KIDS_KEY = 'neostream_kids_categorias';

/** As chaves de ANTES (URL + usuário) das playlists que ainda existem neste servidor. */
function idsAntigosDaMarca(marca: string): string[] {
    const ids: string[] = [];
    try {
        const dados = JSON.parse(localStorage.getItem(PLAYLISTS_KEY) || '{}') as {
            playlists?: Array<{ url?: string; username?: string }>;
        };
        for (const p of dados.playlists ?? []) {
            const e = p?.url ? enderecoDoServidor(p.url) : null;
            if (e && marcaDoEndereco(e) === marca) ids.push(idAntigoDaLista(p.url as string, p.username ?? ''));
        }
    } catch {
        // fica só com a chave do provedor
    }
    return ids;
}

/**
 * O Kids do provedor de origem: a chave nova e, só para o perfil que não a tem, a de antes
 * (URL + usuário) das playlists que ainda existem. Origem de antes da separação para um
 * provedor que já existia: a escolha do Kids já era separada por playlist, então só os
 * bloqueios vêm (a criança não ganha no provedor de cá o que o adulto liberou lá).
 */
function mesclarKidsDaOrigem(marcaOrigem: string, marcaAtual: string, soBloqueios: boolean): boolean {
    const reservasDe = idsAntigosDaMarca;
    return mesclarEscolhas(
        idDoProvedor(marcaAtual), idDoProvedor(marcaOrigem), reservasDe(marcaOrigem), reservasDe(marcaAtual)[0], soBloqueios
    );
}


/** Esta marca já respondeu a pergunta da herança? */
function herancaRespondida(marca: string): boolean {
    return lerMarcas(HERANCA_KEY).includes(marca);
}

/**
 * Bloqueios do Kids que o provedor ativo lê da origem enquanto não tem escolha sua nem respondeu
 * a pergunta (endereço novo). Só BLOQUEIOS, nunca liberações: ocultar a mais é o lado seguro. Vale
 * a primeira origem que tem escolha para o perfil, como na reserva dos ocultos.
 */
function bloqueiosDaOrigemPorPerfil(perfilId: string): string[] {
    const marca = marcaDoProvedorAtivo();
    const dono = donoDosDados();
    if (!marca || !dono || marca === dono || herancaRespondida(marca) || ativoEraDoLegado()) return [];
    const porLista = lerTabelaKids()[perfilId];
    if (!porLista) return [];
    const propria = [idDoProvedor(marca), ...idsAntigosDaMarca(marca)];
    if (propria.some(id => porLista[id])) return [];
    for (const origem of origensDaHeranca()) {
        const achadas = [idDoProvedor(origem.marca), ...idsAntigosDaMarca(origem.marca)]
            .map(id => porLista[id]).filter((e): e is NonNullable<typeof e> => !!e);
        if (achadas.length > 0) return Array.from(new Set(achadas.flatMap(e => e.bloqueadas)));
    }
    return [];
}

export function bloqueiosKidsDaReserva(perfilId: string): string[] {
    try {
        return bloqueiosDaOrigemPorPerfil(perfilId);
    } catch {
        return [];
    }
}

/**
 * Grava na chave do provedor ativo os bloqueios que ele lia da origem (antes de a pergunta ser
 * respondida): depois da resposta a reserva acaba, e sem isto o "Não" devolveria à criança a
 * categoria que o adulto bloqueou. `previstos` foi calculado ANTES de qualquer cópia.
 */
function gravarBloqueiosDaReserva(previstos: Array<{ perfil: string; bloqueios: string[] }>, marca: string): boolean {
    if (previstos.length === 0) return true;
    const tabela = lerTabelaKids();
    const lista = idDoProvedor(marca);
    for (const { perfil, bloqueios } of previstos) {
        const atual = tabela[perfil]?.[lista] ?? { liberadas: [], bloqueadas: [] };
        const bloqueadas = Array.from(new Set([...atual.bloqueadas, ...bloqueios]));
        tabela[perfil] = { ...tabela[perfil], [lista]: { liberadas: atual.liberadas.filter(c => !bloqueadas.includes(c)), bloqueadas } };
    }
    return gravarTabelaKids(tabela);
}

function bloqueiosPendentesDeTodos(): Array<{ perfil: string; bloqueios: string[] }> {
    return Object.keys(lerTabelaKids())
        .map(perfil => ({ perfil, bloqueios: bloqueiosDaOrigemPorPerfil(perfil) }))
        .filter(x => x.bloqueios.length > 0);
}
