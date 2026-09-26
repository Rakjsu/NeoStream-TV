// @vitest-environment jsdom
//
// 🔴 A bolinha da barra de progresso só aparecia no :hover (T006).
//
// A TV não tem ponteiro: `:hover` nunca acontece. O VideoPlayer.css escondia o
// marcador de posição (.progress-handle, 14 px) com opacity 0 e a ÚNICA regra
// que o acendia era `.progress-container:hover .progress-handle`. Quem sobe
// com ↑ para a barra e pula com ←→ (seek por D-pad, item 37) via só o
// preenchimento mudando de largura, a três metros de distância.
//
// E havia um segundo defeito escondido atrás do primeiro: no foco da barra o
// player aplicava `transform: scaleY(1.6)` na .progress-bar — que é o PAI da
// bolinha. Acesa, ela sairia oval (esticada 1,6× na vertical).
//
// O teste monta o VideoPlayer DE VERDADE (VOD com duração conhecida), carrega
// TODAS as folhas de `src/` nas duas ordens (o resultado não pode depender de
// como o Vite concatena), sobe para a barra com ↑ e confere o estilo computado:
//  - a bolinha acende, grande o bastante para 10 pés, redonda na tela e com um
//    aro escuro em volta (a sombra da regra de mouse não conta como aro);
//  - a barra focada continua tão grossa quanto antes (5 px × 1,6 = 8 px): tirar
//    o scaleY não pode apagar o sinal de foco da barra;
//  - no alto contraste, a bolinha ganha o amarelo do modo e um aro PRETO;
//  - ↓ devolve o foco aos botões e a bolinha volta a sumir.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { FocusContext } from '../../contexts/FocusContext';
import { VideoPlayer } from './VideoPlayer';

// Sob jsdom o import.meta.url é http: o caminho parte do cwd (raiz do projeto).
const SRC = path.resolve('src');

function folhasDeEstilo(dir: string): string[] {
    return readdirSync(dir).flatMap(nome => {
        const completo = path.join(dir, nome);
        if (statSync(completo).isDirectory()) return folhasDeEstilo(completo);
        return nome.endsWith('.css') ? [completo] : [];
    }).sort();
}

const FOLHAS = folhasDeEstilo(SRC);

let estilos: HTMLStyleElement[] = [];

/** Troca as folhas do documento. Folha que o jsdom não entende falha ALTO. */
function carregarFolhas(ordem: string[]): void {
    for (const s of estilos) s.remove();
    estilos = ordem.map(caminho => {
        const el = document.createElement('style');
        el.textContent = readFileSync(caminho, 'utf-8');
        document.head.appendChild(el);
        if ((el.sheet?.cssRules.length ?? 0) === 0) {
            throw new Error(`o jsdom não leu ${path.relative(SRC, caminho)} — o teste estaria medindo sem ela`);
        }
        return el;
    });
}

const ORDENS: Array<[string, string[]]> = [
    ['ordem alfabética', FOLHAS],
    ['ordem invertida', [...FOLHAS].reverse()],
];

/** Duração do filme falso (s). Sem duração > 0 o ↑ não sobe para a barra. */
const DURACAO = 600;

/** Espessura da barra focada ANTES do conserto: 5 px × scaleY(1.6). */
const BARRA_FOCADA_PX = 8;

const tecla = (key: string, keyCode: number) =>
    act(() => { fireEvent.keyDown(window, { key, keyCode }); });

function unico(seletor: string): HTMLElement {
    const achados = document.querySelectorAll<HTMLElement>(seletor);
    expect(achados.length, `esperava exatamente 1 "${seletor}" na tela`).toBe(1);
    return achados[0];
}

const px = (valor: string): number => {
    const m = /^(-?\d+(?:\.\d+)?)px$/.exec(valor.trim());
    if (!m) throw new Error(`esperava um valor em px, veio "${valor}"`);
    return Number(m[1]);
};

