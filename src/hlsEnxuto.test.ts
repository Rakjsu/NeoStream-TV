import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { MODULOS_FORA, enxugarHls, hlsEnxuto } from '../scripts/hls-enxuto.mjs';

const pastaDoHls = dirname(createRequire(import.meta.url).resolve('hls.js'));
const original = readFileSync(join(pastaDoHls, 'hls.mjs'), 'utf8');
const pasta = mkdtempSync(join(tmpdir(), 'hls-enxuto-'));

afterAll(() => rmSync(pasta, { recursive: true, force: true }));

describe('hls.js sem DRM, CMCD e anúncios', () => {
    it('o hls.js instalado é reconhecido e continua um módulo que carrega', async () => {
        const arquivo = join(pasta, 'hls-enxuto.mjs');
        // Sem o apontador do mapa: ele não existe na pasta temporária
        writeFileSync(arquivo, enxugarHls(original).replace(/^\/\/# sourceMappingURL=.*$/m, ''));
        const { default: Hls } = await import(/* @vite-ignore */ pathToFileURL(arquivo).href);

        for (const modulo of MODULOS_FORA) {
            expect(Hls.DefaultConfig[modulo], modulo).toBeUndefined();
        }
        // O que o app usa (dublagem, legendas) e a troca de servidor ficam
        for (const fica of [
            'audioStreamController', 'audioTrackController', 'subtitleStreamController',
            'subtitleTrackController', 'timelineController', 'contentSteeringController',
            'abrController', 'bufferController', 'errorController',
        ]) {
            expect(Hls.DefaultConfig[fica], fica).toBeTypeOf('function');
        }
    });

    it('hls.js de outra versão, sem as linhas esperadas, falha o build em vez de engordar calado', () => {
        expect(() => enxugarHls(original.replace('cmcdController: CMCDController', 'cmcd: CMCDController')))
            .toThrow(/cmcdController/);
        expect(() => hlsEnxuto().buildEnd()).toThrow(/hls\.mjs/);
    });

    it('só mexe no arquivo do hls.js', () => {
        const plugin = hlsEnxuto();
        expect(plugin.transform('const a = 1', 'C:/app/src/hooks/useHls.ts')).toBeNull();
        expect(plugin.transform(original, join(pastaDoHls, 'hls.mjs'))?.code).toMatch(/emeController: undefined/);
        expect(() => plugin.buildEnd()).not.toThrow();
    });
});
