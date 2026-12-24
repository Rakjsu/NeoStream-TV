// TV Navigation Hook - Handles D-pad navigation for Smart TVs

import { useEffect, useCallback } from 'react';
import { lerFocado } from '../services/guiaDeVoz';

// Key codes for TV remotes
const TV_KEYS = {
    // Arrow keys
    UP: ['ArrowUp', '38'],
    DOWN: ['ArrowDown', '40'],
    LEFT: ['ArrowLeft', '37'],
    RIGHT: ['ArrowRight', '39'],

    // Action keys - Samsung OK button uses 13, 29443, or space (32)
    ENTER: ['Enter', '13', '29443', ' ', '32', 'Select'],
    BACK: ['Backspace', 'XF86Back', '10009', '8', '461'], // Samsung, LG, etc.

    // Media keys
    PLAY: ['MediaPlayPause', '415'],
    PAUSE: ['MediaPause', '19'],
    STOP: ['MediaStop', '413'],

    // Color keys (Samsung/LG)
    RED: ['ColorF0Red', '403'],
    GREEN: ['ColorF1Green', '404'],
    YELLOW: ['ColorF2Yellow', '405'],
    BLUE: ['ColorF3Blue', '406'],

    // GUIA e INFO do controle Samsung. O código numérico NÃO está aqui de
    // propósito: muda de modelo para modelo, então o App pergunta à TV, em
    // tempo de execução, por tizen.tvinputdevice.getKey(nome).code e o guarda
    // com `aprenderCodigoDaTecla`. O nome (event.key) é a segunda via.
    GUIDE: ['Guide'],
    INFO: ['Info'],

    // CH+/CH− (427/428 no Tizen, registradas em App.tsx como 'ChannelUp'/
    // 'ChannelDown') e PageUp/PageDown do teclado: paginam listas longas.
    // 'MediaChannelUp' fica pela convenção do player e da grade de filmes.
    PAGE_UP: ['ChannelUp', 'MediaChannelUp', 'PageUp', '427', '33'],
    PAGE_DOWN: ['ChannelDown', 'MediaChannelDown', 'PageDown', '428', '34'],
};

type Direction = 'up' | 'down' | 'left' | 'right';
type TVAction = 'enter' | 'back' | 'play' | 'pause' | 'stop' | 'red' | 'green' | 'yellow' | 'blue' | 'guide' | 'info';

/** Guarda o código que a própria TV informou para GUIA/INFO (ver TV_KEYS). */
export function aprenderCodigoDaTecla(tecla: 'Guide' | 'Info', codigo: unknown): void {
    if (typeof codigo !== 'number' || !Number.isInteger(codigo) || codigo <= 0) return;
    const lista = tecla === 'Guide' ? TV_KEYS.GUIDE : TV_KEYS.INFO;
    const texto = String(codigo);
    if (!lista.includes(texto)) lista.push(texto);
}
type TizenHardwareKeyEvent = Event & { keyName?: string };

interface UseTVNavigationOptions {
    onNavigate?: (direction: Direction) => void;
    onAction?: (action: TVAction) => void;
    onBack?: () => void;
    /**
     * @param fromInput true quando o OK veio de DENTRO de um campo de texto —
     * nesse caso o hook já fechou o teclado nativo, e reabrir a busca aqui
     * refocaria o input, deixando o IME do Tizen piscando num loop sem saída.
     */
    onEnter?: (fromInput?: boolean) => void;
    /**
     * CH+ ('up') / CH− ('down'): salto de uma página na lista da tela.
     * Opcional e separado do onAction de propósito: só quem passa este
     * callback consome a tecla (preventDefault) — o player e a grade de
     * filmes têm listener próprio de CH± e continuam intocados.
     */
    onPage?: (direction: 'up' | 'down') => void;
    enabled?: boolean;
}

// Uma tecla de controle chega por DUAS fontes e nem sempre pelas duas: em TV
// real o `event.key` costuma vir 'Unidentified' (ou vazio) e quem identifica a
// tecla e o `keyCode`. O codigo antigo era `event.key || String(keyCode)`, ou
// seja, o keyCode so era consultado quando o key vinha VAZIO — com
// 'Unidentified' o fallback nunca rodava e a tecla se perdia.
//
// Aqui as duas fontes sao testadas, cada uma contra o tipo certo de codigo:
// nome contra nome ('ArrowUp'), numero contra numero ('38'). Cruzar os dois
// era o que fazia o digito '8' do teclado numerico virar Voltar (keyCode 8 do
// Backspace esta na lista do BACK).
const ehNumero = (codigo: string) => /^\d+$/.test(codigo);

const matchKey = (event: Pick<KeyboardEvent, 'key' | 'keyCode'>, codes: string[]): boolean => {
    const nome = event.key;
    if (nome && nome !== 'Unidentified' && codes.some(c => !ehNumero(c) && c === nome)) return true;
    const numero = String(event.keyCode);
    return event.keyCode > 0 && codes.some(c => ehNumero(c) && c === numero);
};

