// Roda depois do afterEach de CADA arquivo de teste (os hooks "after" do
// vitest vêm na ordem inversa: o do arquivo primeiro, este por último).
//
// TV ao vivo, Filmes, Séries e a Home pintam o cache de boot e gravam de volta
// a lista que a API devolveu (writeCatalog). Num teste, a carga da tela
// desmontada pelo cleanup ainda termina DEPOIS dele — e, se terminar depois
// do installFakeStorage do teste seguinte, grava a lista deste teste no
// armazenamento do próximo, que abre pintando a lista errada. Foi isso que
// deixou o anel de foco (T126), a ficha de Séries Recentes (T135) e a barra
// A-Z de Séries (T023) falhando 1 em 5 a 1 em 20.
//
// As cargas dos testes resolvem com promessas já prontas (mockResolvedValue),
// então esvaziar a fila de microtarefas basta — sem setTimeout, que um
// arquivo com vi.useFakeTimers() deixaria parado.
import { afterEach } from 'vitest';

afterEach(async () => {
    for (let volta = 0; volta < 50; volta++) await Promise.resolve();
});

// O `waitFor` volta assim que o DOM muda, mas o useTVNavigation troca o ouvinte
// de teclas num effect, que o React roda um instante DEPOIS. Com a máquina
// carregada, a primeira tecla após o waitFor caía no ouvinte anterior e se
// perdia: o anel ficava um passo atrás (Alfa no lugar do Golf, T126) e a lista
// de episódios não ganhava foco (T135). Um act vazio depois de cada espera roda
// os effects pendentes, em todos os testes, sem depender de cada um lembrar.
if (typeof document !== 'undefined') {
    const { act, configure, getConfig } = await import('@testing-library/react');
    const esperaOriginal = getConfig().asyncWrapper;
    configure({
        asyncWrapper: async callback => {
            const resultado = await esperaOriginal(callback);
            await act(async () => { /* só roda os effects pendentes */ });
            return resultado;
        },
    });
}
