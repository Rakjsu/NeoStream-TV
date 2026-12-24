// @vitest-environment jsdom
//
// Fora do português, a tabela do idioma vem de um arquivo à parte. O que não
// pode acontecer: a TV ficar presa esperando, ou a pessoa ver o app trocar para
// um idioma cuja tabela não chegou.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tabela } from '.';
import { de } from './de';

const carregarTabela = vi.hoisted(() => vi.fn<(idioma: string) => Promise<Tabela>>());
vi.mock('./carregarTabela', () => ({ carregarTabela }));

/** Módulos novos: só o português na memória, como num boot de verdade. */
async function appRecemAberto() {
    vi.resetModules();
    const i18n = await import('.');
    const { trocarIdioma } = await import('../services/idioma');
    const { storage } = await import('../services/storage');
    return { ...i18n, trocarIdioma, storage };
}

beforeEach(() => { localStorage.clear(); carregarTabela.mockReset(); });

describe('carga da tabela de idioma', () => {
    it('só grava e avisa as telas depois que a tabela chega', async () => {
        const { trocarIdioma, storage, tt } = await appRecemAberto();
        let entregar!: (tabela: Tabela) => void;
        carregarTabela.mockReturnValue(new Promise(resolve => { entregar = resolve; }));
        const avisos: string[] = [];
        window.addEventListener('neostream-lang-change', () => avisos.push(tt('login_password')), { once: true });
        const depois = vi.fn();

        trocarIdioma('de', depois);
        expect(storage.hasSettings()).toBe(false);
        expect(depois).not.toHaveBeenCalled();

        entregar(de);
        await vi.waitFor(() => expect(depois).toHaveBeenCalledTimes(1));
        expect(storage.getSettings().language).toBe('de');
        expect(avisos).toEqual([de.login_password]);
    });

    it('se a tabela não vier, a escolha fica gravada e o app segue em português', async () => {
        const { trocarIdioma, storage, tt, getLocale } = await appRecemAberto();
        carregarTabela.mockRejectedValue(new Error('sumiu'));
        const depois = vi.fn();
        trocarIdioma('de', depois);
        await vi.waitFor(() => expect(depois).toHaveBeenCalledTimes(1));
        expect(storage.getSettings().language).toBe('de');
        expect(tt('login_password')).toBe('Senha');
        expect(getLocale(), 'data em alemão no meio do português').toBe('pt-BR');
    });

    it('duas trocas seguidas: vale a última, mesmo que a primeira chegue depois', async () => {
        const { trocarIdioma, storage } = await appRecemAberto();
        let entregarDe!: (tabela: Tabela) => void;
        carregarTabela.mockReturnValue(new Promise(resolve => { entregarDe = resolve; }));
        const depoisDoAlemao = vi.fn();
        trocarIdioma('de', depoisDoAlemao);
        trocarIdioma('pt');
        entregarDe(de);
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
        expect(storage.getSettings().language).toBe('pt');
        expect(depoisDoAlemao).not.toHaveBeenCalled();
    });

    it('idioma que o app não tem (ou settings corrompido) cai em português', async () => {
        const { getLanguage } = await appRecemAberto();
        for (const cru of ['{"language":"fr"}', '{"language":"constructor"}', '{', 'null', '{}']) {
            localStorage.setItem('neostream_settings', cru);
            expect(getLanguage()).toBe('pt');
        }
        localStorage.setItem('neostream_settings', '{"language":"es"}');
        expect(getLanguage()).toBe('es');
    });
});

describe('na TV, a tabela é um <script> ao lado do app', () => {
    type Carregador = typeof import('./carregarTabela.tizen');
    const noScript = () => document.head.querySelector('script[src="./assets/idioma-de.js"]') as HTMLScriptElement;
    beforeEach(() => { delete window.__NEOSTREAM_TEXTOS__; document.head.innerHTML = ''; });

    it('usa a que o index.html já trouxe, sem pedir de novo', async () => {
        const { carregarTabela: naTv }: Carregador = await import('./carregarTabela.tizen');
        window.__NEOSTREAM_TEXTOS__ = { de };
        await expect(naTv('de')).resolves.toBe(de);
        expect(noScript()).toBeNull();
    });

    it('sem ela, pede o arquivo; se o arquivo falhar, rejeita em vez de pendurar', async () => {
        const { carregarTabela: naTv }: Carregador = await import('./carregarTabela.tizen');
        const pedido = naTv('de');
        window.__NEOSTREAM_TEXTOS__ = { de };
        noScript().onload?.(new Event('load'));
        await expect(pedido).resolves.toBe(de);

        delete window.__NEOSTREAM_TEXTOS__;
        noScript().remove();
        const semArquivo = naTv('de');
        noScript().onerror?.(new Event('error'));
        await expect(semArquivo).rejects.toThrow('idioma-de.js');
    });
});
