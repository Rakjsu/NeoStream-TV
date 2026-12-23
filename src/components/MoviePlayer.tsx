// Player de filme com progresso salvo (continuar assistindo) e retomada.
// Usado por Movies, MyList, Favorites e Home.

import { useState } from 'react';
import { VideoPlayer } from './VideoPlayer';
import { progressService } from '../services/progressService';
import { api } from '../services/api';
import { useWatchSession } from '../hooks/useWatchSession';

interface MoviePlayerProps {
    /** Chave de progresso/favoritos (id do grupo de versões) */
    movieId: string;
    title: string;
    poster?: string;
    container?: string;
    /**
     * Stream a reproduzir de fato (versão escolhida); default = a versão que
     * estava em andamento (progresso salvo) ou, sem ela, o próprio movieId.
     */
    streamId?: number;
    onClose: () => void;
    /** Repassa pro VideoPlayer: aberto de dentro de um overlay (Busca Global) */
    isOverlayOwner?: boolean;
}

export function MoviePlayer({ movieId, title: tituloPedido, poster, container, streamId, onClose , isOverlayOwner}: MoviePlayerProps) {
    const resumeTime = progressService.getMovieResumeTime(movieId);
    // Sem versão pedida, retoma NA versão em que a pessoa parou: o minuto salvo
    // é do legendado, e tocar o dublado do grupo (ou pedir o id com a extensão
    // de outro arquivo) era o defeito. Escolha explícita (streamId) sempre manda.
    // Congelado na abertura: ao passar dos 90% o filme vira "concluído" e a
    // versão salva deixaria de valer no meio da reprodução, trocando o src
    const [versaoSalva] = useState(() => {
        if (streamId != null || resumeTime == null) return null;
        const salvo = progressService.getMovie(movieId);
        return salvo?.streamId != null ? salvo : null;
    });
    // O provedor pode ter tirado a versão salva do catálogo (Minha Lista e
    // Favoritos não têm a lista à mão para conferir): ela falha uma vez e a
    // reprodução cai no próprio id do grupo, que continua existindo. Sem isto
    // o "Tentar de novo" repetia para sempre o id morto.
    const [versaoMorta, setVersaoMorta] = useState(false);
    const versaoUsada = versaoMorta ? null : versaoSalva;
    const streamTocado = streamId ?? versaoUsada?.streamId ?? Number(movieId);
    // O nome também é o da versão que toca: senão o card de Continuar Assistindo
    // diz "4K [DUB]" para um arquivo legendado
    const title = versaoUsada?.name || tituloPedido;
    const containerTocado = versaoUsada ? (versaoUsada.container || container) : container;
    useWatchSession('movie', title);

    return (
        <VideoPlayer
            isOverlayOwner={isOverlayOwner}
            src={api.getVodStreamUrl(streamTocado, containerTocado || 'mp4')}
            title={title}
            poster={poster}
            autoPlay
            contentType="movie"
            // Proporção e qualidade manual lembradas por FILME (grupo de
            // versões), não pela versão tocada: trocar dublado↔legendado
            // mantém a escolha (T005)
            contentKey={`movie-${movieId}`}
            resumeTime={resumeTime}
            onTimeUpdate={(time, duration) => {
                progressService.saveMovie({
                    id: movieId, name: title, poster, container: containerTocado, time, duration,
                    // Só quando difere do grupo: registro sem o campo = tocou o próprio id
                    ...(streamTocado !== Number(movieId) ? { streamId: streamTocado } : {}),
                });
            }}
            onStreamFailed={versaoSalva && !versaoMorta ? () => setVersaoMorta(true) : undefined}
            onClose={onClose}
        />
    );
}
