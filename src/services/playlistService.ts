// Multi-playlist (Fase 4b): várias credenciais Xtream em localStorage,
// com uma ativa espelhada em storage.credentials (compat com App/api).
// No desktop isso vive no main do Electron; aqui é CRUD web puro.

import { storage } from './storage';
import { normalizarUrlDoServidor } from './api';
import { garantirDonoDosDados, garantirDonoDe, provedorAnterior, limparCanalDeTodosOsPerfis, temDonoGravado } from './profileScope';
import { removeKey, writeJson } from './safeStorage';
import type { Credentials } from '../types';

const KEY = 'neostream_playlists';

export interface PlaylistEntry extends Credentials {
    id: string;
    alias: string;
    addedAt: number;
    includeTV?: boolean;
    includeVOD?: boolean;
}

interface PlaylistsData {
    playlists: PlaylistEntry[];
    activeId: string | null;
}

function read(): PlaylistsData {
    try {
        const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
        // Entrada sem id ou sem url não dá pra ativar, remover nem comparar —
        // só sobra pra derrubar quem percorre a lista. Numa TV a gravação
        // interrompida é rotina (o aparelho é desligado na tomada), e a
        // migração da credencial única também já passou por aqui. Mesmo
        // cuidado defensivo do reminderService.
        const lista: unknown = parsed.playlists;
        const playlists = Array.isArray(lista)
            ? (lista as PlaylistEntry[]).filter(p => !!p && !!p.id && !!p.url)
            : [];
        return { playlists, activeId: parsed.activeId || null };
    } catch {
        return { playlists: [], activeId: null };
    }
}

/**
 * URL de comparação do lado GUARDADO — devolve null em vez de lançar.
 *
 * `normalizarUrlDoServidor` lança `Invalid URL` em string vazia ou truncada, e
 * ela era chamada para CADA entrada guardada dentro do predicado de um
 * `.find`. Uma única entrada estragada fazia o `registerFromLogin` inteiro
 * estourar: o Login mapeia `Invalid URL` para "URL do servidor inválida", ou
 * seja, a pessoa digitava tudo certo, a credencial JÁ tinha sido salva, e a
 * tela acusava a URL dela. No D-pad isso é digitar de novo, letra por letra,
 * sem chance de acertar. Entrada que não normaliza simplesmente não casa: o
 * login segue e cria a entrada nova.
 */
function urlComparavel(url: string): string | null {
    try {
        return normalizarUrlDoServidor(url);
    } catch {
        return null;
    }
}

/**
 * Grava pelo safeStorage (poda os caches se a quota estourar) e diz se coube.
 * Antes o catch era mudo: a playlist "trocava" ou "saía da lista" só na tela.
 */
function write(data: PlaylistsData): boolean {
    return writeJson(KEY, data).ok;
}

function aliasFromUrl(url: string): string {
    try {
        return new URL(url).hostname;
    } catch {
        return url.slice(0, 30) || 'Playlist';
    }
}

function generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

/**
 * Apaga o que ficou amarrado a uma playlist: o catálogo em cache e o offset de
 * EPG levam o id dela no nome da chave. Sem isto, cada provedor testado e
 * removido deixava centenas de KB congelados numa quota de ~5 MB.
 */
function limparOrfaos(id: string): void {
    try {
        const orfas: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const nome = localStorage.key(i);
            if (nome && nome.endsWith(`_${id}`)) orfas.push(nome);
        }
        orfas.forEach(removeKey);
    } catch {
        // sem drama: é limpeza, não corretude
    }
}

