// Progresso de reprodução (continuar assistindo) — localStorage.
// Port simplificado do watchProgress/movieProgress do NeoStream desktop:
// filmes guardam a posição por id; séries guardam o ÚLTIMO episódio visto
// por série (suficiente pra fileira "Continuar Assistindo" e pro auto-resume).

import { scopedKey } from './profileScope';
import { writeJson, pruneToNewest } from './safeStorage';

// Progresso é dado de QUEM assiste: cada perfil tem o seu (item 54)
const MOVIE_KEY = () => scopedKey('neostream_movie_progress');
const SERIES_KEY = () => scopedKey('neostream_series_progress');
const MAX_ENTRIES = 50;
// Teto da fileira "Continuar Assistindo" (T029). Era a única fileira da Home
// sem corte: até 50 filmes + 50 séries = 100 cards para atravessar no D-pad.
// O que fica de fora continua guardado e volta quando alguém sai da frente.
const CONTINUE_ROW_MAX = 15;
const COMPLETED_RATIO = 0.95;
const MIN_SECONDS = 30; // abaixo disso não vale salvar
// "Chegou aos créditos" conta como assistido (item 50). Exigir 95% cravado
// prendia filme longo em "Continuar Assistindo" pra sempre: num filme de 2h
// os créditos ocupam quase 10 min e ninguém assiste até o último frame.
const CREDITS_TAIL_RATIO = 0.10;
const CREDITS_TAIL_MAX = 900;

function reachedEnd(time: number, duration: number): boolean {
    if (!Number.isFinite(duration) || duration <= 0) return false;
    if (time / duration >= COMPLETED_RATIO) return true;
    // Sem piso em segundos: um piso de 60s num episódio infantil de 5 min
    // marcaria como assistido faltando 1/3 do vídeo. O corte proporcional
    // (92%) vale pra qualquer duração; o teto só evita esperar 10 min de
    // créditos num filme muito longo.
    const tail = Math.min(CREDITS_TAIL_MAX, duration * CREDITS_TAIL_RATIO);
    return duration - time <= tail;
}

export interface MovieProgress {
    id: string;
    name: string;
    poster?: string;
    container?: string;
    /**
     * Stream que de fato tocou, quando é outra versão do grupo (DUB/LEG/4K):
     * `id` é a chave do GRUPO, e retomar no minuto da legendada tocando a
     * dublada era o defeito. Ausente = tocou o próprio `id` (registro antigo).
     */
    streamId?: number;
    /**
     * Nome e container do GRUPO (versão principal), guardados junto com
     * `streamId`: se a versão salva sumir do provedor, a queda para o grupo
     * usa os dados dele, não os (mortos) da versão.
     */
    grupoName?: string;
    grupoContainer?: string;
    time: number;
    duration: number;
    completed: boolean;
    /** Tirado da fileira "Continuar Assistindo" pelo 🔴 (T029). */
    hiddenFromRow?: boolean;
    updatedAt: number;
}

export interface SeriesProgress {
    seriesId: string;
    seriesName: string;
    poster?: string;
    season: number;
    episode: number;
    episodeId: string;
    container?: string;
    time: number;
    duration: number;
    completed: boolean;
    /** true quando concluiu o ÚLTIMO episódio da fila (série terminada) */
    seriesCompleted?: boolean;
    /**
     * Episódio que vem depois, gravado quando este foi concluído e há fila
     * adiante. Campo SEPARADO de season/episode de propósito: o retomar do
     * player compara esses dois com o episódio que vai tocar.
     */
    proximo?: { season: number; episode: number };
    /** Tirada da fileira "Continuar Assistindo" pelo 🔴 (T029). */
    hiddenFromRow?: boolean;
    updatedAt: number;
}

function readMap<T>(key: string): Record<string, T> {
    try {
        return JSON.parse(localStorage.getItem(key) || '{}');
    } catch {
        return {};
    }
}

function writeMap<T extends { updatedAt: number }>(key: string, map: Record<string, T>): void {
    // A poda LRU e o tratamento de quota vivem no safeStorage (item 81):
    // aqui havia uma segunda implementação, com outro limite e outra ordem.
    // writeJson já derruba os CACHES antes de desistir — bem melhor que
    // descartar o progresso do usuário, que era o que acontecia aqui.
    if (!writeJson(key, pruneToNewest(map, MAX_ENTRIES)).ok) {
        // Nem depois de liberar cache coube: corta bem mais e tenta de novo
        writeJson(key, pruneToNewest(map, 20));
    }
}

