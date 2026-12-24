// Backup das preferências por QR Code (item 63).
//
// A TV desenha o QR, o celular fotografa e guarda o JSON. É o caminho menos
// doloroso que existe numa TV: sem digitar nada no D-pad, sem nuvem, sem conta.
//
// O que NUNCA entra no QR: usuário, senha, URL do provedor e chave do TMDB.
// Um QR na tela da sala é lido por qualquer câmera do cômodo — e um código
// impresso numa foto de rede social entrega a conta inteira. Backup aqui é de
// AJUSTES; a conta se recupera fazendo login de novo.

import { keysOfGroup, keyBelongsToGroup } from './dataReset';
import { tt } from '../i18n';

const PREFIX = 'neostream_';
export const BACKUP_FORMAT = 'neostream-tv-prefs-1';
// Um QR versão 40 com correção L guarda ~2953 bytes. Acima disso o código
// fica denso demais pra câmera de celular ler da distância de uma sala.
export const MAX_PAYLOAD_BYTES = 2200;

export interface BackupPayload {
    /** formato */
    f: string;
    /** quando */
    t: number;
    /** dados, com o prefixo neostream_ removido pra caber no QR */
    d: Record<string, string>;
}

/** Monta o JSON do backup (só preferências). */
/**
 * Chaves que são preferência pra efeito de reset e snapshot, mas que NÃO
 * cabem num QR: crescem com o uso e não são ajuste que alguém queira levar
 * pra outra TV. `series_lastmod` acumula uma entrada por série seguida.
 */
const FORA_DO_QR = ['neostream_series_lastmod'];

export function buildBackup(): string {
    const data: Record<string, string> = {};
    for (const key of keysOfGroup('preferencias')) {
        if (FORA_DO_QR.includes(key.split('__p_')[0])) continue;
        const value = localStorage.getItem(key);
        if (value === null) continue;
        data[key.startsWith(PREFIX) ? key.slice(PREFIX.length) : key] = value;
    }
    const payload: BackupPayload = { f: BACKUP_FORMAT, t: Date.now(), d: data };
    return JSON.stringify(payload);
}

export interface BackupSize {
    json: string;
    bytes: number;
    fits: boolean;
}

export function backupSize(): BackupSize {
    const json = buildBackup();
    // O QR conta BYTES em UTF-8, não caracteres: acento ocupa 2
    const bytes = new TextEncoder().encode(json).length;
    return { json, bytes, fits: bytes <= MAX_PAYLOAD_BYTES };
}

export interface RestoreResult {
    ok: boolean;
    applied: number;
    error?: string;
}

/**
 * Aplica um backup colado de volta. Ponto de extensão ainda NÃO ligado a tela
 * nenhuma (o pareamento com o desktop está no roadmap): por isso só grava
 * chave do grupo 'preferencias', nunca conta, senha ou outro nome qualquer.
 */
export function restoreBackup(json: string): RestoreResult {
    let payload: BackupPayload;
    try {
        payload = JSON.parse(json) as BackupPayload;
    } catch {
        return { ok: false, applied: 0, error: tt('backup_invalid') };
    }
    if (payload?.f !== BACKUP_FORMAT || !payload.d || typeof payload.d !== 'object') {
        return { ok: false, applied: 0, error: tt('backup_unknown_format') };
    }
    let applied = 0;
    for (const [shortKey, value] of Object.entries(payload.d)) {
        if (typeof value !== 'string') continue;
        // Chaves sem o prefixo do app (includeTV/includeVOD) voltam como estão
        const key = shortKey === 'includeTV' || shortKey === 'includeVOD' ? shortKey : PREFIX + shortKey;
        if (!keyBelongsToGroup(key, 'preferencias') || FORA_DO_QR.includes(key.split('__p_')[0])) continue;
        try {
            localStorage.setItem(key, value);
            applied++;
        } catch {
            // segue aplicando as outras
        }
    }
    return { ok: true, applied };
}
