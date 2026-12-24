// Overlays de sistema: diagnóstico (item 59) e backup por QR (item 63).
//
// Ambos são telas de leitura com poucas ações — o D-pad percorre uma lista
// curta de botões e Voltar fecha.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { useTranslation } from '../hooks/useTranslation';
import type { TranslationKey, TranslationVars } from '../i18n';
import {
    deviceReport,
    getErrorLog,
    clearErrorLog,
    measureProviderLatency,
    type LoggedError,
} from '../services/diagnostics';
import { measureProviderSpeed, descreverVelocidade } from '../services/speedTest';
import { accountService } from '../services/accountService';
import { backupSize, MAX_PAYLOAD_BYTES } from '../services/backupService';
import './SystemOverlays.css';

function formatWhen(at: number): string {
    const d = new Date(at);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ===================== Diagnóstico (item 59) =====================

type DiagAction = 'latency' | 'speed' | 'clear' | 'close';

const ACTION_LABELS: Record<DiagAction, TranslationKey> = {
    latency: 'diag_action_latency',
    speed: 'diag_action_speed',
    clear: 'diag_action_clear',
    close: 'diag_action_close',
};

// Leitura que ainda não existe, em andamento ou já pronta: guarda a CHAVE (não a
// frase) para a tela acompanhar o idioma se ele mudar com o diagnóstico aberto.
type Medida = { chave: TranslationKey } | { texto: string } | null;

interface DiagnosticsOverlayProps {
    onClose: () => void;
    /** Canal usado como cobaia no teste de velocidade (item 67) */
    speedTestStreamId?: number | null;
}

export function DiagnosticsOverlay({ onClose, speedTestStreamId }: DiagnosticsOverlayProps) {
    const { t } = useTranslation();
    const device = useMemo(() => deviceReport(), []);
    const account = useMemo(() => accountService.get(), []);
    const [errors, setErrors] = useState<LoggedError[]>(() => getErrorLog());
    const [latency, setLatency] = useState<Medida>(null);
    const [speed, setSpeed] = useState<Medida>(null);
    const medida = (m: Medida): string => (m === null ? '—' : 'chave' in m ? t(m.chave) : m.texto);
    const [busy, setBusy] = useState(false);
    const [actionIndex, setActionIndex] = useState(0);
    // Fechar a tela no meio do teste tem que SOLTAR a conexão: o provedor
    // conta conexões simultâneas e uma pendurada custa uma tela em outro cômodo
    const speedAbortRef = useRef<AbortController | null>(null);
    // A lista de erros passa de 6 linhas e não há mouse pra rolar
    const errorsRef = useRef<HTMLDivElement>(null);
    // O aviso de lembrete por cima assume a zona 'overlay' e é o dono das teclas
    const { focusZone } = useFocusZone();

    useEffect(() => {
        return () => speedAbortRef.current?.abort();
    }, []);

    const actions = useMemo<DiagAction[]>(() => {
        const list: DiagAction[] = ['latency'];
        // Sem canal carregado não há o que baixar pra medir
        if (speedTestStreamId != null) list.push('speed');
        list.push('clear', 'close');
        return list;
    }, [speedTestStreamId]);

    const runLatency = useCallback(async () => {
        setBusy(true);
        setLatency({ chave: 'diag_measuring' });
        const result = await measureProviderLatency();
        setLatency(result.ms != null ? { texto: `${result.ms} ms` } : result.error ? { texto: result.error } : { chave: 'diag_failed' });
        setBusy(false);
    }, []);

    const runSpeed = useCallback(async () => {
        if (speedTestStreamId == null) return;
        setBusy(true);
        setSpeed({ chave: 'diag_downloading' });
        const controller = new AbortController();
        speedAbortRef.current = controller;
        const result = await measureProviderSpeed(speedTestStreamId, { signal: controller.signal });
        speedAbortRef.current = null;
        setSpeed({ texto: descreverVelocidade(result) });
        setBusy(false);
    }, [speedTestStreamId]);

    const run = useCallback((action: DiagAction) => {
        if (busy) return;
        if (action === 'latency') void runLatency();
        else if (action === 'speed') void runSpeed();
        else if (action === 'clear') { clearErrorLog(); setErrors([]); }
        else onClose();
    }, [busy, runLatency, runSpeed, onClose]);

    useTVNavigation({
        enabled: focusZone === 'content',
        onNavigate: (direction) => {
            if (direction === 'left') setActionIndex(prev => Math.max(0, prev - 1));
            else if (direction === 'right') setActionIndex(prev => Math.min(actions.length - 1, prev + 1));
            // ↑↓ rolam a lista de erros: sem mouse, a partir do 7º item ela
            // era simplesmente inalcançável
            else if (direction === 'down') errorsRef.current?.scrollBy({ top: 90 });
            else if (direction === 'up') errorsRef.current?.scrollBy({ top: -90 });
        },
        onEnter: () => run(actions[actionIndex]),
        // Fechar durante o teste é legítimo — e é o que solta a conexão
        onBack: onClose,
    });

    return (
        <div className="sysov-overlay">
            <div className="sysov-panel">
                <h2 className="sysov-title">{t('diag_title')}</h2>

                <div className="sysov-grid">
                    <div className="sysov-row"><span>{t('diag_version')}</span><b>{device.version} ({device.target})</b></div>
                    {device.buildId && <div className="sysov-row"><span>{t('diag_build')}</span><b>{device.buildId}</b></div>}
                    <div className="sysov-row"><span>{t('diag_screen')}</span><b>{device.screen}</b></div>
                    <div className="sysov-row">
                        <span>{t('diag_mem_device')}</span>
                        <b>{device.deviceMemoryGb != null ? `${device.deviceMemoryGb} GB` : t('diag_not_reported')}</b>
                    </div>
                    <div className="sysov-row">
                        <span>{t('diag_mem_app')}</span>
                        <b>{device.heapUsedMb != null ? `${device.heapUsedMb} / ${device.heapLimitMb} MB` : t('diag_not_reported')}</b>
                    </div>
                    <div className="sysov-row"><span>{t('diag_network')}</span><b>{device.online ? t('diag_connected') : t('diag_offline')}</b></div>
                    <div className="sysov-row">
                        <span>{t('diag_downlink')}</span>
                        <b>{device.downlinkMbps != null ? `${device.downlinkMbps} Mbps` : t('diag_not_reported')}</b>
                    </div>
                    <div className="sysov-row">
                        <span>{t('diag_stored')}</span>
                        <b>{device.storageUsedKb != null ? `${device.storageUsedKb} KB` : '—'}</b>
                    </div>
                    <div className="sysov-row"><span>{t('diag_latency')}</span><b>{medida(latency)}</b></div>
                    <div className="sysov-row"><span>{t('diag_speed')}</span><b>{medida(speed)}</b></div>
                    {account && (
                        <div className="sysov-row"><span>{t('diag_server')}</span><b>{account.serverUrl || '—'}</b></div>
                    )}
                </div>

                <h3 className="sysov-subtitle">
                    {t('diag_errors', { n: errors.length })}{errors.length > 5 ? t('diag_errors_scroll') : ''}
                </h3>
                <div className="sysov-errors" ref={errorsRef}>
                    {errors.length === 0 ? (
                        <p className="sysov-empty">{t('diag_no_errors')}</p>
                    ) : (
                        errors.map((error, index) => (
                            <div key={`${error.at}-${index}`} className="sysov-error">
                                <span className="sysov-error-time">{formatWhen(error.at)}</span>
                                <span className="sysov-error-msg">{error.message}</span>
                                {error.source && <span className="sysov-error-src">{error.source}</span>}
                            </div>
                        ))
                    )}
                </div>

                <div className="sysov-actions">
                    {actions.map((action, index) => (
                        <button
                            key={action}
                            className={`sysov-btn ${index === actionIndex ? 'tv-focused' : ''}`}
                            onClick={() => run(action)}
                        >
                            {t(ACTION_LABELS[action])}
                        </button>
                    ))}
                </div>
                <div className="sysov-hint">{t('diag_hint')}</div>
            </div>
        </div>
    );
}

// ===================== Backup por QR (item 63) =====================

/** Desenha o QR como UM path só: um rect por módulo derrubaria a TV. */
function qrPath(qr: ReturnType<typeof qrcode>, count: number): string {
    const parts: string[] = [];
    for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
            if (qr.isDark(row, col)) parts.push(`M${col} ${row}h1v1h-1z`);
        }
    }
    return parts.join('');
}

