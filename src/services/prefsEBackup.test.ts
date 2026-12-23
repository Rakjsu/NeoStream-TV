// Endurecimento de leitura: perfil de buffer desconhecido e restauração de backup.

import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { playbackPrefs, BUFFER_SETTINGS } from './playbackPrefs';
import { restoreBackup, BACKUP_FORMAT } from './backupService';

beforeEach(() => { installFakeStorage(); });

describe('playbackPrefs com valor gravado fora da lista (T096)', () => {
    it.each(['gigante', 42, null])('bufferProfile %j cai no equilibrado e buffers() tem valor', (perfil) => {
        localStorage.setItem('neostream_playback_prefs', JSON.stringify({ bufferProfile: perfil, resume: false }));
        expect(playbackPrefs.get().bufferProfile).toBe('equilibrado');
        expect(playbackPrefs.get().resume).toBe(false);
        expect(playbackPrefs.buffers()).toEqual(BUFFER_SETTINGS.equilibrado);
    });
});

describe('restoreBackup só grava preferência (T099)', () => {
    it('ignora chave de conta e chave desconhecida', () => {
        const r = restoreBackup(JSON.stringify({
            f: BACKUP_FORMAT, t: 1,
            d: { theme_accent: 'roxo', credentials: '{"senha":"x"}', qualquer_coisa: '1' },
        }));
        expect(r.applied).toBe(1);
        expect(localStorage.getItem('neostream_theme_accent')).toBe('roxo');
        expect(localStorage.getItem('neostream_credentials')).toBeNull();
        expect(localStorage.getItem('neostream_qualquer_coisa')).toBeNull();
    });
});
