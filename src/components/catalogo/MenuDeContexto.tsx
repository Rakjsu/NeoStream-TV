// Menu de contexto do card (item 24): 🟡 abre sem entrar na ficha. Filmes e
// Séries tinham a mesma tela e o mesmo D-pad escritos duas vezes (item 88).
// O componente só existe com o menu aberto, então o hook de teclas dele é o
// dono do controle enquanto ele está na tela e Voltar é sempre "fecha o menu".

import { useState } from 'react';
import { useTVNavigation } from '../../hooks/useTVNavigation';
import { useFocusZone } from '../../contexts/FocusContext';
import { useTranslation } from '../../hooks/useTranslation';

export interface AcaoDoMenu {
    label: string;
    run: () => void;
}

interface Props {
    titulo: string;
    acoes: AcaoDoMenu[];
    onFechar: () => void;
}

export function MenuDeContexto({ titulo, acoes, onFechar }: Props) {
    const { t } = useTranslation();
    const [indice, setIndice] = useState(0);
    // Aviso de lembrete na tela = zona 'overlay': o menu de baixo fica mudo
    const { focusZone } = useFocusZone();

    useTVNavigation({
        enabled: focusZone !== 'overlay',
        onNavigate: (direction) => {
            if (direction === 'up') setIndice(prev => Math.max(0, prev - 1));
            else if (direction === 'down') setIndice(prev => Math.min(acoes.length - 1, prev + 1));
            // A dica do menu diz "← Fechar"
            else if (direction === 'left') onFechar();
        },
        onEnter: () => {
            const action = acoes[indice];
            if (action) {
                action.run();
                onFechar();
            }
        },
        onBack: onFechar,
    });

    return (
        <div className="context-overlay" onClick={onFechar}>
            <div className="context-menu" onClick={(e) => e.stopPropagation()}>
                <div className="context-title">{titulo}</div>
                {acoes.map((action, index) => (
                    <div
                        key={action.label}
                        className={`context-item ${indice === index ? 'tv-focused' : ''}`}
                        onClick={() => {
                            action.run();
                            onFechar();
                        }}
                    >
                        {action.label}
                    </div>
                ))}
                <div className="context-hint">{t('hint_ctx')}</div>
            </div>
        </div>
    );
}