/** Quanto o `transform` de UM elemento o estica na vertical. Função desconhecida falha ALTO. */
function escalaVerticalDe(el: HTMLElement): number {
    const t = getComputedStyle(el).transform.trim();
    if (!t || t === 'none') return 1;
    let escala = 1;
    for (const [, fn, args] of t.matchAll(/([a-zA-Z0-9]+)\(([^)]*)\)/g)) {
        const nums = args.split(',').map(a => Number(a.trim()));
        if (fn === 'scaleY') escala *= nums[0];
        else if (fn === 'scale') escala *= nums.length > 1 ? nums[1] : nums[0];
        else if (fn === 'translate' || fn === 'translateX' || fn === 'translateY') { /* não estica */ }
        else throw new Error(`transform "${t}" em .${el.className} — o teste não sabe medir "${fn}"`);
    }
    return escala;
}

/**
 * Quanto os ANCESTRAIS de `el` (até a .progress-container) o esticam na
 * vertical — não dá para dizer "está redonda" medindo sem eles.
 */
function escalaVerticalDosPais(el: HTMLElement): number {
    let escala = 1;
    for (let p = el.parentElement; p; p = p.parentElement) {
        escala *= escalaVerticalDe(p);
        if (p.classList.contains('progress-container')) break;
    }
    return escala;
}

/** Altura com que o elemento aparece na tela: a própria × o que ele e os pais esticam. */
const alturaNaTela = (el: HTMLElement): number =>
    px(getComputedStyle(el).height) * escalaVerticalDe(el) * escalaVerticalDosPais(el);

type Cor = { r: number; g: number; b: number; a: number };

function cor(txt: string): Cor | null {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(txt);
    if (hex) {
        const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
        return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
    }
    const fn = /^rgba?\(([^)]*)\)$/i.exec(txt);
    if (fn) {
        const [r, g, b, a = 1] = fn[1].split(',').map(n => Number(n.trim()));
        return { r, g, b, a };
    }
    return null;
}

/**
 * Os aros de um box-shadow: camadas sem deslocamento e sem desfoque, com
 * espalhamento — o contorno sólido em volta da bolinha. Camada que o teste
 * não sabe ler falha ALTO.
 */
function aros(boxShadow: string): Array<{ espessura: number; cor: Cor }> {
    const camadas: string[] = [];
    let nivel = 0;
    let atual = '';
    for (const ch of boxShadow) {
        if (ch === '(') nivel++;
        if (ch === ')') nivel--;
        if (ch === ',' && nivel === 0) { camadas.push(atual); atual = ''; } else atual += ch;
    }
    camadas.push(atual);
    return camadas.map(c => c.trim()).filter(c => c && c !== 'none').flatMap(camada => {
        const corTxt = /(rgba?\([^)]*\)|#[0-9a-f]{3,6})/i.exec(camada)?.[1] ?? '';
        const c = cor(corTxt);
        const medidas = camada.replace(corTxt, '').trim().split(/\s+/).map(v => (v === '0' ? 0 : px(v)));
        if (!c || medidas.length < 2) throw new Error(`o teste não sabe ler a sombra "${camada}"`);
        const [dx, dy, desfoque = 0, espalha = 0] = medidas;
        return dx === 0 && dy === 0 && desfoque === 0 && espalha > 0 ? [{ espessura: espalha, cor: c }] : [];
    });
}

/** Aro escuro e visível: pelo menos 2 px, quase preto, pelo menos meio opaco. */
const aroEscuro = (a: { espessura: number; cor: Cor }) =>
    a.espessura >= 2 && a.cor.a >= 0.5 && Math.max(a.cor.r, a.cor.g, a.cor.b) <= 40;

function Filme() {
    return (
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => {} }}>
            <VideoPlayer
                src="http://provedor.invalid/movie/1.mp4"
                title="Filme 1"
                contentType="movie"
                onClose={() => {}}
            />
        </FocusContext.Provider>
    );
}

