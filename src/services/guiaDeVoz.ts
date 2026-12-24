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

// Camadas que cobrem a tela e têm o foco só para si (ficha, perfis, PIN,
// player, busca, painéis). A de cima é a última no DOM.
const CAMADAS = [
    '.modal-backdrop', '.pm-overlay', '.pin-overlay', '.video-player-container', '.agenda-overlay',
    '.epgrid-overlay', '.gs-overlay', '.live-panel-overlay', '.guide-overlay', '.wizard-overlay',
    '.sysov-overlay', '.wrapped-overlay', '.mylist-overlay',
].join(',');
// Aviso de lembrete: fica fora do <main> e nem sempre é o último no DOM
const AVISO = '.reminder-toast';
// As telas marcam o foco de dois jeitos: `.tv-focused` e `.focused`.
const FOCADO = '.tv-focused, .focused';

function ultimoFocado(raiz: ParentNode): HTMLElement | null {
    const todos = raiz.querySelectorAll<HTMLElement>(FOCADO);
    return todos[todos.length - 1] ?? null;
}

/**
 * Várias telas guardam um foco velho no DOM (a página, quando o foco foi para
 * o menu; o cartão, quando a ficha abre por cima): o último do documento não
 * é o da zona ativa. Ordem: camada de cima, menu lateral com o foco, página.
 * Camada aberta sem foco calada: ler o que está por baixo seria enganar.
 */
function focadoDaZonaAtiva(): HTMLElement | null {
    // Ficha fechando (animação de saída) ainda está no DOM, mas já não tem o foco
    const camadas = Array.from(document.querySelectorAll<HTMLElement>(CAMADAS)).filter(c => !c.classList.contains('closing'));
    if (camadas.length) return ultimoFocado(camadas[camadas.length - 1]);
    const menu = document.querySelector('.sidebar-focused');
    if (menu) return ultimoFocado(menu);
    return ultimoFocado(document.querySelector('main') ?? document);
}

/** Texto visível do elemento, com espaço entre nós vizinhos ("NOVO" + "8.4"). */
function textoVisivel(el: Element): string {
    const partes: string[] = [];
    const andador = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let no = andador.nextNode(); no; no = andador.nextNode()) {
        // Ícone decorativo (✓, +, ▶) marcado com aria-hidden não é falado
        const oculto = no.parentElement?.closest('[aria-hidden="true"]');
        if (oculto && el.contains(oculto)) continue;
        partes.push(no.nodeValue ?? '');
    }
    return partes.join(' ');
}

function textoDoFocado(): string {
    // O aviso está acima de tudo: a fala é o aviso inteiro (programa e canal)
    const aviso = document.querySelector<HTMLElement>(AVISO);
    const alvo = aviso ?? focadoDaZonaAtiva();
    if (!alvo) return '';
    if (aviso) return textoVisivel(aviso).replace(/\s+/g, ' ').trim().slice(0, LIMITE_DE_TEXTO);
    // Em Configurações o foco é só o valor ("Ligado"): a fala precisa do rótulo
    // No Login o rótulo fica fora da caixa focada ("Servidor", "Senha"); o valor
    // digitado é <input>, não texto, então a senha nunca é lida
    const linha = alvo.closest('.settings-row') ?? alvo.closest('.login-field');
    const texto = alvo.getAttribute('aria-label') ?? '';
    const lido = linha ? textoVisivel(linha) : (texto || textoVisivel(alvo));
    return lido.replace(/\s+/g, ' ').trim().slice(0, LIMITE_DE_TEXTO);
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
        // Sem foco achado, limpa: o texto velho falaria de uma tela que já saiu
        area.textContent = texto;
    }, ESPERA_MS);
}
