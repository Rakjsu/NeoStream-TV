// Guia de Voz da TV (item 97).
//
// O foco do app é só uma classe CSS (`.tv-focused`): o leitor de tela da
// Samsung não sabe que o canal ou o botão mudou, e quem não enxerga a tela
// andava pelo app em silêncio. Com o Guia de Voz ligado, depois de cada tecla
// o texto do elemento focado vai para uma região `aria-live` invisível, que o
// leitor fala (aria-live existe desde o Tizen 4). Desligado, não custa nada:
// nem região, nem timer.

const ID_DA_REGIAO = 'ns-guia-de-voz';
/** Depois do render: a tecla muda o estado e o `.tv-focused` novo só existe no frame seguinte. */
const ESPERA_MS = 150;
const LIMITE_DE_TEXTO = 200;

interface TvInfoDaSamsung {
    getMenuValue: (chave: unknown) => unknown;
    TvInfoMenuKey?: { VOICE_GUIDE_KEY?: unknown };
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** A chave "Guia de Voz" do menu da TV. Fora da TV (ou sem o privilégio) é sempre falso. */
export function guiaDeVozLigado(): boolean {
    try {
        const tvinfo = (window as unknown as { webapis?: { tvinfo?: TvInfoDaSamsung } }).webapis?.tvinfo;
        const chave = tvinfo?.TvInfoMenuKey?.VOICE_GUIDE_KEY;
        if (!tvinfo || chave === undefined) return false;
        return /^(on|1|true)$/i.test(String(tvinfo.getMenuValue(chave)));
    } catch {
        return false;
    }
}

function regiao(): HTMLElement {
    let el = document.getElementById(ID_DA_REGIAO);
    if (!el) {
        el = document.createElement('div');
        el.id = ID_DA_REGIAO;
        el.setAttribute('aria-live', 'assertive');
        el.setAttribute('aria-atomic', 'true');
        // Invisível para os olhos, presente para o leitor (display:none seria ignorado)
        el.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
        document.body.appendChild(el);
    }
    return el;
}

/**
 * Pode haver mais de um `.tv-focused` na tela (a sidebar e a página, uma
 * página e o modal por cima). O que vem por cima é montado depois no DOM:
 * o último é o da zona ativa.
 */
function textoDoFocado(): string {
    const focados = document.querySelectorAll<HTMLElement>('.tv-focused');
    const alvo = focados[focados.length - 1];
    if (!alvo) return '';
    const texto = alvo.getAttribute('aria-label') || alvo.textContent || '';
    return texto.replace(/\s+/g, ' ').trim().slice(0, LIMITE_DE_TEXTO);
}

/** Chamada a cada tecla de navegação: lê o elemento focado, se o Guia de Voz estiver ligado. */
export function lerFocado(): void {
    if (!guiaDeVozLigado()) return;
    // A região existe ANTES do texto: criada junto com ele, o leitor não a anuncia
    const area = regiao();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        const texto = textoDoFocado();
        if (texto) area.textContent = texto;
    }, ESPERA_MS);
}