/** Monta o filme e anuncia a duração como o <video> faz (durationchange). */
function abrirFilme(): void {
    render(<Filme />);
    const video = unico('video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { configurable: true, get: () => DURACAO });
    act(() => { video.dispatchEvent(new Event('durationchange')); });
    // A barra só existe para VOD: sem ela o teste não mede nada
    unico('.progress-container .progress-handle');
}

beforeAll(() => {
    // jsdom não implementa scrollIntoView/scrollTo
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

beforeEach(() => {
    installFakeStorage();
    vi.useFakeTimers();
    // jsdom não implementa mídia; o player só precisa que as chamadas existam.
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
});

afterEach(() => {
    cleanup();
    for (const s of estilos) s.remove();
    estilos = [];
    delete document.documentElement.dataset.contrast;
    delete document.documentElement.dataset.playing;
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe.each(ORDENS)('seek por D-pad: a bolinha marca a posição (%s)', (_nome, ordem) => {
    it('↑ na barra acende a bolinha — grande, redonda e com aro escuro; ↓ apaga', () => {
        abrirFilme();
        carregarFolhas(ordem);
        const bolinha = unico('.progress-handle');
        const barra = unico('.progress-bar');

        // Controle: com o foco nos botões a bolinha fica escondida (como antes)
        expect(getComputedStyle(bolinha).opacity).toBe('0');
        expect(aros(getComputedStyle(bolinha).boxShadow).filter(aroEscuro), 'a regra de mouse já tinha aro?').toEqual([]);

        tecla('ArrowUp', 38);
        unico('.progress-container.seek-focused');

        const s = getComputedStyle(bolinha);
        expect(s.opacity, 'barra focada pelo D-pad e a bolinha continua invisível').toBe('1');

        // Legível de 3 m: 14 px é tamanho de mouse
        const largura = px(s.width);
        expect(largura, 'bolinha pequena demais para a TV').toBeGreaterThanOrEqual(20);

        // Redonda de verdade: nem ela nem um pai (a .progress-bar) a estica na vertical
        expect(alturaNaTela(bolinha), 'a bolinha sai oval na tela').toBe(largura);

        // Aro escuro em volta, para se destacar do preenchimento claro
        expect(aros(s.boxShadow).some(aroEscuro), `sem aro escuro na bolinha: "${s.boxShadow}"`).toBe(true);

        // A barra focada continua tão grossa quanto antes do conserto
        expect(alturaNaTela(barra), 'a barra focada perdeu a espessura de foco').toBeCloseTo(BARRA_FOCADA_PX, 5);

        // ←→ pulam: a bolinha acompanha o alvo do pulo
        const antes = bolinha.style.left;
        tecla('ArrowRight', 39);
        expect(bolinha.style.left, 'a bolinha não andou com o pulo').not.toBe(antes);
        expect(getComputedStyle(bolinha).opacity).toBe('1');

        // ↓ volta para os botões: a bolinha some de novo
        tecla('ArrowDown', 40);
        expect(document.querySelector('.progress-container.seek-focused')).toBeNull();
        expect(getComputedStyle(bolinha).opacity).toBe('0');
    });

    it('alto contraste: a bolinha acesa ganha o amarelo do modo e um aro preto', () => {
        document.documentElement.dataset.contrast = 'alto';
        abrirFilme();
        carregarFolhas(ordem);
        const bolinha = unico('.progress-handle');

        tecla('ArrowUp', 38);
        unico('.progress-container.seek-focused');

        const s = getComputedStyle(bolinha);
        expect(s.opacity, 'no alto contraste a bolinha continua invisível').toBe('1');
        // O amarelo do anel de foco do alto contraste (theme.css)
        expect(s.backgroundColor).toBe('rgb(255, 230, 0)');
        // Aro PRETO e opaco: a translucidez do modo normal some no amarelo
        const pretos = aros(s.boxShadow).filter(a =>
            a.espessura >= 2 && a.cor.a === 1 && a.cor.r === 0 && a.cor.g === 0 && a.cor.b === 0);
        expect(pretos.length, `sem aro preto na bolinha do alto contraste: "${s.boxShadow}"`).toBeGreaterThan(0);
        expect(alturaNaTela(bolinha)).toBe(px(s.width));
    });
});
