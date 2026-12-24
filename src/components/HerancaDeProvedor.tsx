// Pergunta ao entrar num provedor sem dado nenhum quando outro tem favoritos e
// progresso (item 18): o provedor que só mudou de endereço traz tudo de volta
// com um OK; um provedor de verdade novo recebe "Não". Também abre pelas
// Configurações, para quem respondeu Não (ou Voltar) e se arrependeu.

import { useEffect, useState } from 'react';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { aceitarHerancaComResumo, recusarHeranca, adiarHeranca, origensDaHeranca, provedorAtivoTemDado, legadoTemDadoCompartilhado } from '../services/profileScope';
import { MAX_LISTAS } from '../services/listsService';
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
    // Trouxe, mas algo ficou de fora: a pessoa precisa ler antes de a pergunta fechar
    const [deFora, setDeFora] = useState(0);
    // Dado de antes da separação: era o mesmo para todas as playlists, não "de outro provedor"
    // (só para o provedor que já estava na lista na hora da separação, qualquer que seja o
    // número de origens; um provedor de verdade novo recebe o conselho do Não)
    const [doLegado] = useState(() => origens.length > 0 && origens[0].legado && legadoTemDadoCompartilhado());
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
            const r = aceitarHerancaComResumo(origens[i].marca);
            if (!r.ok) {
                setAviso('Sem espaço na TV para trazer tudo. Tente de novo depois de limpar algo em Configurações.');
                return;
            }
            if (r.listasDeFora > 0) {
                setDeFora(r.listasDeFora);
                return;
            }
            onDone(true);
            return;
        }
        if (!passouOPrimeiroSegundo) return;
        // Sem espaço para guardar os ocultos do Kids no provedor, não responde: pergunta de novo
        if (!recusarHeranca()) {
            setAviso('Sem espaço na TV para guardar sua escolha. Tente de novo depois de limpar algo em Configurações.');
            return;
        }
        onDone(false);
    };

    useTVNavigation({
        enabled: enabled && !semOrigem,
        onNavigate: (direction) => {
            if (deFora > 0) return;
            if (direction === 'left' || direction === 'up') setIndice(i => Math.max(0, i - 1));
            else setIndice(i => Math.min(naoTrazer, i + 1));
        },
        onEnter: () => (deFora > 0 ? onDone(true) : escolher(indice)),
        // Voltar é "não agora": pergunta de novo na próxima abertura, sem copiar nada
        onBack: () => {
            // Já trouxe: só fecha (a cópia está feita)
            if (deFora > 0) {
                onDone(true);
                return;
            }
            if (adiarAoVoltar) adiarHeranca();
            onDone(false);
        },
    });

    if (semOrigem) return null;

    if (deFora > 0) {
        return (
            <div className="sysov-overlay sysov-overlay-acima" role="dialog" aria-modal="true">
                <div className="sysov-panel sysov-panel-qr">
                    <h2 className="sysov-title">Favoritos e progresso trazidos</h2>
                    <p className="sysov-empty">
                        {deFora === 1 ? '1 lista não coube' : `${deFora} listas não couberam`} aqui (o limite é de {MAX_LISTAS} listas).
                        {' '}{deFora === 1 ? 'Ela continua' : 'Elas continuam'} no provedor de origem; apague uma lista que você criou neste provedor e traga de novo pelas Configurações.
                    </p>
                    <div className="sysov-actions">
                        <button className="sysov-btn tv-focused" onClick={() => onDone(true)}>OK</button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="sysov-overlay sysov-overlay-acima" role="dialog" aria-modal="true">
            <div className="sysov-panel sysov-panel-qr">
                <h2 className="sysov-title">Trazer favoritos e progresso?</h2>
                <p className="sysov-subtitle">
                    {doLegado
                        ? 'Antes desta versão os favoritos eram os mesmos para todas as suas playlists'
                        : temDado ? 'O que você já tem aqui continua' : 'Este provedor ainda não tem nada seu'}
                </p>
                <p className="sysov-empty">
                    {doLegado
                        ? `Trazer uma cópia ${origens[0].nome ? `de ${origens[0].nome}` : 'do provedor anterior'} para esta também? Os favoritos, as listas, o Continuar Assistindo, os lembretes e os canais ocultos de lá não se perdem; só os números dos canais e filmes podem não ser os mesmos aqui.`
                        : (<>
                            {origens.length > 1
                                ? 'Se ele só mudou de endereço, escolha de qual endereço trazer os favoritos, as listas, o Continuar Assistindo, os lembretes e os canais ocultos.'
                                : `Se ele só mudou de endereço, traga de ${nomeDe(0)} os favoritos, as listas, o Continuar Assistindo, os lembretes e os canais ocultos.`}
                            {' '}Se é outro provedor, escolha Não: os números dos canais e filmes não são os mesmos.
                        </>)}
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