export const playlistService = {
    /**
     * Apaga TODAS as playlists (usado no "Sair"). Sem isto, sair da conta
     * deixava usuário e senha legíveis em texto claro no aparelho, e bastava
     * abrir as Configurações pra reativar a conta do dono anterior.
     */
    clearAll(): void {
        try {
            // Limpa os órfãos de TODAS as entradas, inclusive a ativa: o
            // `remove()` recusa a ativa de propósito (não dá pra ficar sem
            // playlist em uso), e era justamente ela que deixava o catálogo em
            // cache — até 1,5 MB — preso no aparelho depois do logout.
            for (const entry of this.list()) limparOrfaos(entry.id);
            localStorage.removeItem(KEY);
        } catch {
            // segue: o clearCredentials do storage já foi feito
        }
    },

    /** Migra a credencial única antiga pra lista (idempotente). */
    migrate(): void {
        const data = read();
        if (data.playlists.length > 0) return;
        const credentials = storage.getCredentials();
        if (!credentials) return;
        const entry: PlaylistEntry = {
            id: generateId(),
            alias: aliasFromUrl(credentials.url),
            ...credentials,
            addedAt: Date.now(),
        };
        write({ playlists: [entry], activeId: entry.id });
    },

    list(): PlaylistEntry[] {
        return read().playlists;
    },

    getActiveId(): string | null {
        return read().activeId;
    },

    /** Registra (ou reaproveita) a playlist do login e a torna ativa. */
    registerFromLogin(credentials: Credentials): void {
        // O dado de hoje fica com o provedor de hoje, antes de o ativo mudar. O
        // Login já gravou a credencial NOVA: o "de antes" é o da lista.
        const anterior = provedorAnterior();
        // Sem dono nem provedor de antes (saiu da conta e entrou em outro): o último canal e o
        // zap que sobraram eram de quem saiu
        if (!anterior && !temDonoGravado()) limparCanalDeTodosOsPerfis();
        garantirDonoDosDados(anterior);
        const data = read();
        // Compara pela URL NORMALIZADA dos dois lados: entradas antigas
        // guardaram o link m3u inteiro (com usuário e senha na query) e agora
        // gravamos a versão limpa — casar por igualdade exata criaria uma
        // segunda entrada do mesmo provedor a cada login.
        const alvo = normalizarUrlDoServidor(credentials.url);
        const existing = data.playlists.find(
            p => urlComparavel(p.url) === alvo && p.username === credentials.username
        );
        // Flags do Login (o app esconde TV/VOD por playlist)
        const includeTV = localStorage.getItem('includeTV') !== 'false';
        const includeVOD = localStorage.getItem('includeVOD') !== 'false';
        if (existing) {
            existing.url = alvo; // migra a entrada antiga pra URL limpa
            existing.password = credentials.password;
            existing.includeTV = includeTV;
            existing.includeVOD = includeVOD;
            data.activeId = existing.id;
        } else {
            const entry: PlaylistEntry = {
                id: generateId(),
                alias: aliasFromUrl(credentials.url),
                ...credentials,
                addedAt: Date.now(),
                includeTV,
                includeVOD,
            };
            data.playlists.push(entry);
            data.activeId = entry.id;
        }
        // Sem espaço nem depois da poda, a credencial ativa segue no espelho
        // do storage.credentials (gravado antes pelo Login): o app funciona,
        // só a lista de playlists fica sem a entrada
        write(data);
        // Sem espaço para o dono lá em cima, tenta de novo com a marca de ANTES
        // da troca (o write acima já podou o que era descartável). Sem
        // anterior é o primeiro login: o dado que vier é deste provedor.
        if (!garantirDonoDe(anterior?.marca ?? null)) return;
        garantirDonoDosDados();
    },

    /** Ativa outra playlist e espelha na credencial única (o caller recarrega). */
    setActive(id: string): boolean {
        const data = read();
        const entry = data.playlists.find(p => p.id === id);
        if (!entry) return false;
        // Sem o dono gravado a troca mostraria no provedor novo o dado do atual
        if (!garantirDonoDosDados()) return false;
        data.activeId = id;
        // Sem gravar a lista, NÃO troca a credencial: a lista e o espelho
        // apontariam para provedores diferentes depois do reload
        if (!write(data)) return false;
        storage.saveCredentials({ url: entry.url, username: entry.username, password: entry.password });
        // O provedor novo também conta como "usado agora" (é de onde a herança escolhe a origem)
        garantirDonoDosDados();
        // Flags de TV/VOD acompanham a playlist
        try {
            localStorage.setItem('includeTV', String(entry.includeTV !== false));
            localStorage.setItem('includeVOD', String(entry.includeVOD !== false));
            // Último canal e histórico de zap não são mais apagados aqui: ids
            // não valem entre provedores, então cada provedor tem os seus
            // (profileScope) e voltar para o A reencontra o que era dele.
        } catch {
            // quota — as flags ficam como estavam
        }
        return true;
    },

    /**
     * Grava as flags de TV/VOD na playlist ATIVA. As Configurações mudam as
     * seções do menu depois do login; sem espelhar aqui, o `setActive` acima
     * reaplicava as flags antigas da entrada ao voltar de outro provedor.
     */
    setActiveSections(includeTV: boolean, includeVOD: boolean): void {
        const data = read();
        const entry = data.playlists.find(p => p.id === data.activeId);
        if (!entry) return;
        entry.includeTV = includeTV;
        entry.includeVOD = includeVOD;
        write(data);
    },

    /** Remove uma playlist (a ativa não pode ser removida). */
    remove(id: string): boolean {
        const data = read();
        if (data.activeId === id) return false;
        const index = data.playlists.findIndex(p => p.id === id);
        if (index === -1) return false;
        data.playlists.splice(index, 1);
        // A playlist continua na lista gravada: o catálogo dela fica também
        if (!write(data)) return false;
        limparOrfaos(id);
        return true;
    },
};
