// Guardas de CSS que nada em tsc, eslint ou no navegador enxerga:
//  - classe órfã (T081) e keyframes homônimos de conteúdo diferente (81);
//  - foco com cor cravada em vez da cor de destaque escolhida (73);
//  - texto cinza fixo que o alto contraste não alcança (76).
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-expect-error — script .mjs sem declaração de tipos
import { conferir } from '../scripts/check-css-orfao.mjs';

const RAIZ = process.cwd();
const SRC = join(RAIZ, 'src');

function folhas(dir: string): string[] {
    return readdirSync(dir).flatMap(nome => {
        const c = join(dir, nome);
        if (statSync(c).isDirectory()) return folhas(c);
        return nome.endsWith('.css') ? [c] : [];
    });
}
const rel = (c: string) => c.slice(SRC.length + 1).replace(/\\/g, '/');
const semComentario = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));

/** Pares [seletor, linhas do corpo] de cada regra de uma folha. */
function regras(css: string): Array<{ seletor: string; decl: string; linha: number }> {
    const limpo = semComentario(css);
    const saida: Array<{ seletor: string; decl: string; linha: number }> = [];
    for (const m of limpo.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        saida.push({ seletor: m[1].trim(), decl: m[2], linha: limpo.slice(0, m.index).split('\n').length });
    }
    return saida;
}

describe('classe de CSS órfã (T081)', () => {
    it('nenhuma folha do app declara classe que ninguém usa, nem que só outra tela usa', () => {
        expect(conferir(SRC)).toEqual([]);
    });

    function pastaFalsa(css: Record<string, string>, tsx: Record<string, string>): string {
        const base = mkdtempSync(join(tmpdir(), 'orfao-'));
        const src = join(base, 'src');
        mkdirSync(join(src, 'pages'), { recursive: true });
        for (const [n, t] of Object.entries(css)) writeFileSync(join(src, n), t);
        for (const [n, t] of Object.entries(tsx)) writeFileSync(join(src, n), t);
        return src;
    }

    it('acusa a classe sem nenhuma citação e deixa passar a montada por template', () => {
        const src = pastaFalsa(
            { 'a.css': '.viva { color: red; }\n.morta { color: red; }\n.aspect-wide { color: red; }\n' },
            { 'a.tsx': 'export const A = () => <div className="viva" />;\n' },
        );
        const erros: string[] = conferir(src);
        expect(erros).toHaveLength(1);
        expect(erros[0]).toContain('.morta');
    });

    it('a palavra solta no código (variável, comentário) não salva a classe morta', () => {
        const src = pastaFalsa(
            { 'a.css': '.watched { opacity: 0.6; }\n.viva { color: red; }\n' },
            { 'a.tsx': "const watched = 1; // .watched antigo\nexport const A = () => <div className={watched ? 'viva' : ''} />;\n" },
        );
        const erros: string[] = conferir(src);
        expect(erros).toHaveLength(1);
        expect(erros[0]).toContain('.watched');
    });

    it('acusa a classe da folha de uma tela que só outra tela usa (o botão Assistir roxo)', () => {
        const src = pastaFalsa(
            {
                'pages/Series.css': '.play-button { background: purple; }\n.serie { color: red; }\n',
                'pages/LiveTV.css': '.channel-preview .play-button { background: blue; }\n',
            },
            {
                'pages/Series.tsx': 'export const S = () => <div className="serie" />;\n',
                'pages/LiveTV.tsx': 'export const L = () => <div className="channel-preview"><b className="play-button" /></div>;\n',
            },
        );
        const erros: string[] = conferir(src);
        expect(erros).toHaveLength(1);
        expect(erros[0]).toContain('Series.css');
        expect(erros[0]).toContain('LiveTV.tsx');
    });
});

describe('@keyframes de mesmo nome e conteúdo diferente (81)', () => {
    function rodar(arquivos: Record<string, string>) {
        const pasta = mkdtempSync(join(tmpdir(), 'keyframes-'));
        writeFileSync(join(pasta, 'flex-gap-fallback.css'), '');
        writeFileSync(join(pasta, 'aspect-ratio-fallback.css'), '');
        for (const [n, t] of Object.entries(arquivos)) writeFileSync(join(pasta, n), t);
        return spawnSync(process.execPath, [join(RAIZ, 'scripts', 'check-tizen-css.mjs'), pasta], { encoding: 'utf8' });
    }

    it('reprova o pulse da tela que o do player atropela', () => {
        const r = rodar({
            'a.css': '@keyframes pulse { 0% { opacity: 1; } 100% { opacity: 0.6; } }\n',
            'b.css': '@keyframes pulse { 0% { transform: scale(1); } 100% { transform: scale(1.3); } }\n',
        });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('@keyframes pulse');
    }, 30_000);

    it('aceita cópia idêntica (spin, shimmer...)', () => {
        const igual = '@keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }\n';
        const r = rodar({ 'a.css': igual, 'b.css': igual });
        expect(r.status).toBe(0);
    }, 30_000);

    it('o app inteiro passa', () => {
        const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'check-tizen-css.mjs')], { encoding: 'utf8' });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
    }, 30_000);
});

