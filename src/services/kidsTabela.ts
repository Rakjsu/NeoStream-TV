// Tabela do que o adulto liberou ou bloqueou no Kids: perfil -> lista -> escolhas.
//
// Folha de propósito (só o safeStorage): o parentalService, o kidsFilter e o
// profileScope precisam dela e não podem depender um do outro.
//
// A "lista" é a chave do provedor (`prov-<marca>`, ver kidsFilter.listaAtivaId).
// Antes, ela saía da URL + usuário (`lista-<hash>`): essas entradas continuam
// valendo como reserva, para quem já tinha escolhido, e são copiadas para a
// chave nova (semear) enquanto a playlist ainda existe.

import { writeRaw } from './safeStorage';
import { normalizarUrlDoServidor } from './api';

const KIDS_CATS_KEY = 'neostream_kids_categorias';

/**
 * A escolha do adulto para as categorias de UM perfil Kids em UMA lista.
 * As chaves são o nome normalizado da categoria, não o id: o id muda de
 * provedor para provedor (e de lista para lista), o nome é o que o adulto vê.
 */
export interface EscolhasKids {
    liberadas: string[];
    bloqueadas: string[];
}

export type TabelaKids = Record<string, Record<string, EscolhasKids>>;

function listaDeTexto(valor: unknown): string[] {
    return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : [];
}

export function lerTabelaKids(): TabelaKids {
    try {
        const bruto: unknown = JSON.parse(localStorage.getItem(KIDS_CATS_KEY) || '{}');
        const tabela: TabelaKids = {};
        if (!bruto || typeof bruto !== 'object') return tabela;
        for (const [perfil, listas] of Object.entries(bruto as Record<string, unknown>)) {
            if (!listas || typeof listas !== 'object') continue;
            tabela[perfil] = {};
            for (const [lista, escolhas] of Object.entries(listas as Record<string, unknown>)) {
                const e = (escolhas || {}) as Record<string, unknown>;
                tabela[perfil][lista] = { liberadas: listaDeTexto(e.liberadas), bloqueadas: listaDeTexto(e.bloqueadas) };
            }
        }
        return tabela;
    } catch {
        return {};
    }
}

export function gravarTabelaKids(tabela: TabelaKids): boolean {
    return writeRaw(KIDS_CATS_KEY, JSON.stringify(tabela)).ok;
}

/**
 * A chave de ANTES: URL + usuário (sem a senha, e sem gravar o usuário em claro).
 * Fica só para ler o que o adulto já tinha escolhido; a chave de hoje é a do provedor.
 */
export function idAntigoDaLista(url: string, username: string): string {
    let limpa = url;
    try { limpa = normalizarUrlDoServidor(url); } catch { /* fica a URL como veio */ }
    const texto = `${limpa}|${username}`;
    let h = 5381;
    for (let i = 0; i < texto.length; i++) h = ((h * 33) ^ texto.charCodeAt(i)) >>> 0;
    return `lista-${h.toString(36)}`;
}

/** Chave da lista de um provedor (a marca vem do profileScope). */
export const idDoProvedor = (marca: string): string => `prov-${marca}`;

/** Escolhas da lista; sem entrada nela, as da reserva (a chave antiga da mesma lista). */
export function escolhasDaLista(tabela: TabelaKids, perfilId: string, listaId: string, reserva?: string): EscolhasKids {
    const porLista = tabela[perfilId];
    return porLista?.[listaId] ?? (reserva ? porLista?.[reserva] : undefined) ?? { liberadas: [], bloqueadas: [] };
}

/** Soma escolhas; o bloqueio vence em qualquer conflito. */
function somarEscolhas(partes: readonly EscolhasKids[], soBloqueios = false): EscolhasKids {
    const bloqueadas = new Set<string>();
    const liberadas = new Set<string>();
    for (const e of partes) {
        e.bloqueadas.forEach(c => bloqueadas.add(c));
        if (!soBloqueios) e.liberadas.forEach(c => liberadas.add(c));
    }
    bloqueadas.forEach(c => liberadas.delete(c));
    return { liberadas: Array.from(liberadas), bloqueadas: Array.from(bloqueadas) };
}

/**
 * Copia a escolha antiga para a chave nova, de todos os perfis que ainda não
 * têm a nova. Com várias reservas (contas diferentes no mesmo servidor) os
 * bloqueios de todas valem; a LIBERAÇÃO vem só da conta em uso (`reservaAtiva`)
 * e, sem ela, só do que todas liberaram: a conta que nunca liberou nada não
 * passa a ver a categoria que só a outra tinha liberado. Devolve true se gravou
 * (ou se nada havia a fazer).
 */
export function semearEscolhas(listaId: string, reservas: readonly string[], reservaAtiva?: string): boolean {
    const tabela = lerTabelaKids();
    let mudou = false;
    for (const porLista of Object.values(tabela)) {
        if (porLista[listaId]) continue;
        const antigas = reservas.map(r => porLista[r]).filter((e): e is EscolhasKids => !!e);
        if (antigas.length === 0) continue;
        const soma = somarEscolhas(antigas);
        if (reservas.length > 1) {
            const vazia: EscolhasKids = { liberadas: [], bloqueadas: [] };
            const liberacao = reservaAtiva && reservas.includes(reservaAtiva)
                ? (porLista[reservaAtiva] ?? vazia).liberadas
                : soma.liberadas.filter(c => reservas.every(r => (porLista[r] ?? vazia).liberadas.includes(c)));
            soma.liberadas = liberacao.filter(c => !soma.bloqueadas.includes(c));
        }
        porLista[listaId] = soma;
        mudou = true;
    }
    return mudou ? gravarTabelaKids(tabela) : true;
}

/**
 * Junta o que o adulto escolheu na lista de origem ao que já vale no destino,
 * por perfil. O bloqueio vence em qualquer conflito: trazer não pode liberar para a
 * criança o que alguém bloqueou, de nenhum dos lados. As chaves antigas da origem
 * (`reservasDaOrigem`) só valem para o perfil que não tem a chave nova: a nova é
 * a verdade, e a antiga guarda liberações que o adulto já pode ter retirado.
 * `soBloqueios`: traz só o que a origem bloqueou (nunca libera nada no destino).
 */
export function mesclarEscolhas(
    destino: string, origem: string, reservasDaOrigem: readonly string[],
    reservaDoDestino?: string, soBloqueios = false
): boolean {
    const tabela = lerTabelaKids();
    let mudou = false;
    for (const [perfilId, porLista] of Object.entries(tabela)) {
        const vindas = porLista[origem]
            ? [porLista[origem]]
            : reservasDaOrigem.map(o => porLista[o]).filter((e): e is EscolhasKids => !!e);
        if (vindas.length === 0) continue;
        const atual = escolhasDaLista(tabela, perfilId, destino, reservaDoDestino);
        const somadas = somarEscolhas(vindas, soBloqueios);
        porLista[destino] = somarEscolhas([atual, somadas]);
        mudou = true;
    }
    return mudou ? gravarTabelaKids(tabela) : true;
}