// Teclado nativo da TV (IME): "Concluído" manda keyCode 65376 e "Cancelar"
// 65385 (documentação Samsung, Keyboard/IME), com event.key 'Unidentified'.
// O app é quem tem de tirar o foco do campo; sem isto as setas ficavam mortas.
const TECLA_CONCLUIDO = ['65376'];
const TECLA_CANCELAR = ['65385'];

/**
 * Tecla que, DENTRO de um campo de texto, fecha o teclado: OK, Concluído,
 * Cancelar e as de Voltar. Para os onKeyDown próprios dos campos (Login e
 * chave TMDB), onde o hook está desligado ou não pode decidir sozinho.
 */
export function teclaFechaCampo(event: Pick<KeyboardEvent, 'key' | 'keyCode'>): boolean {
    return event.key === 'Done' || event.key === 'Go' || event.key === 'Escape' ||
        matchKey(event, ['Enter', '13', '29443', 'Select', '10009', '461', 'XF86Back', ...TECLA_CONCLUIDO, ...TECLA_CANCELAR]);
}

const TECLAS_QUE_MEXEM_O_FOCO = [
    TV_KEYS.UP, TV_KEYS.DOWN, TV_KEYS.LEFT, TV_KEYS.RIGHT,
    TV_KEYS.PAGE_UP, TV_KEYS.PAGE_DOWN, TV_KEYS.ENTER, TV_KEYS.BACK,
    TV_KEYS.GUIDE, TV_KEYS.INFO,
];

/** Quanto tempo o elemento focado fica "apertado" depois do OK. */
const PRESSIONADO_MS = 140;

/**
 * Pisca o elemento focado ao receber OK. Sem isto, a TV nao dava sinal nenhum
 * de que a tecla foi lida: numa acao que demora (abrir ficha, carregar canal)
 * o usuario aperta OK de novo achando que nao pegou — e a segunda leitura vai
 * parar na tela seguinte.
 *
 * Marca TODOS os `.tv-focused` porque so o componente sabe qual e a zona ativa;
 * na pratica cada pagina condiciona a classe a sua area de foco, entao e um so.
 */
function piscarFocado(): void {
    const focados = document.querySelectorAll<HTMLElement>('.tv-focused');
    focados.forEach((el) => {
        el.classList.remove('ns-pressed');
        // Reinicia a animacao quando o OK vem duas vezes seguidas: sem ler o
        // offsetWidth o navegador junta remove+add num frame so e nada pisca.
        void el.offsetWidth;
        el.classList.add('ns-pressed');
        window.setTimeout(() => el.classList.remove('ns-pressed'), PRESSIONADO_MS);
    });
}

// A tecla que está sendo tratada é auto-repeat (OK segurado)? Lido de dentro de
// onEnter por quem não pode agir em repetição (ex.: alternar uma permissão).
let teclaEmRepeticao = false;
export function teclaAtualRepete(): boolean {
    return teclaEmRepeticao;
}

