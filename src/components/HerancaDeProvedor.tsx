// Pergunta ao entrar num provedor sem dado nenhum quando outro tem favoritos e
// progresso (item 18): o provedor que só mudou de endereço traz tudo de volta
// com um OK; um provedor de verdade novo recebe "Não". Também abre pelas
// Configurações, para quem respondeu Não (ou Voltar) e se arrependeu.

import { useEffect, useState } from 'react';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { aceitarHeranca, recusarHeranca, adiarHeranca, origensDaHeranca, provedorAtivoTemDado } from '../services/profileScope';
import './SystemOverlays.css';

interface Props {
    /** `trouxe`: a cópia foi feita (a página por baixo precisa reler o que mudou) */
    onDone: (trouxe: boolean) => void;
    /** Aviso de lembrete e outros donos de tecla por cima */
    enabled?: boolean;
    /** Voltar deixa a pergunta pendente: só a pergunta automática (a das Configurações é aberta por curiosidade) */
    adiarAoVoltar?: boolean;
}

/** O OK de quem apertou de novo achando que o login não pegou não pode virar um "Não" */
const SEM_OK_ATE_MS = 1000;

export function HerancaDeProvedor({ onDone, enabled = true, adiarAoVoltar = false }: Props) {
    // Lido uma vez: depois de copiar, as origens mudam
    const [origens] = useState(() => origensDaHeranca());
    // A origem pode ter sumido com a página aberta (perfil apagado): sem origem não há o que perguntar
    const semOrigem = origens.length === 0;
    const [temDado] = useState(() => provedorAtivoTemDado());
    const nomeDe = (i: number) => origens[i].nome || (origens.length > 1 ? `provedor anterior ${i + 1}` : 'o provedor anterior');
    // 0..n-1 = trazer de cada origem, n = Não trazer. O padrão é a escolha que não copia nada
    const naoTrazer = origens.length;
    const [indice, setIndice] = useState(naoTrazer);
    const [aviso, setAviso] = useState('');
    const [passouOPrimeiroSegundo, setPassou] = useState(false);
    useEffect(() => {
        if (semOrigem) onDone(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        const t = setTimeout(() => setPassou(true), SEM_OK_ATE_MS);
        return () => clearTimeout(t);
    }, []);

    const escolher = (i: number) => {
        if (i < naoTrazer) {
            if (!aceitarHeranca(origens[i].marca)) {
                setAviso('Sem espaço na TV para trazer tudo. Tente de novo depois de limpar algo em Configurações.');
                return;
            }
            onDone(true);
            return;
        }
        if (!passouOPrimeiroSegundo) return;
        recusarHeranca();
        onDone(false);
    };

    useTVNavigation({
        enabled: enabled && !semOrigem,
        onNavigate: (direction) => {
            if (direction === 'left' || direction === 'up') setIndice(i => Math.max(0, i - 1));
            else setIndice(i => Math.min(naoTrazer, i + 1));
        },
        onEnter: () => escolher(indice),
        // Voltar é "não agora": pergunta de novo na próxima abertura, sem copiar nada
        onBack: () => {
            if (adiarAoVoltar) adiarHeranca();
            onDone(false);
        },
    });

    if (semOrigem) return null;

    return (
        <div className="sysov-overlay sysov-overlay-acima" role="dialog" aria-modal="true">
            <div className="sysov-panel sysov-panel-qr">
                <h2 className="sysov-title">Trazer favoritos e progresso?</h2>
                <p className="sysov-subtitle">{temDado ? 'O que você já tem aqui continua' : 'Este provedor ainda não tem nada seu'}</p>
                <p className="sysov-empty">
                    {origens.length > 1
                        ? 'Se ele só mudou de endereço, escolha de qual endereço trazer os favoritos, as listas, o Continuar Assistindo, os lembretes e os canais ocultos.'
                        : `Se ele só mudou de endereço, traga de ${nomeDe(0)} os favoritos, as listas, o Continuar Assistindo, os lembretes e os canais ocultos.`}
                    {' '}Se é outro provedor, escolha Não: os números dos canais e filmes não são os mesmos.
                </p>
                {aviso && <p className="sysov-empty">{aviso}</p>}
                <div className="sysov-actions">
                    {origens.map((o, i) => (
                        <button key={o.marca} className={`sysov-btn ${indice === i ? 'tv-focused' : ''}`} onClick={() => escolher(i)}>
                            {origens.length > 1 ? `Trazer de ${nomeDe(i)}` : 'Trazer tudo'}
                        </button>
                    ))}
                    <button className={`sysov-btn ${indice === naoTrazer ? 'tv-focused' : ''}`} onClick={() => escolher(naoTrazer)}>
                        Não trazer
                    </button>
                </div>
                <div className="sysov-hint">◀ ▶ escolhe · OK confirma · Voltar decide depois</div>
            </div>
        </div>
    );
}
