import { describe, it, expect } from 'vitest';
import { textosSoltos, textosSoltosDe } from '../../scripts/textos-soltos.mjs';
import { de } from './de';
import { en } from './en';
import { es } from './es';
import { pt } from './pt';

/**
 * A interface inteira segue o idioma escolhido: nenhum texto de tela mora no
 * código, todos moram nas tabelas de src/i18n. Tela nova em português cravado
 * reprova aqui, com arquivo e linha.
 *
 * O que está abaixo parece texto de tela e não é (ou é nome próprio). Entrada
 * que deixou de existir no código também reprova: a lista não envelhece.
 */
const PERMITIDOS: Record<string, string[]> = {
    // Marca, exemplo de endereço e unidade: iguais em qualquer idioma
    'src/components/WrappedOverlay.tsx': ['🏆 NeoStream Wrapped'],
    'src/pages/Home.tsx': ['NeoStream TV', 'todos'],
    'src/pages/LanguageSelection.tsx': ['NeoStream'],
    'src/pages/Login.tsx': ['NeoStream', 'IPTV LOGIN', 'http://example.com:8080'],
    'src/pages/Welcome.tsx': ['NeoStream'],
    // Metadados dos idiomas: cada nome no seu próprio idioma, antes de haver tabela
    'src/i18n/index.ts': ['Selecione seu idioma', 'Português'],
    // Só vai para o registro de erros
    'src/i18n/carregarTabela.tizen.ts': ['.js não carregou'],
    // Rótulos técnicos das estatísticas do stream e motivo que só vai ao registro
    'src/components/VideoPlayer/VideoPlayer.tsx': ['webapis.appcommon ausente (webapis.js não carregou)', 'buffer', 'drops'],
    // Sentinela comparada por quem chama; nunca aparece na tela
    'src/services/api.ts': ['Conexão cancelada.'],
    // Reserva de rotuloDoGenero para um id sem chave (todos os de hoje têm)
    'src/services/catalogGenres.ts': ['Ação', 'Animação', 'Comédia', 'Documentário', 'Ficção', 'Música'],
    // Nomes de estado, de ação, de botão ou valor gravado: código, não frase
    'src/components/PinPrompt.tsx': ['senha'],
    'src/hooks/useCatalogoDoKids.ts': ['carregando'],
    'src/hooks/useReconexao.ts': ['tela'],
    'src/pages/LiveTV.tsx': ['provedor'],
    'src/pages/Movies.tsx': ['nota', 'novo'],
    'src/pages/Series.tsx': ['nota', 'novo'],
    'src/pages/Settings.tsx': ['alto', 'normal', 'KB'],
    'src/services/a11yService.ts': ['alto', 'normal'],
    'src/services/dataReset.ts': ['perfil', 'todos'],
    'src/services/playerPrefs.ts': ['normal'],
    'src/services/reconexao.ts': ['carregando', 'pausar', 'cancelar', 'buscar', 'erro'],
};

describe('texto de tela só nas tabelas de idioma', () => {
    const achados = textosSoltos();

    it('nenhum texto em português cravado no código', () => {
        const soltos = achados.filter(a => !PERMITIDOS[a.arquivo]?.includes(a.texto)).map(a => `${a.arquivo}:${a.linha}  ${a.texto}`);
        expect(soltos).toEqual([]);
    });

    it('a lista de permitidos não tem entrada morta', () => {
        const mortas = Object.entries(PERMITIDOS).flatMap(([arquivo, textos]) =>
            textos.filter(texto => !achados.some(a => a.arquivo === arquivo && a.texto === texto)).map(texto => `${arquivo}  ${texto}`));
        expect(mortas).toEqual([]);
    });

    it('a varredura enxerga JSX, aria-label e aviso, e ignora classe, evento e console', () => {
        const codigo = `
            const Tela = () => { setAviso('Nada por aqui'); console.error('Erro ao abrir a tela');
                window.addEventListener('voltar', f);
                return <button className="voltar" aria-label="OK">Voltar</button>; };`;
        expect(textosSoltosDe(codigo).map(a => a.texto)).toEqual(['Nada por aqui', 'OK', 'Voltar']);
    });
});

describe('tabelas de idioma', () => {
    const marcadores = (frase: string) => (frase.match(/\{\w+\}/g) ?? []).sort();

    it.each(Object.entries({ en, es, de }))('%s tem as mesmas chaves e os mesmos {marcadores} do português', (_sigla, tabela) => {
        expect(Object.keys(tabela).sort()).toEqual(Object.keys(pt).sort());
        const diferentes = (Object.keys(pt) as Array<keyof typeof pt>)
            .filter(chave => marcadores(pt[chave]).join() !== marcadores(tabela[chave]).join() || tabela[chave].trim() === '');
        expect(diferentes).toEqual([]);
    });
});
