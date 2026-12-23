// @vitest-environment jsdom
//
// O diagnóstico diz qual build a TV está rodando. O id (SHA + data) precisa
// aparecer inteiro: antes ia dentro da linha "Versão", cuja célula corta o
// texto com reticências, e justamente o mês e o dia sumiam.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DiagnosticsOverlay } from './SystemOverlays';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

function linhas(): Record<string, string> {
    const mapa: Record<string, string> = {};
    document.querySelectorAll('.sysov-row').forEach(l => {
        mapa[l.querySelector('span')?.textContent ?? ''] = l.querySelector('b')?.textContent ?? '';
    });
    return mapa;
}

describe('DiagnosticsOverlay: build', () => {
    it('mostra o id do build inteiro numa linha própria, sem misturar com a versão', () => {
        vi.stubGlobal('__BUILD_ID__', 'a1b2c3d 2026-12-23 17:54');
        render(<DiagnosticsOverlay onClose={() => {}} />);
        expect(linhas()['Build']).toBe('a1b2c3d 2026-12-23 17:54');
        expect(linhas()['Versão']).not.toContain('a1b2c3d');
    });

    it('sem id (build web) não aparece a linha Build', () => {
        render(<DiagnosticsOverlay onClose={() => {}} />);
        expect(linhas()['Build']).toBeUndefined();
    });
});