export const progressService = {
    saveMovie(item: Omit<MovieProgress, 'completed' | 'updatedAt'>): void {
        if (!item.duration || item.time < MIN_SECONDS) return;
        const map = readMap<MovieProgress>(MOVIE_KEY());
        const completed = reachedEnd(item.time, item.duration);
        map[item.id] = { ...item, completed, updatedAt: Date.now() };
        writeMap(MOVIE_KEY(), map);
    },

    getMovie(id: string): MovieProgress | null {
        return readMap<MovieProgress>(MOVIE_KEY())[id] || null;
    },

    /** Tempo de retomada (null se não há progresso útil ou já concluiu). */
    getMovieResumeTime(id: string): number | null {
        const p = this.getMovie(id);
        if (!p || p.completed || p.time < MIN_SECONDS) return null;
        return p.time;
    },

    removeMovie(id: string): void {
        const map = readMap<MovieProgress>(MOVIE_KEY());
        delete map[id];
        writeMap(MOVIE_KEY(), map);
    },

    saveSeries(item: Omit<SeriesProgress, 'completed' | 'seriesCompleted' | 'proximo' | 'updatedAt'> & {
        isLastEpisode?: boolean;
        proximo?: { season: number; episode: number };
    }): void {
        if (!item.duration || item.time < MIN_SECONDS) return;
        const map = readMap<SeriesProgress>(SERIES_KEY());
        const completed = reachedEnd(item.time, item.duration);
        const { isLastEpisode, proximo, ...rest } = item;
        map[item.seriesId] = {
            ...rest,
            ...(completed && !isLastEpisode && proximo ? { proximo } : {}),
            completed,
            seriesCompleted: completed && !!isLastEpisode,
            updatedAt: Date.now(),
        };
        writeMap(SERIES_KEY(), map);
    },

    getSeries(seriesId: string): SeriesProgress | null {
        return readMap<SeriesProgress>(SERIES_KEY())[seriesId] || null;
    },

    getSeriesResumeTime(seriesId: string, season: number, episode: number): number | null {
        const p = this.getSeries(seriesId);
        if (!p || p.season !== season || p.episode !== episode) return null;
        if (p.completed || p.time < MIN_SECONDS) return null;
        return p.time;
    },

    removeSeries(seriesId: string): void {
        const map = readMap<SeriesProgress>(SERIES_KEY());
        delete map[seriesId];
        writeMap(SERIES_KEY(), map);
    },

    /** Ids de filmes já concluídos (>=95%) — pro filtro "esconder assistidos". */
    getCompletedMovieIds(): Set<string> {
        return new Set(
            Object.values(readMap<MovieProgress>(MOVIE_KEY()))
                .filter(p => p.completed)
                .map(p => p.id)
        );
    },

    /** Ids de séries TERMINADAS (último episódio concluído). */
    getFinishedSeriesIds(): Set<string> {
        return new Set(
            Object.values(readMap<SeriesProgress>(SERIES_KEY()))
                .filter(p => p.seriesCompleted)
                .map(p => p.seriesId)
        );
    },

    /** Séries "seguidas" (com progresso salvo) — pra detecção de novos episódios. */
    getSeriesIdsWithProgress(): Set<string> {
        return new Set(Object.keys(readMap<SeriesProgress>(SERIES_KEY())));
    },

    /** Filmes com qualquer progresso — alimenta a afinidade das recomendações. */
    getMovieIdsWithProgress(): Set<string> {
        return new Set(Object.keys(readMap<MovieProgress>(MOVIE_KEY())));
    },

    /** Itens pra fileira "Continuar Assistindo", mais recentes primeiro. */
    /**
     * Títulos assistidos recentemente, para servirem de SEMENTE explícita da
     * fileira "Porque você assistiu X" (item 27).
     *
     * Diferente de getContinueWatching de propósito: aquele filtra
     * `!completed`, e o filme CONCLUÍDO é justamente a melhor semente — dizer
     * "porque você assistiu Duna" faz sentido quando a pessoa terminou Duna,
     * não quando ela parou nos 20 minutos.
     */
    getWatchSeeds(limit = 8): Array<{ id: string; name: string; kind: 'movie' | 'series'; updatedAt: number }> {
        const filmes = Object.values(readMap<MovieProgress>(MOVIE_KEY()))
            .map(p => ({ id: p.id, name: p.name, kind: 'movie' as const, updatedAt: p.updatedAt }));
        const series = Object.values(readMap<SeriesProgress>(SERIES_KEY()))
            .map(p => ({ id: p.seriesId, name: p.seriesName, kind: 'series' as const, updatedAt: p.updatedAt }));
        return [...filmes, ...series]
            .filter(entrada => entrada.id && entrada.name)
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, limit);
    },

    getContinueWatching(): Array<
        | { kind: 'movie'; progress: MovieProgress }
        | { kind: 'series'; progress: SeriesProgress }
    > {
        const movies = Object.values(readMap<MovieProgress>(MOVIE_KEY()))
            .filter(p => !p.completed && !p.hiddenFromRow && p.time >= MIN_SECONDS)
            .map(progress => ({ kind: 'movie' as const, progress }));
        // Série com o episódio concluído no meio da fila continua na fileira,
        // apontando o próximo (`proximo`, gravado pelo player que conhece a
        // fila). Registro concluído sem `proximo` é anterior a este campo: só
        // volta depois do próximo salvamento.
        const series = Object.values(readMap<SeriesProgress>(SERIES_KEY()))
            .filter(p => (!p.completed || (!!p.proximo && !p.seriesCompleted))
                && !p.hiddenFromRow && p.time >= MIN_SECONDS)
            .map(progress => ({ kind: 'series' as const, progress }));
        return [...movies, ...series]
            .sort((a, b) => b.progress.updatedAt - a.progress.updatedAt)
            .slice(0, CONTINUE_ROW_MAX);
    },

    /**
     * Tira o título da fileira "Continuar Assistindo" (🔴 na Home, T029) SEM
     * apagar o progresso. removeMovie/removeSeries levariam junto o ponto de
     * retomada, a semente de "Porque você assistiu", a afinidade das
     * recomendações e — na série — o acompanhamento de novos episódios.
     * O updatedAt fica como está (a ordem das sementes e a poda LRU não
     * mudam), e o próximo save do player grava a entrada inteira de novo, sem
     * a marca: assistir outra vez traz o card de volta.
     */
    hideFromContinueWatching(kind: 'movie' | 'series', id: string): void {
        const key = kind === 'movie' ? MOVIE_KEY() : SERIES_KEY();
        const map = readMap<MovieProgress | SeriesProgress>(key);
        const entry = map[id];
        if (!entry) return;
        map[id] = { ...entry, hiddenFromRow: true };
        writeMap(key, map);
    },
};