/** Erro do QR: ou a chave da frase (traduzida no render) ou a mensagem crua da biblioteca. */
type ErroDoQr = { chave: TranslationKey; vars?: TranslationVars } | { texto: string };

interface QrResult {
    count: number;
    path: string;
    bytes: number;
    error?: ErroDoQr;
}

interface QrBackupOverlayProps {
    onClose: () => void;
}

export function QrBackupOverlay({ onClose }: QrBackupOverlayProps) {
    const { t } = useTranslation();
    const { focusZone } = useFocusZone();
    useTVNavigation({ onEnter: onClose, onBack: onClose, enabled: focusZone === 'content' });

    // useState com inicializador preguicoso em vez de useMemo: gerar o QR e
    // caro e roda UMA vez: o compilador do React nao consegue provar a
    // memoizacao deste bloco (try/catch + laco), e o state resolve sem promessa
    const [result] = useState<QrResult>(() => {
        const { json, bytes, fits } = backupSize();
        if (!fits) {
            return {
                count: 0,
                path: '',
                bytes,
                error: { chave: 'qr_too_big', vars: { bytes, max: MAX_PAYLOAD_BYTES } },
            };
        }
        try {
            // Correção L: com a TV parada e o celular perto, capacidade vale
            // mais do que resistência a código riscado
            const qr = qrcode(0, 'L');
            qr.addData(json);
            qr.make();
            const count = qr.getModuleCount();
            return { count, path: qrPath(qr, count), bytes };
        } catch (error) {
            return {
                count: 0,
                path: '',
                bytes,
                error: error instanceof Error ? { texto: error.message } : { chave: 'qr_gen_failed' },
            };
        }
    });

    const side = result.count + 4;

    return (
        <div className="sysov-overlay">
            <div className="sysov-panel sysov-panel-qr">
                <h2 className="sysov-title">{t('qr_title')}</h2>

                {result.error ? (
                    <p className="sysov-empty">{'chave' in result.error ? t(result.error.chave, result.error.vars) : result.error.texto}</p>
                ) : (
                    <div className="sysov-qr-wrap">
                        <svg
                            className="sysov-qr"
                            viewBox={`-2 -2 ${side} ${side}`}
                            shapeRendering="crispEdges"
                        >
                            <rect x="-2" y="-2" width={side} height={side} fill="#fff" />
                            <path d={result.path} fill="#000" />
                        </svg>
                        <p className="sysov-qr-caption">
                            {t('qr_caption_a')}
                            <br />
                            {t('qr_caption_b', { bytes: result.bytes })}<b>{t('qr_caption_c')}</b>{t('qr_caption_d')}
                        </p>
                    </div>
                )}

                <div className="sysov-hint">{t('qr_hint')}</div>
            </div>
        </div>
    );
}
