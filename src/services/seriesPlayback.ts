// Fila de episódios de uma série — resolve get_series_info UMA vez e navega
// por índice (próximo/anterior episódio, auto-play no fim). Compartilhado por
// Series, MyList, Favorites e Home (continuar assistindo).

import { api } from './api';
import { newEpisodes } from './catalogExtras';
import type { SeriesInfo } from '../types';
import { tt } from '../i18n';

/**
 * Abrir a ficha de uma série por Favoritos, Minha Lista ou busca é ver o
 * episódio novo: o selo NOVOS EPS some também na Home e em Séries. Usa o
 * last_modified da lista que o app já tem na memória; sem ela não inventa marca.
 */
export function marcarSerieVista(seriesId: string | number, lastModified?: string): void {
    const modificada = lastModified || api.serieJaCarregada(seriesId)?.last_modified;
    if (!modificada) return;
    newEpisodes.markSeenAvancando(String(seriesId), modificada);
}

export interface QueueEpisode {
    id: string;
    season: number;
    episode: number;
    container: string;
    title: string;
}

export interface EpisodeQueue {
    seriesId: string;
    seriesName: string;
    poster?: string;
    episodes: QueueEpisode[];
    index: number;
}

export async function buildEpisodeQueue(
    seriesId: string | number,
    seriesName: string,
    poster?: string,
    season?: number,
    episode?: number,
    /** Resposta que a ficha já baixou: monta a fila na hora, sem rede (T44). */
    infoPronto?: SeriesInfo | null
): Promise<EpisodeQueue | null> {
    const info = infoPronto ?? await api.getSeriesInfo(Number(seriesId));
    const episodes: QueueEpisode[] = [];
    const seasonKeys = Object.keys(info?.episodes || {}).sort((a, b) => Number(a) - Number(b));
    for (const key of seasonKeys) {
        for (const ep of info.episodes[key] || []) {
            episodes.push({
                id: String(ep.id),
                season: Number(key),
                episode: Number(ep.episode_num),
                container: ep.container_extension || 'mp4',
                title: ep.title || '',
            });
        }
    }
    if (episodes.length === 0) return null;

    let index = 0;
    if (season != null) {
        const found = episodes.findIndex(e => e.season === season && (episode == null || e.episode === episode));
        index = found >= 0 ? found : 0;
    }
    return { seriesId: String(seriesId), seriesName, poster, episodes, index };
}

// T135 — o OK em "Assistir" de série tinha TRÊS finais e as telas só
// conheciam um. Fila vazia (o painel devolveu get_series_info sem episódios)
// e falha de rede caíam no mesmo `if (queue)` sem else, com o erro só no
// console — e a TV não tem console: a ficha fechava (Séries) ou ficava imóvel
// (Home, Minha Lista, Favoritos, busca) sem uma palavra. Quem chama recebe a
// fila OU a frase que tem de ir pra tela; não há terceiro caminho mudo.
// Funções: a frase é montada na hora, no idioma de agora
const AVISO_SERIE_SEM_EPISODIOS = () => tt('series_no_episodes');
export const AVISO_SERIE_FALHOU = () => tt('series_load_failed');
/** Quanto tempo o aviso fica na tela — a três metros, uma frase inteira. */
export const DURACAO_DO_AVISO_DE_SERIE_MS = 5000;

export type FilaOuAviso =
    | { fila: EpisodeQueue; aviso: null }
    | { fila: null; aviso: string };

export async function montarFilaOuAviso(
    seriesId: string | number,
    seriesName: string,
    poster?: string,
    season?: number,
    episode?: number,
    infoPronto?: SeriesInfo | null
): Promise<FilaOuAviso> {
    try {
        const fila = await buildEpisodeQueue(seriesId, seriesName, poster, season, episode, infoPronto);
        return fila ? { fila, aviso: null } : { fila: null, aviso: AVISO_SERIE_SEM_EPISODIOS() };
    } catch (err) {
        console.error('Erro ao montar a fila de episódios:', err);
        return { fila: null, aviso: AVISO_SERIE_FALHOU() };
    }
}

export function currentEpisode(queue: EpisodeQueue): QueueEpisode {
    return queue.episodes[queue.index];
}

export function playbackUrl(queue: EpisodeQueue): string {
    const ep = currentEpisode(queue);
    return api.getSeriesStreamUrl(ep.id, ep.container);
}

export function playbackTitle(queue: EpisodeQueue): string {
    const ep = currentEpisode(queue);
    return `${queue.seriesName} - T${ep.season} E${ep.episode}`;
}

export function hasNext(queue: EpisodeQueue): boolean {
    return queue.index < queue.episodes.length - 1;
}

export function hasPrevious(queue: EpisodeQueue): boolean {
    return queue.index > 0;
}

/** O que a ficha entrega ao onPlay além de temporada e episódio (T44). */
export interface ContextoDoPlay {
    /** get_series_info que a ficha já tem; evita baixar tudo de novo no OK. */
    info: SeriesInfo | null;
    /**
     * false quando a ficha fechou ou trocou de título, ou veio outro OK, desde
     * o pedido. Quem faz `await` deve conferir antes de abrir o player: sem
     * isso a resposta atrasada abria o player depois de a pessoa desistir.
     */
    vale: () => boolean;
}
