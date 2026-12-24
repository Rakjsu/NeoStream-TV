// @vitest-environment jsdom
//
// Toda a compensação de `gap` em flexbox depende de uma classe no <html>, e o
// check:css só confere que a regra de fallback existe, não que a classe chega.
// O jsdom não faz layout: a altura do probe é simulada pelo scrollHeight.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { applyFlexGapFallback } from './flexGap';

const html = () => document.documentElement;

function alturaDoProbe(altura: number) {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(altura);
}

afterEach(() => {
    vi.restoreAllMocks();
    html().classList.remove('no-flex-gap');
});

describe('detecção de gap em flexbox', () => {
    it('TV sem gap (probe de altura 0): o <html> ganha no-flex-gap', () => {
        alturaDoProbe(0);
        applyFlexGapFallback();
        expect(html().classList.contains('no-flex-gap')).toBe(true);
    });

    it('navegador com gap (probe de altura 1): o <html> fica limpo', () => {
        alturaDoProbe(1);
        applyFlexGapFallback();
        expect(html().classList.contains('no-flex-gap')).toBe(false);
    });

    it('não consegue medir: na dúvida aplica o fallback', () => {
        vi.spyOn(document.body, 'appendChild').mockImplementation(() => { throw new Error('sem layout'); });
        applyFlexGapFallback();
        expect(html().classList.contains('no-flex-gap')).toBe(true);
    });

    it('chamar duas vezes não duplica a classe e não deixa o probe no corpo', () => {
        alturaDoProbe(0);
        applyFlexGapFallback();
        applyFlexGapFallback();
        expect(html().className.split(/\s+/).filter(c => c === 'no-flex-gap')).toHaveLength(1);
        expect(document.body.children).toHaveLength(0);
    });
});
