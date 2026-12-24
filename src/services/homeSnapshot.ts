// Retrato PRONTO da Home (as fileiras já montadas, não o catálogo).
//
// A Home esperava baixar canais, filmes e séries inteiros antes de mostrar as
// fileiras, toda vez que o app abre — e as outras telas já abrem com a lista
// guardada. Guardar o catálogo para a Home custaria megabytes; guardar o que
// ela desenha são umas dezenas de KB: contadores e cerca de 90 cards podados.
//
// O nome começa com o prefixo do catálogo guardado: o reset, a poda por quota
// e a limpeza de playlist antiga (por sufixo) já o levam junto, de todos os perfis.

import { readJson, removeKey } from './safeStorage';
import { scopedKey } from './profileScope';
import { playlistService } from './playlistService';
import { HOME_SNAPSHOT_BASE } from './storageKeys';
import type { VODStream, Series } from '../types';

const BASE_KEY = HOME_SNAPSHOT_BASE;
// O mesmo prazo do catálogo guardado
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
// 2: 'kids' deixou de ser sim/não e virou a assinatura do filtro (retrato antigo é descartado)
const VERSAO = 2;

type Item = VODStream | Series;

export interface HomeSnapshot {
    v: number;
    at: number;
    /** kidsFilter.assinatura() de quando foi gravado ('' no adulto). O retrato não pode abrir num perfil que virou Kids, nem depois que o adulto bloqueou uma categoria: sem as categorias não dá para filtrar de novo */
    kids: string;
    /** Seções ligadas quando foi gravado (desligar Filmes e Séries invalida) */
    tv: boolean;
    vod: boolean;
    counts: { live: number; vod: number; series: number };
    recentMovies: VODStream[];
    recentSeries: Series[];
    recommendations: Item[];
    seedRow: { nome: string; itens: Item[] } | null;
    topItems: Item[];
    newEpisodesList: Series[];
}

function key(): string {
    // Perfil ANTES da playlist: o nome termina no id da playlist, e a limpeza
    // de playlist (por sufixo) leva o retrato de todos os perfis junto
    return `${scopedKey(BASE_KEY)}_${playlistService.getActiveId() || 'default'}`;
}

/** Só o que o card e a navegação usam; sinopse e elenco vêm do fetch real. */
function podar<T extends Item>(item: T): T {
    if ('stream_id' in item) {
        return {
            num: item.num, name: item.name, stream_id: item.stream_id, stream_icon: item.stream_icon,
            cover: item.cover, category_id: item.category_id, rating: item.rating,
            rating_5based: item.rating_5based, added: item.added,
            container_extension: item.container_extension, release_date: item.release_date,
        } as unknown as T;
    }
    return {
        num: item.num, name: item.name, series_id: item.series_id, cover: item.cover,
        category_id: item.category_id, rating: item.rating, rating_5based: item.rating_5based,
        last_modified: item.last_modified, release_date: item.release_date,
    } as unknown as T;
}

export const homeSnapshot = {
    /**
     * A chave do perfil/playlist de AGORA. Quem carrega em segundo plano guarda
     * esta chave na montagem e grava nela: a troca de perfil não recarrega o
     * app, e a carga da Home antiga não pode cair no perfil novo.
     */
    chave: key,

    read(kidsAssinatura: string, tv: boolean, vod: boolean): HomeSnapshot | null {
        const s = readJson<HomeSnapshot | null>(key(), null);
        if (!s || s.v !== VERSAO || !Array.isArray(s.recentMovies)) return null;
        if (Date.now() - s.at > MAX_AGE_MS) return null;
        if (s.kids !== kidsAssinatura || s.tv !== tv || s.vod !== vod) return null;
        return s;
    },

    /** Só chamar com as listas COMPLETAS e já passadas pelo filtro Kids. */
    write(s: Omit<HomeSnapshot, 'v' | 'at'>, chave: string = key()): void {
        const dados: HomeSnapshot = {
            ...s,
            v: VERSAO,
            at: Date.now(),
            recentMovies: s.recentMovies.map(podar),
            recentSeries: s.recentSeries.map(podar),
            recommendations: s.recommendations.map(podar),
            seedRow: s.seedRow && { nome: s.seedRow.nome, itens: s.seedRow.itens.map(podar) },
            topItems: s.topItems.map(podar),
            newEpisodesList: s.newEpisodesList.map(podar),
        };
        // Direto no localStorage, sem o writeJson: sem espaço ele apagaria TODOS
        // os caches (inclusive a TV ao vivo) para guardar um retrato opcional.
        // Não coube: fica sem retrato e a Home abre como antes
        try {
            localStorage.setItem(chave, JSON.stringify(dados));
        } catch {
            removeKey(chave);
        }
    },

    clear(): void {
        removeKey(key());
    },
};
