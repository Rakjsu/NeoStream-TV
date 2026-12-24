// Mede o tempo de uma sessão de reprodução (montagem → desmontagem ou troca
// de conteúdo) e registra no usageStats. Tempo de parede — lite de propósito —,
// mas o vídeo PAUSADO não conta: o tique de 1 min descarta o minuto em que o
// <video> está parado (erro de até 1 min por pausa, aceito para não acoplar o
// hook ao player).
//
// ⏱️ Grava a cada minuto, não só no fim. Numa TV, o jeito normal de parar de
// assistir é desligar no controle: o React não desmonta nada, o processo
// simplesmente morre. Gravando só na limpeza do efeito, a sessão inteira — as
// três horas de futebol — nunca chegava ao usageStats, e quem paga são a
// Retrospectiva, o ranking da Home e o painel das Configurações. É o mesmo
// raciocínio do progresso de reprodução, que o VideoPlayer já salva a cada 5 s.

import { useEffect } from 'react';
import { usageStats, type UsageKind } from '../services/usageStats';

/** De quanto em quanto tempo o acumulado vira estatística. */
const FLUSH_MS = 60_000;
/** Teto de um trecho: o intervalo é de 60 s, então mais que isso é salto do
 *  relógio ou suspensão que não avisou — nunca tempo assistido. */
const TRECHO_MAX_S = 90;

export function useWatchSession(kind: UsageKind, name: string): void {
    useEffect(() => {
        if (!name) return;
        let marco = Date.now();
        // Depois do primeiro marco, o que vem é CONTINUAÇÃO: sem isto, o piso
        // de 15 s do `record` comeria o rabo de toda sessão (74 s → 60 s), e o
        // ranking passaria a mentir pra menos em silêncio.
        let jaGravou = false;
        const flush = () => {
            const agora = Date.now();
            const bruto = (agora - marco) / 1000;
            marco = agora; // sem isto, cada marco recontaria tudo desde o início
            // Relógio que andou para trás: nada a gravar (e a conta recomeça daqui)
            if (bruto < 0) return;
            const decorrido = Math.min(bruto, TRECHO_MAX_S);
            usageStats.record(kind, name, decorrido, jaGravou);
            if (decorrido >= 1) jaGravou = true;
        };
        // A TV manda o app pro segundo plano antes de suspender: é a última
        // chance de gravar sem perder o minuto corrente.
        // Na volta, o tempo com a tela apagada (a noite com a TV desligada) não
        // é tempo assistido: a conta recomeça agora
        const aoEsconder = () => {
            if (document.visibilityState === 'hidden') flush();
            else marco = Date.now();
        };
        // Escondido não conta: se a TV não suspende o JS, o intervalo seguiria
        // gravando 60 s por minuto de tela apagada
        const timer = window.setInterval(() => {
            const video = document.querySelector<HTMLVideoElement>('video.video-element');
            if (document.visibilityState === 'hidden' || video?.paused) {
                marco = Date.now();
                return;
            }
            flush();
        }, FLUSH_MS);
        document.addEventListener('visibilitychange', aoEsconder);
        return () => {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', aoEsconder);
            flush();
        };
    }, [kind, name]);
}
