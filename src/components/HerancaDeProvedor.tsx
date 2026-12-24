// Pergunta ao entrar num provedor sem dado nenhum quando outro tem favoritos e
// progresso (item 18): o provedor que só mudou de endereço traz tudo de volta
// com um OK; um provedor de verdade novo recebe "Não". Também abre pelas
// Configurações, para quem respondeu Não (ou Voltar) e se arrependeu.

import { useEffect, useState } from 'react';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useTranslation } from '../hooks/useTranslation';
import type { TranslationKey } from '../i18n';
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
    const { t } = useTranslation();
    // Lido uma vez: depois de copiar, as origens mudam
    const [origens] = useState(() => origensDaHeranca());
    // A origem pode ter sumido com a página aberta (perfil apagado): sem origem não há o que perguntar
    const semOrigem = origens.length === 0;
    const [temDado] = useState(() => provedorAtivoTemDado());
    // 0..n-1 = trazer de cada origem, n = Não trazer. O padrão é a escolha que não copia nada
    const naoTrazer = origens.length;
    const [indice, setIndice] = useState(naoTrazer);
    // A chave do aviso (não a frase): trocar o idioma com o aviso na tela traduz o aviso
    const [aviso, setAviso] = useState<TranslationKey | ''>('');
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
        const espera = setTimeout(() => setPassou(true), SEM_OK_ATE_MS);
        return () => clearTimeout(espera);
    }, []);

    const escolher = (i: number) => {
        if (i < naoTrazer) {
            const r = aceitarHerancaComResumo(origens[i].marca);
            if (!r.ok) {
                setAviso('heranca_sem_espaco_trazer');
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
        // Sem espaço para anotar a resposta, não responde: pergunta de novo
        if (!recusarHeranca()) {
            setAviso('heranca_sem_espaco_guardar');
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
                    <h2 className="sysov-title">{t('heranca_fora_titulo')}</h2>
                    <p className="sysov-empty">
                        {t(deFora === 1 ? 'heranca_fora_uma' : 'heranca_fora_varias', { n: deFora, max: MAX_LISTAS })}
                    </p>
                    <div className="sysov-actions">
                        <button className="sysov-btn tv-focused" onClick={() => onDone(true)}>{t('heranca_ok')}</button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="sysov-overlay sysov-overlay-acima" role="dialog" aria-modal="true">
            <div className="sysov-panel sysov-panel-qr">
                <h2 className="sysov-title">{t('heranca_titulo')}</h2>
                <p className="sysov-subtitle">
                    {doLegado
                        ? t('heranca_sub_legado')
                        : temDado ? t('heranca_sub_tem') : t('heranca_sub_vazio')}
                </p>
                <p className="sysov-empty">
                    {doLegado
                        ? (origens[0].nome ? t('heranca_legado_nome', { origem: origens[0].nome }) : t('heranca_legado_anonimo'))
                        : (<>
                            {origens.length > 1
                                ? t('heranca_texto_varios')
                                : origens[0].nome
                                    ? t('heranca_texto_um', { origem: origens[0].nome })
                                    : t('heranca_texto_um_anonimo')}
                            {' '}{t('heranca_texto_fim')}
                        </>)}
                </p>
                {aviso && <p className="sysov-empty">{t(aviso)}</p>}
                <div className="sysov-actions">
                    {origens.map((o, i) => (
                        <button key={o.marca} className={`sysov-btn ${indice === i ? 'tv-focused' : ''}`} onClick={() => escolher(i)}>
                            {origens.length > 1
                                ? (o.nome ? t('heranca_trazer_de', { origem: o.nome }) : t('heranca_trazer_de_n', { n: i + 1 }))
                                : t('heranca_trazer_tudo')}
                        </button>
                    ))}
                    <button className={`sysov-btn ${indice === naoTrazer ? 'tv-focused' : ''}`} onClick={() => escolher(naoTrazer)}>
                        {t('heranca_nao')}
                    </button>
                </div>
                <div className="sysov-hint">{t('heranca_hint')}</div>
            </div>
        </div>
    );
}
