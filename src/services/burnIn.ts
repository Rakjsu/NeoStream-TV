// Proteção contra burn-in (item 78).
//
// TV OLED com o mesmo menu parado na tela por horas marca o painel. O app é
// navegado por controle: é normal alguém abrir a lista de canais e sair da
// sala. Depois de um tempo sem tecla nenhuma, a interface escurece; qualquer
// tecla traz de volta.
//
// Só vale FORA da reprodução: escurecer o filme que a pessoa está assistendo
// seria o oposto do que ela quer. O VideoPlayer marca `data-playing` no
// <html> enquanto TOCA (pausado há alguns minutos, a marca sai), e o CSS usa isso.

const KEY = 'neostream_burnin_dimmer';
const DIM_CLASS = 'app-dimmed';
const IDLE_MS = 5 * 60 * 1000;

let timer: ReturnType<typeof setTimeout> | null = null;
let installed = false;

function clearDim(): void {
    document.documentElement.classList.remove(DIM_CLASS);
}

function schedule(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        document.documentElement.classList.add(DIM_CLASS);
    }, IDLE_MS);
}

function wake(): void {
    clearDim();
    schedule();
}

/** A tela está escurecida de verdade (com vídeo tocando o CSS não escurece). */
function estaEscura(): boolean {
    const raiz = document.documentElement;
    return raiz.classList.contains(DIM_CLASS) && !raiz.hasAttribute('data-playing');
}

// Fase de captura, antes do useTVNavigation: a tecla que acorda a tela escura
// só acende. Sem isto o OK que a pessoa apertou para ver a TV também abria o
// item focado (ou, na Home, armava a saída do app).
//
// Quem SEGURA a tecla manda repetições da mesma pressão: sem engoli-las, a
// primeira acenderia a tela e a segunda já seria um Voltar de verdade.
let engolindoPressao = false;

function aoApertarTecla(e: Event): void {
    const repeticao = (e as KeyboardEvent).repeat === true;
    if (!repeticao) engolindoPressao = false;
    if (estaEscura() || (engolindoPressao && repeticao)) {
        engolindoPressao = true;
        e.stopImmediatePropagation();
        e.preventDefault();
    }
    wake();
}

export const burnIn = {
    isEnabled(): boolean {
        // Ligado por padrão: quem tem OLED é quem mais sofre e não vai
        // adivinhar que existe uma opção
        return localStorage.getItem(KEY) !== '0';
    },

    setEnabled(on: boolean): void {
        try {
            if (on) localStorage.removeItem(KEY);
            else localStorage.setItem(KEY, '0');
        } catch {
            // quota — vale só nesta sessão
        }
        if (on) this.install();
        else this.uninstall();
    },

    /**
     * Acende a tela sem tecla: o aviso de lembrete aparece dentro do #root
     * escurecido e o primeiro OK dele seria engolido pela captura acima.
     */
    acordar(): void {
        if (installed) wake();
    },

    install(): void {
        if (installed || !this.isEnabled()) return;
        installed = true;
        window.addEventListener('keydown', aoApertarTecla, true);
        window.addEventListener('mousemove', wake);
        schedule();
    },

    uninstall(): void {
        if (!installed) return;
        installed = false;
        engolindoPressao = false;
        window.removeEventListener('keydown', aoApertarTecla, true);
        window.removeEventListener('mousemove', wake);
        if (timer) clearTimeout(timer);
        timer = null;
        clearDim();
    },
};