export function useTVNavigation(options: UseTVNavigationOptions = {}) {
    const { onNavigate, onAction, onBack, onEnter, onPage, enabled = true } = options;

    const handleKeyDown = useCallback((event: KeyboardEvent) => {
        if (!enabled) return;
        teclaEmRepeticao = event.repeat === true;

                // Ignore events if user is currently focused on an input/textarea
        // This allows the native TV keyboard (IME) to handle Backspace, Left, Right, etc.
        const target = event.target as HTMLElement;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
            // Dentro de input, espaço (32) é TEXTO — só Enter/OK de verdade
            // fecha o teclado (buscar "ESPN 2" precisa do espaço)
            if (matchKey(event, TECLA_CANCELAR)) {
                // Cancelar do teclado: só fecha, não é pedido de Voltar da tela
                event.preventDefault();
                event.stopPropagation();
                target.blur();
                return;
            }
            if (matchKey(event, ['Enter', '13', '29443', 'Select', ...TECLA_CONCLUIDO])) {
                event.preventDefault();
                event.stopPropagation();
                target.blur();
                onEnter?.(true);
                onAction?.('enter');
                return;
            }

            // If the user presses the 'Return' / 'Back' button on the TV remote while editing, 
            // we should blur the input to hide the virtual keyboard and restore TV navigation.
            // 10009 (Tizen Back), 461 (WebOS Back), XF86Back (Generic), Escape
            // sao a tecla VOLTAR de verdade: sempre saem do campo.
            // Backspace (key 'Backspace' / keyCode 8) e a tecla de APAGAR: so sai
            // com o campo ja vazio — com texto, o evento passa batido e o campo
            // apaga a letra. O auto-repeat (quem segura a tecla pra limpar tudo)
            // tambem nao sai: senao o repeat seguinte ao esvaziar levaria a tela.
            const ehApagar = matchKey(event, ['Backspace', '8']);
            const sai = ehApagar
                ? !event.repeat && (target as HTMLInputElement).value === ''
                : matchKey(event, TV_KEYS.BACK) || event.key === 'Escape';
            if (sai) {
                event.preventDefault();
                event.stopPropagation();
                target.blur();
                onBack?.();
                onAction?.('back');
            }
            return;
        }

        // Guia de Voz da TV: o foco é só uma classe CSS, então o leitor de
        // tela precisa ser avisado de onde ele foi parar
        if (TECLAS_QUE_MEXEM_O_FOCO.some(codes => matchKey(event, codes))) lerFocado();

        // Navigation
        if (matchKey(event, TV_KEYS.UP)) {
            if (onNavigate) { event.preventDefault(); onNavigate('up'); }
        } else if (matchKey(event, TV_KEYS.DOWN)) {
            if (onNavigate) { event.preventDefault(); onNavigate('down'); }
        } else if (matchKey(event, TV_KEYS.LEFT)) {
            if (onNavigate) { event.preventDefault(); onNavigate('left'); }
        } else if (matchKey(event, TV_KEYS.RIGHT)) {
            if (onNavigate) { event.preventDefault(); onNavigate('right'); }
        }
        // Página (CH±)
        else if (matchKey(event, TV_KEYS.PAGE_UP)) {
            if (onPage) { event.preventDefault(); onPage('up'); }
        } else if (matchKey(event, TV_KEYS.PAGE_DOWN)) {
            if (onPage) { event.preventDefault(); onPage('down'); }
        }
        // Actions
        else if (event.repeat && (matchKey(event, TV_KEYS.ENTER) || matchKey(event, TV_KEYS.RED)
            || matchKey(event, TV_KEYS.GREEN) || matchKey(event, TV_KEYS.YELLOW) || matchKey(event, TV_KEYS.BLUE)
            || matchKey(event, TV_KEYS.GUIDE) || matchKey(event, TV_KEYS.INFO))) {
            // Segurar OK ou uma tecla colorida repete o keydown: cada repetição
            // valia como um novo toque e confirmava sozinha o "aperte de novo"
            // de ações sem volta (🔴 remover playlist, restaurar ponto, Sair)
            if (onEnter || onAction) event.preventDefault();
        }
        else if (matchKey(event, TV_KEYS.ENTER)) {
            if (onEnter || onAction) {
                event.preventDefault();
                piscarFocado();
                onEnter?.();
                onAction?.('enter');
            }
        } else if (matchKey(event, TV_KEYS.BACK)) {
            if (onBack || onAction) {
                event.preventDefault();
                onBack?.();
                onAction?.('back');
            }
        }
        // Media
        else if (matchKey(event, TV_KEYS.PLAY)) {
            if (onAction) { event.preventDefault(); onAction('play'); }
        } else if (matchKey(event, TV_KEYS.PAUSE)) {
            if (onAction) { event.preventDefault(); onAction('pause'); }
        } else if (matchKey(event, TV_KEYS.STOP)) {
            if (onAction) { event.preventDefault(); onAction('stop'); }
        }
        // Color keys (atalhos por página)
        else if (matchKey(event, TV_KEYS.RED)) {
            if (onAction) { event.preventDefault(); onAction('red'); }
        } else if (matchKey(event, TV_KEYS.GREEN)) {
            if (onAction) { event.preventDefault(); onAction('green'); }
        } else if (matchKey(event, TV_KEYS.YELLOW)) {
            if (onAction) { event.preventDefault(); onAction('yellow'); }
        } else if (matchKey(event, TV_KEYS.BLUE)) {
            if (onAction) { event.preventDefault(); onAction('blue'); }
        }
        // GUIA e INFO (o repeat já foi engolido acima: segurar não abre e fecha)
        else if (matchKey(event, TV_KEYS.GUIDE)) {
            if (onAction) { event.preventDefault(); onAction('guide'); }
        } else if (matchKey(event, TV_KEYS.INFO)) {
            if (onAction) { event.preventDefault(); onAction('info'); }
        }
    }, [enabled, onNavigate, onAction, onBack, onEnter, onPage]);

    useEffect(() => {
        // Custom handler for Tizen hardware 'back' key when keyboard is open
        const handleTizenHwKey = (e: TizenHardwareKeyEvent) => {
            if (e.keyName === 'back' || e.keyName === 'Return') {
                const active = document.activeElement as HTMLElement;
                if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
                    active.blur();
                    // Let TV close the keyboard
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('tizenhwkey', handleTizenHwKey as EventListener);

        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('tizenhwkey', handleTizenHwKey as EventListener);
        };
    }, [handleKeyDown]);
}
