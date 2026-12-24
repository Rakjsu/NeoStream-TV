// T101 — três listas de teclas mantidas à mão (TIZEN_KEYS no App, TV_KEYS no
// hook, os handlers do player). Quem acrescenta um handler novo o vê
// funcionar no navegador, onde a tecla chega de graça, e na TV real ela nunca
// chega porque não foi registrada em tizen.tvinputdevice: falha 100% silenciosa.
//
// Contrato: todo nome de tecla de controle tratado no código (Media*, ColorF*,
// CH±, Guide, Info) tem de estar em TIZEN_KEYS, lida do próprio App.tsx.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const SRC = path.resolve('src');

// MediaChannelUp/Down são apelidos de KeyboardEvent.key aceitos por
// conveniência: o nome registrável no Tizen é ChannelUp/ChannelDown.
const APELIDOS = new Set(['MediaChannelUp', 'MediaChannelDown']);

const TECLA = /(['"])(Media[A-Za-z]+|ColorF[0-3][A-Za-z]+|Channel(?:Up|Down)|Guide|Info)\1/g;

function arquivos(dir: string): string[] {
    return readdirSync(dir).flatMap(nome => {
        const caminho = path.join(dir, nome);
        if (statSync(caminho).isDirectory()) return arquivos(caminho);
        return /\.tsx?$/.test(nome) && !/\.test\.tsx?$/.test(nome) ? [caminho] : [];
    });
}

const semComentario = (codigo: string) => codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function teclasRegistradas(): Set<string> {
    const app = readFileSync(path.join(SRC, 'App.tsx'), 'utf8');
    const bloco = /const TIZEN_KEYS = \[([\s\S]*?)\];/.exec(app);
    if (!bloco) throw new Error('TIZEN_KEYS não encontrada em src/App.tsx');
    return new Set([...semComentario(bloco[1]).matchAll(/'([^']+)'/g)].map(m => m[1]));
}

describe('toda tecla de controle tratada no código está registrada no Tizen', () => {
    it('Media*, ColorF*, CH±, Guide e Info achados em src/ estão em TIZEN_KEYS', () => {
        const registradas = teclasRegistradas();
        const faltando: string[] = [];
        for (const arquivo of arquivos(SRC)) {
            const codigo = semComentario(readFileSync(arquivo, 'utf8'));
            for (const m of codigo.matchAll(TECLA)) {
                if (APELIDOS.has(m[2]) || registradas.has(m[2])) continue;
                faltando.push(`${path.relative(SRC, arquivo).replace(/\\/g, '/')}: '${m[2]}'`);
            }
        }
        expect(faltando, `acrescente em TIZEN_KEYS (src/App.tsx):\n${faltando.join('\n')}`).toEqual([]);
    });

    it('a lista lida do App tem as teclas que o app trata hoje (a leitura não pode ficar vazia)', () => {
        const registradas = teclasRegistradas();
        for (const nome of ['ChannelUp', 'ColorF0Red', 'MediaPlayPause', 'Guide', 'Info']) {
            expect(registradas.has(nome), nome).toBe(true);
        }
    });
});