describe('anel do foco que vale por último (73)', () => {
    /** Última declaração de box-shadow entre as regras que casam com o seletor exato. */
    const sombraFinal = (arquivo: string, seletor: string): string | undefined => {
        const regs = regras(readFileSync(join(SRC, arquivo), 'utf8'))
            .filter(r => r.seletor.split(',').map(x => x.replace(/\s+/g, ' ').trim()).includes(seletor));
        return regs.flatMap(r => r.decl.split(';')).filter(d => /^\s*box-shadow\s*:/.test(d)).pop()?.trim();
    };

    it('Cancelar focado no formulário de perfil tem o anel (o hover com brilho não vence)', () => {
        expect(sombraFinal('components/ProfileManager/ProfileManager.css', '.pm-btn-cancel.focused')).toContain('var(--ns-focus-ring)');
    });

    it('episódio focado desenha o anel para dentro (a lista rola e corta o de fora)', () => {
        expect(sombraFinal('components/ContentDetailModal.css', '.episode-item.focused')).toMatch(/^box-shadow:\s*inset 0 0 0 4px/);
    });
});

describe('foco na cor de destaque (73)', () => {
    /** Foco que de propósito não usa a cor de destaque: perigo, reordenar, aviso. */
    const EXCECOES_DO_FOCO = new Set([
        'components/LivePanels.css|.fav-now-row.reordering.tv-focused', // amarelo de "movendo"
        'components/ProfileManager/ProfileManager.css|.pm-btn-danger.focused',
        'components/ProfileManager/ProfileManager.css|.pm-btn-delete.focused',
        'components/ProfileManager/ProfileManager.css|.pm-btn.pm-btn-danger.tv-focused',
        'components/ProfileManager/ProfileManager.css|.pm-btn-edit.focused',
        'components/Sidebar/Sidebar.css|.logout-btn.tv-focused',
        'pages/Settings.css|.settings-accent.focused', // bolinha da própria cor
        'theme.css', // o amarelo do alto contraste é de propósito
    ]);
    const COR_FIXA = /#(6366f1|8b5cf6|ec4899|3b82f6|a855f7|60a5fa)\b|rgba?\(\s*(99,\s*102,\s*241|139,\s*92,\s*246|236,\s*72,\s*153|59,\s*130,\s*246|168,\s*85,\s*247|20,\s*184,\s*166|239,\s*68,\s*68)\b/i;

    it('regra de foco não crava índigo, azul, rosa, verde-água nem vermelho no anel', () => {
        const problemas: string[] = [];
        for (const arq of folhas(SRC)) {
            const nome = rel(arq);
            if (EXCECOES_DO_FOCO.has(nome) || nome.endsWith('VideoPlayer.css')) continue;
            for (const r of regras(readFileSync(arq, 'utf8'))) {
                // `:hover, .tv-focused` compartilham a regra de aparência; o anel do foco
                // vem na regra só do foco, logo depois, e é essa que se confere
                if (!/\.(tv-)?focused\b/.test(r.seletor) || r.seletor.includes(':hover')) continue;
                const seletor = r.seletor.replace(/\s+/g, ' ');
                if (EXCECOES_DO_FOCO.has(`${nome}|${seletor}`)) continue;
                for (const d of r.decl.split(';')) {
                    // o anel é box-shadow sem desfoque (4 primeiros números) ou outline/borda
                    if (!/^\s*(outline|border(-color)?|box-shadow)\s*:/.test(d)) continue;
                    // sombra que já abre com o anel da variável: o resto é só brilho
                    if (/box-shadow:\s*var\(--ns-focus/.test(d)) continue;
                    if (/box-shadow/.test(d) && !/\b0\s+0\s+0\s+\d+px/.test(d)) continue;
                    if (COR_FIXA.test(d)) problemas.push(`${nome}:${r.linha} ${seletor} → ${d.trim()}`);
                }
            }
        }
        expect(problemas, 'use var(--ns-focus-ring), var(--ns-focus-ring-vao) ou rgba(var(--ns-accent-rgb), ...)').toEqual([]);
    });

    it('--focus-ring, --focus-glow e --shadow-focus seguem a cor de destaque', () => {
        const css = readFileSync(join(SRC, 'index.css'), 'utf8');
        expect(css).toMatch(/--focus-ring:\s*var\(--ns-accent\)/);
        expect(css).toMatch(/--focus-glow:\s*rgba\(var\(--ns-accent-rgb\)/);
        expect(css).toMatch(/--ns-focus-ring:\s*0 0 0 4px rgba\(var\(--ns-accent-rgb\)/);
        expect(css).toMatch(/--ns-focus-ring-vao:\s*0 0 0 3px #0f0f1a,\s*0 0 0 7px var\(--ns-accent\)/);
    });

    it('botão pintado com a cor de destaque leva o anel com vão escuro', () => {
        for (const [arq, sel] of [
            ['components/ErrorScreen.css', '.error-screen-retry.tv-focused'],
            ['components/SystemOverlays.css', '.sysov-btn.tv-focused'],
            ['components/PinPrompt.css', '.pin-key.tv-focused'],
            ['components/SetupWizard.css', '.wizard-option.tv-focused'],
            ['pages/Welcome.css', '.welcome-card-primary.focused'],
            ['pages/LiveTV.css', '.channel-preview .play-button.tv-focused'],
        ]) {
            const r = regras(readFileSync(join(SRC, arq), 'utf8')).filter(x => x.seletor.replace(/\s+/g, ' ') === sel);
            expect(r.length, `${arq} ${sel}`).toBeGreaterThan(0);
            expect(r.some(x => x.decl.includes('var(--ns-focus-ring-vao)')), `${arq} ${sel}`).toBe(true);
        }
    });

    it('toda regra de foco com fundo na cor de destaque leva o vão escuro (não só a lista fixa)', () => {
        const sem: string[] = [];
        for (const arq of folhas(SRC)) {
            for (const r of regras(readFileSync(arq, 'utf8'))) {
                if (!/\.(tv-)?focused\b/.test(r.seletor)) continue;
                if (!/(?<![\w-])background(-color)?:\s*var\(--ns-accent\)\s*(;|$)/m.test(r.decl)) continue;
                if (!r.decl.includes('var(--ns-focus-ring-vao)')) sem.push(`${rel(arq)}:${r.linha} ${r.seletor.replace(/\s+/g, ' ')}`);
            }
        }
        expect(sem).toEqual([]);
    });

    it('o alto contraste pinta de preto todo botão focado que tem fundo na cor de destaque ou degradê', () => {
        const theme = readFileSync(join(SRC, 'theme.css'), 'utf8');
        const bloco = /([^{}]*)\{\s*\/\*[^*]*\*\/\s*background:\s*#000;\s*color:\s*#fff;/.exec(theme)?.[1] ?? '';
        for (const sel of ['.pin-forgot.tv-focused', '.welcome-card-primary.focused', '.login-btn-primary.focused',
            '.settings-button.primary.focused', '.pm-btn-save.focused', '.play-btn.focused', '.sysov-btn.tv-focused']) {
            expect(bloco, sel).toContain(`html[data-contrast="alto"] ${sel}`);
        }
    });
});

describe('alto contraste alcança o texto cinza (76)', () => {
    /** Folhas fora do escopo desta leva: a lista só encolhe. */
    const AINDA_FIXOS: Record<string, number> = {};

    /** Cinzas azulados fixos que ainda restam (por folha); só encolhe. */
    const CINZAS_QUE_RESTAM: Record<string, number> = {};

    it('nenhuma folha crava color: rgba(255,255,255,<0.7) além da lista (e a lista só encolhe)', () => {
        const achados: Record<string, number> = {};
        for (const arq of folhas(SRC)) {
            const css = semComentario(readFileSync(arq, 'utf8'));
            const n = [...css.matchAll(/(?<![\w-])color:\s*rgba\(\s*255,\s*255,\s*255,\s*(0?\.\d+)\s*\)/g)]
                .filter(m => parseFloat(m[1]) < 0.7).length;
            if (n > 0) achados[rel(arq)] = n;
        }
        expect(achados).toEqual(AINDA_FIXOS);
    });

    /** Cinza azulado de texto (canais próximos, nem escuro nem claro): o alto
     *  contraste não o alcança se ele for cravado na folha. */
    function cinzasFixos(css: string): number {
        let n = 0;
        for (const m of css.matchAll(/(?<![\w-])color:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|rgba?\([^)]*\))/g)) {
            const v = m[1];
            let c: number[];
            if (v.startsWith('#')) {
                const h = v.length === 4 ? v.slice(1).replace(/./g, x => x + x) : v.slice(1);
                c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
            } else {
                c = v.slice(v.indexOf('(') + 1, -1).split(',').slice(0, 3).map(x => parseFloat(x));
            }
            const [mx, mn] = [Math.max(...c), Math.min(...c)];
            if (c.every(x => x === 255)) continue; // branco: o teste de cima mede
            if (mx - mn <= 60 && mx <= 215 && (c[0] + c[1] + c[2]) / 3 >= 100) n++;
        }
        return n;
    }

    it('nenhuma folha crava cinza azulado de texto (hex ou rgba) além da lista', () => {
        const achados: Record<string, number> = {};
        for (const arq of folhas(SRC)) {
            const n = cinzasFixos(semComentario(readFileSync(arq, 'utf8')));
            if (n > 0) achados[rel(arq)] = n;
        }
        expect(achados).toEqual(CINZAS_QUE_RESTAM);
    });

    it('::placeholder usa a variável de texto, nunca cor fixa', () => {
        for (const arq of folhas(SRC)) {
            const css = semComentario(readFileSync(arq, 'utf8'));
            for (const m of css.matchAll(/::placeholder\s*\{([^}]*)\}/g)) {
                const cor = /(?<![\w-])color:\s*([^;]+)/.exec(m[1])?.[1].trim();
                if (cor && !cor.startsWith('var(')) throw new Error(`${rel(arq)}: placeholder com cor fixa (${cor})`);
            }
        }
    });

    it('o alto contraste redefine as duas variáveis de texto para quase branco', () => {
        const theme = readFileSync(join(SRC, 'theme.css'), 'utf8');
        const bloco = /html\[data-contrast="alto"\]\s*\{([^}]*)\}/.exec(theme)?.[1] ?? '';
        expect(bloco).toMatch(/--text-secondary:\s*#f2f2f2/);
        expect(bloco).toMatch(/--text-muted:\s*#d9d9d9/);
    });
});

describe('logo de canal em Favoritos aparece inteiro', () => {
    it('a imagem do logo usa contain, com respiro, e não cover', () => {
        const r = regras(readFileSync(join(SRC, 'pages/Favorites.css'), 'utf8'))
            .find(x => x.seletor.replace(/\s+/g, ' ') === '.favorites-page .card-poster-logo img');
        expect(r, 'falta a regra do logo').toBeDefined();
        expect(r!.decl).toMatch(/object-fit:\s*contain/);
        expect(r!.decl).toMatch(/padding:\s*\d+px/);
    });
});

describe('variável de CSS que ninguém define (T083)', () => {
    it('todo var(--x) sem reserva aponta para algo declarado em CSS ou em TS/TSX', () => {
        const definidas = new Set<string>();
        const ts = (dir: string): string[] => readdirSync(dir).flatMap(n => {
            const c = join(dir, n);
            if (statSync(c).isDirectory()) return ts(c);
            return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [c] : [];
        });
        for (const arq of folhas(SRC)) for (const m of semComentario(readFileSync(arq, 'utf8')).matchAll(/(--[\w-]+)\s*:/g)) definidas.add(m[1]);
        for (const arq of ts(SRC)) for (const m of readFileSync(arq, 'utf8').matchAll(/['"`](--[\w-]+)/g)) definidas.add(m[1]);
        const soltas: string[] = [];
        for (const arq of folhas(SRC)) {
            for (const m of semComentario(readFileSync(arq, 'utf8')).matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
                if (!definidas.has(m[1])) soltas.push(`${rel(arq)}: ${m[1]}`);
            }
        }
        // o orb que usava --color-primary/--color-secondary nunca foi desenhado
        expect([...new Set(soltas)]).toEqual([]);
    });
});

describe('Carregando canais não fica atrás do fundo da TV ao vivo (28)', () => {
    it('o texto tem posição própria e z-index acima do fundo fixo', () => {
        const css = semComentario(readFileSync(join(SRC, 'pages/LiveTV.css'), 'utf8'));
        const regra = /\.livetv-loading-container \.loading-text\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(regra).toMatch(/position:\s*relative/);
        expect(regra).toMatch(/z-index:\s*[1-9]/);
    });
});
