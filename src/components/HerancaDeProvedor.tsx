// Pergunta única ao entrar num provedor sem dado nenhum quando outro tem
// favoritos e progresso (item 18): o provedor que só mudou de endereço traz
// tudo de volta com um OK; um provedor de verdade novo recebe "Não".

import { useState } from 'react';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { aceitarHeranca, recusarHeranca } from '../services/profileScope';
import './SystemOverlays.css';

interface Props {
    onDone: () => void;
    /** Aviso de lembrete e outros donos de tecla por cima */
    enabled?: boolean;
}

export function HerancaDeProvedor({ onDone, enabled = true }: Props) {
    // 0 = Trazer, 1 = Não trazer. O padrão é a escolha que não copia nada
    const [indice, setIndice] = useState(1);
    const [aviso, setAviso] = useState('');

    const escolher = (trazer: boolean) => {
        if (trazer) {
            if (!aceitarHeranca()) {
                setAviso('Sem espaço na TV para trazer tudo. Tente de novo depois de limpar algo em Configurações.');
                return;
            }
        } else {
            recusarHeranca();
        }
        onDone();
    };

    useTVNavigation({
        enabled,
        onNavigate: (direction) => {
            if (direction === 'left') setIndice(0);
            else if (direction === 'right') setIndice(1);
        },
        onEnter: () => escolher(indice === 0),
        // Voltar é "não agora": pergunta de novo na próxima abertura, sem copiar nada
        onBack: onDone,
    });

    return (
        <div className="sysov-overlay" role="dialog" aria-modal="true">
            <div className="sysov-panel sysov-panel-qr">
                <h2 className="sysov-title">Trazer favoritos e progresso?</h2>
                <p className="sysov-subtitle">Este provedor ainda não tem nada seu</p>
                <p className="sysov-empty">
                    Se ele só mudou de endereço, traga os favoritos, as listas e o Continuar Assistindo do provedor anterior.
                    Se é outro provedor, escolha Não: os números dos canais e filmes não são os mesmos.
                </p>
                {aviso && <p className="sysov-empty">{aviso}</p>}
                <div className="sysov-actions">
                    <button className={`sysov-btn ${indice === 0 ? 'tv-focused' : ''}`} onClick={() => escolher(true)}>
                        Trazer tudo
                    </button>
                    <button className={`sysov-btn ${indice === 1 ? 'tv-focused' : ''}`} onClick={() => escolher(false)}>
                        Não trazer
                    </button>
                </div>
                <div className="sysov-hint">◀ ▶ escolhe · OK confirma · Voltar decide depois</div>
            </div>
        </div>
    );
}
