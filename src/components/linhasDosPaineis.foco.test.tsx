// @vitest-environment jsdom
//
// Linha focada dos painéis da TV (item 80): o `.tv-focused` global faz
// scale(1.05), e as linhas de largura total (Agora nos favoritos, Jogos,
// Lembretes, Agenda, o bloco do guia e o resultado da busca) não zeravam isso.
// A linha focada media 943 px dentro de um painel de 900: o nome encostava na
// borda, a faixa de destaque (`inset 3px`) nascia fora da área visível, e no
// alto contraste o anel perdia os dois lados.
//
// Mede o ESTILO EFETIVO com as folhas de verdade carregadas (index.css, as de
// cada painel e o theme.css), e T059: o ✕ que o controle remoto nunca alcança
// saiu dos painéis (a saída é Voltar/←, escrita no rodapé).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { render, cleanup } from '@testing-library/react';
import { FavoritesNowPanel, SportsPanel } from './LivePanels';
import { RemindersPanel } from './RemindersPanel';
import { ChannelAgendaOverlay } from './ChannelAgendaOverlay';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const lerCss = (...partes: string[]) => readFileSync(path.join(SRC, ...partes), 'utf-8');

// A ordem é a do app: index.css primeiro, o tema por último
const FOLHAS = [
    lerCss('index.css'),
    lerCss('components', 'LivePanels.css'),
    lerCss('components', 'RemindersPanel.css'),
    lerCss('components', 'ChannelAgendaOverlay.css'),
    lerCss('components', 'EpgGrid.css'),
    lerCss('components', 'GlobalSearch.css'),
    lerCss('theme.css'),
];

let estilos: HTMLStyleElement[] = [];

beforeAll(() => {
    estilos = FOLHAS.map(css => {
        const el = document.createElement('style');
        el.textContent = css;
        document.head.appendChild(el);
        return el;
    });
});

afterAll(() => estilos.forEach(el => el.remove()));

afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute('data-contrast');
});

const LINHAS = [
    '.fav-now-row', '.sports-row', '.reminders-row', '.agenda-item', '.epgrid-prog', '.gs-result',
];

function linhaFocada(seletor: string): HTMLElement {
    const el = document.createElement('div');
    el.className = `${seletor.slice(1)} tv-focused`;
    document.body.appendChild(el);
    return el;
}

describe('linha focada de largura total', () => {
    for (const seletor of LINHAS) {
        it(`${seletor}: não incha (sem scale) e destaca por fundo e faixa`, () => {
            const el = linhaFocada(seletor);
            const transform = getComputedStyle(el).transform;
            expect(['', 'none']).toContain(transform);
            el.remove();
        });

        it(`${seletor}: no alto contraste o anel cabe por dentro`, () => {
            document.documentElement.setAttribute('data-contrast', 'alto');
            const el = linhaFocada(seletor);
            const estilo = getComputedStyle(el);
            expect(estilo.outlineOffset).toBe('-5px');
            el.remove();
        });
    }

    it('um elemento focado qualquer (card) continua crescendo: a regra é só das linhas', () => {
        const el = document.createElement('div');
        el.className = 'tv-focused';
        document.body.appendChild(el);
        expect(getComputedStyle(el).transform).toBe('scale(1.05)');
        el.remove();
    });
});

describe('✕ que o controle não alcança (T059)', () => {
    it('os painéis não desenham botão de fechar', () => {
        const base = { channels: [], onClose: () => { /* */ }, onPlay: () => { /* */ } };
        const { container: a } = render(<FavoritesNowPanel {...base} />);
        const { container: b } = render(<SportsPanel {...base} onRemind={() => { /* */ }} isReminded={() => false} />);
        const { container: c } = render(<RemindersPanel resolveChannel={() => undefined} onClose={() => { /* */ }} onPlay={() => { /* */ }} />);
        const { container: d } = render((
            <ChannelAgendaOverlay
                channel={{ num: 1, name: 'C', stream_type: 'live', stream_id: 1, stream_icon: '', epg_channel_id: '', added: '', category_id: '1', custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0 }}
                onClose={() => { /* */ }}
                onPlayArchive={() => { /* */ }}
            />
        ));
        for (const raiz of [a, b, c, d]) {
            expect(raiz.querySelector('button')).toBeNull();
            expect(raiz.textContent).not.toContain('✕');
            expect(raiz.textContent).toContain('← Fechar');
        }
    });
});
