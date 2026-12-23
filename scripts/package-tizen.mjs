// Uma receita só para gerar o .wgt: build, build-web e package, nessa ordem, e
// PARA no primeiro erro. Antes o build-tizen.mjs imprimia dois comandos soltos
// e o README ensinava outro: se um falhasse ou fosse pulado, o seguinte
// empacotava (ou instalava) o que um dia anterior tinha deixado.
//
//   npm run package:tizen [-- <perfil-de-certificado>]
//
// Variáveis: TIZEN_CLI (caminho do tizen/tizen.bat) e TIZEN_PROFILE.
// Assinar exige o certificado do dono: este script não o cria nem o toca.

import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avisoDoUltimoPacote } from './tizen-pacote.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const perfil = process.argv[2] || process.env.TIZEN_PROFILE || 'NeoStreamTV';
const saida = join(root, 'build-tizen');
const pacote = join(saida, 'NeoStreamTV.wgt');

const instalacaoPadrao = 'C:\\tizen-studio\\tools\\ide\\bin\\tizen.bat';
const tizen = process.env.TIZEN_CLI || (existsSync(instalacaoPadrao) ? instalacaoPadrao : 'tizen');

function passo(titulo, comando, args) {
    console.log(`\n>> ${titulo}`);
    // shell: o tizen.bat do Windows não roda sem ele.
    const r = spawnSync(comando, args, { cwd: root, stdio: 'inherit', shell: true });
    if (r.status !== 0) {
        console.error(`\nFALHOU em "${titulo}" (codigo ${r.status ?? r.error?.message}). Nada foi empacotado.`);
        process.exit(r.status || 1);
    }
}

const aspas = texto => `"${texto}"`;

// Antes de tudo: se o build falhar, o .wgt de outro dia não pode ficar lá
// esperando o `install`.
rmSync(pacote, { force: true });

passo('build do app (build-tizen.mjs)', 'node', ['scripts/build-tizen.mjs']);
passo('tizen build-web', aspas(tizen), ['build-web', '--', aspas(join(root, 'tizen'))]);
passo(
    `tizen package (perfil ${perfil})`,
    aspas(tizen),
    ['package', '-t', 'wgt', '-s', aspas(perfil), '-o', aspas(saida), '--', aspas(join(root, 'tizen', '.buildResult'))],
);

if (!existsSync(pacote)) {
    console.error(`\nO tizen package terminou sem erro, mas ${pacote} nao existe. Nao instale nada.`);
    process.exit(1);
}
// O tizen package acabou de gerar a assinatura: é agora que ela vale conferir.
const aviso = avisoDoUltimoPacote(root);
if (aviso) console.warn(`\n${aviso}`);
console.log(`\nPronto: ${pacote}`);
console.log(`Instalar: & ${aspas(tizen)} install -n NeoStreamTV.wgt -s <IP_DA_TV>:26101 -- ${aspas(saida)}`);
