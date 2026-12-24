// @vitest-environment jsdom
//
// Lembrete por cima do Guia do controle, do Diagnóstico e do Backup por QR:
// o aviso assume a zona 'overlay', mas estas três telas ouviam o controle
// mesmo assim. O OK em "Assistir agora" também fechava o guia (ou disparava a
// medição de latência) e o Voltar do aviso fechava a tela de baixo.
//
// Cada tela é montada DE VERDADE dentro de um FocusContext e a tecla é
// disparada como a TV dispara. Em 'overlay' nada acontece; em 'content', age.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import type { ReactElement } from 'react';
import { RemoteGuide } from './RemoteGuide';
import { WrappedOverlay } from './WrappedOverlay';
import { DiagnosticsOverlay, QrBackupOverlay } from './SystemOverlays';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import * as diagnostics from '../services/diagnostics';

beforeAll(() => {
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function emZona(zona: FocusZone, filho: ReactElement) {
    return render(
        <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => { /* não interessa */ } }}>
            {filho}
        </FocusContext.Provider>
    );
}

function tecla(keyCode: number) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode, bubbles: true, cancelable: true }));
    });
}
const OK = 13;
const BAIXO = 40;
const VOLTAR = 10009;

const CASOS: Array<{ nome: string; montar: (acao: () => void) => void }> = [
    { nome: 'Guia do controle', montar: acao => { emZona('overlay', <RemoteGuide onClose={acao} />); } },
    {
        nome: 'Diagnóstico',
        montar: acao => {
            // O OK da primeira ação mede a latência: também é "agir" por baixo
            vi.spyOn(diagnostics, 'measureProviderLatency').mockImplementation(async () => { acao(); return { ms: 1 }; });
            emZona('overlay', <DiagnosticsOverlay onClose={acao} />);
        },
    },
    { nome: 'Backup por QR', montar: acao => { emZona('overlay', <QrBackupOverlay onClose={acao} />); } },
    { nome: 'Retrospectiva', montar: acao => { emZona('overlay', <WrappedOverlay onClose={acao} />); } },
];

describe('com o aviso de lembrete na tela, a tela de sistema de baixo não ouve o controle', () => {
    for (const caso of CASOS) {
        it(`${caso.nome}: OK, ↓ e Voltar não fazem nada em 'overlay'`, () => {
            const acao = vi.fn();
            caso.montar(acao);

            tecla(BAIXO);
            tecla(OK);
            tecla(VOLTAR);

            expect(acao).not.toHaveBeenCalled();
        });
    }

    it.each([
        ['Guia do controle', <RemoteGuide key="g" onClose={() => undefined} />],
        ['Diagnóstico', <DiagnosticsOverlay key="d" onClose={() => undefined} />],
        ['Backup por QR', <QrBackupOverlay key="q" onClose={() => undefined} />],
        ['Retrospectiva', <WrappedOverlay key="w" onClose={() => undefined} />],
    ])('%s: em \'content\' o Voltar fecha', (_nome, tela) => {
        const fechar = vi.fn();
        const comFechar = { ...tela, props: { ...tela.props, onClose: fechar } } as ReactElement;
        emZona('content', comFechar);

        tecla(VOLTAR);

        expect(fechar).toHaveBeenCalled();
    });
});
