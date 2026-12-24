// Player de filme com progresso salvo (continuar assistindo) e retomada.
// Usado por Movies, MyList, Favorites e Home.

import { useRef, useState } from 'react';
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
    /**
     * Quem tem o catálogo à mão já conferiu que a versão salva existe: uma
     * falha dela é do arquivo/rede, não de "versão que sumiu" (o código 4 do
     * <video> logo na abertura também é o que a TV sem rede devolve).
     */
    versaoConfirmada?: boolean;
    onClose: () => void;
    /** Repassa pro VideoPlayer: aberto de dentro de um overlay (Busca Global) */
    isOverlayOwner?: boolean;
    /** Falso = o player não ouve o controle (aviso de lembrete por cima) */
    navEnabled?: boolean;
}

export function MoviePlayer({ movieId, title: tituloPedido, poster, container, streamId, versaoConfirmada, onClose, isOverlayOwner, navEnabled}: MoviePlayerProps) {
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
    // Favoritos não têm a lista à mão para conferir): ela dá "não existe"
    // (404/403, ou formato recusado antes de carregar nada) e a reprodução cai
    // no id do grupo, que continua existindo. Queda de REDE não conta: trocar
    // a legendada pela dublada por 30 s sem internet apagaria a versão salva.
    const [versaoMorta, setVersaoMorta] = useState(false);
    const tocouRef = useRef(false);
    const versaoUsada = versaoMorta ? null : versaoSalva;
    const streamTocado = streamId ?? versaoUsada?.streamId ?? Number(movieId);
    // O nome também é o da versão que toca: senão o card de Continuar Assistindo
    // diz "4K [DUB]" para um arquivo legendado
    const title = versaoUsada?.name || (versaoMorta ? versaoSalva?.grupoName : undefined) || tituloPedido;
    // Caída para o grupo, o container recebido pode ser o da versão morta (a
    // Home abre pelo próprio registro de progresso): pedir o id do grupo com
    // a extensão de outro arquivo é o defeito. Sem o do grupo guardado, o
    // recebido só vale se difere do da morta; senão, mp4
    const containerDoGrupo = versaoSalva?.grupoContainer
        ?? (container && container !== versaoSalva?.container ? container : 'mp4');
    const containerTocado = versaoUsada
        ? (versaoUsada.container || container)
        : versaoMorta ? containerDoGrupo : container;
    useWatchSession('movie', title);

    return (
        <VideoPlayer
            isOverlayOwner={isOverlayOwner}
            navEnabled={navEnabled}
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
                tocouRef.current = true;
                progressService.saveMovie({
                    id: movieId, name: title, poster, container: containerTocado, time, duration,
                    // Só quando difere do grupo: registro sem o campo = tocou o próprio id.
                    // Os dados do grupo vêm do card (ou do registro, na retomada)
                    ...(streamTocado !== Number(movieId) ? {
                        streamId: streamTocado,
                        grupoName: versaoUsada ? versaoUsada.grupoName : tituloPedido,
                        grupoContainer: versaoUsada ? versaoUsada.grupoContainer : container,
                    } : {}),
                });
            }}
            onStreamFailed={versaoSalva && !versaoMorta && !versaoConfirmada
                ? (causa) => {
                    // Só "não existe", e só se esta versão nunca tocou agora
                    if (causa === 'notfound' && !tocouRef.current) setVersaoMorta(true);
                }
                : undefined}
            onClose={onClose}
        />
    );
}
