// @vitest-environment jsdom
//
// A parte que o flexGap.test.ts não pega: alguém apagar a chamada do boot num
// refactor do App. Sem ela a TV (Chromium 69) perde todo o espaçamento e o
// check:css continua verde. Monta o App de verdade, sem credencial, e confere
// que a classe chegou no <html> numa TV sem gap.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import App from './App';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.classList.remove('no-flex-gap');
});

describe('boot do App', () => {
    it('numa TV sem gap em flexbox, o <html> sobe com no-flex-gap', () => {
        // jsdom não faz layout: scrollHeight 0 é "a TV não tem gap"
        vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(0);
        render(<App />);
        expect(document.documentElement.classList.contains('no-flex-gap')).toBe(true);
    });
});
