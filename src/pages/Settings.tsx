import { useEffect, useRef, useState } from 'react';
import { useConfirmacaoDupla } from '../hooks/useConfirmacaoDupla';
import { useTranslation } from '../hooks/useTranslation';
import { profileService } from '../services/profileService';
import { storage } from '../services/storage';
import { themeService, ACCENTS, ACCENT_IDS, BACKGROUNDS, BACKGROUND_IDS, type AccentId, type BackgroundId } from '../services/themeService';
import { usageStats, type UsageSummary } from '../services/usageStats';
import { playlistService, type PlaylistEntry } from '../services/playlistService';
import { origensDaHeranca } from '../services/profileScope';
import { reminderService } from '../services/reminderService';
import { HerancaDeProvedor } from '../components/HerancaDeProvedor';
import { sectionVisibility, type SecoesVisiveis } from '../services/sectionVisibility';
import { epgOffset } from '../services/epgService';
import { bootLastChannel } from '../services/liveExtras';
import { escolhaDePerfil } from '../services/escolhaDePerfil';
import { qualityCap, QUALITY_CAPS, type QualityCap } from '../services/playerPrefs';
import { playbackPrefs, BUFFER_PROFILES, BUFFER_LABELS, type BufferProfile } from '../services/playbackPrefs';
import { a11yService, TEXT_SCALES, type ContrastMode, type TextScale } from '../services/a11yService';
import { burnIn } from '../services/burnIn';
import { accountService, EXPIRY_WARN_DAYS } from '../services/accountService';
import { parentalService } from '../services/parentalService';
import { configSnapshot } from '../services/configSnapshot';
import { DATA_GROUPS, DATA_GROUP_IDS, resetGroup, groupSizeKb, type DataGroup } from '../services/dataReset';
import { PinPrompt, PinRecovery } from '../components/PinPrompt';
import { RemoteGuide } from '../components/RemoteGuide';
import { DiagnosticsOverlay, QrBackupOverlay } from '../components/SystemOverlays';
import { WrappedOverlay } from '../components/WrappedOverlay';
import { KidsCategoriasEditor } from '../components/KidsCategoriasEditor';
import { useTVNavigation, teclaFechaCampo } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { metadadosDoIdioma, getLocale, tt, type Language } from '../i18n';
import { trocarIdioma } from '../services/idioma';
import './Settings.css';

type FocusZone =
    | 'bg' | 'accent' | 'lang' | 'playlists'
    | 'showtv' | 'showvod'
    | 'epgoffset' | 'bootlast' | 'askprofile'
    | 'qualitycap' | 'autonext' | 'resume' | 'buffer'
    | 'contrast' | 'textscale' | 'motion' | 'burnin'
    | 'account'
    | 'parentalpin' | 'gatesettings' | 'gatekids' | 'kidscats'
    | 'guide' | 'diag' | 'qrbackup' | 'snapshot' | 'reset'
    | 'wrapped' | 'input' | 'save' | 'clear';

// A ORDEM aqui é a navegação vertical da página inteira
const ZONES: FocusZone[] = [
    'bg', 'accent', 'lang', 'playlists',
    'showtv', 'showvod',
    'epgoffset', 'bootlast', 'askprofile',
    'qualitycap', 'autonext', 'resume', 'buffer',
    'contrast', 'textscale', 'motion', 'burnin',
    'account',
    'parentalpin', 'gatesettings', 'gatekids', 'kidscats',
    'guide', 'diag', 'qrbackup', 'snapshot', 'reset',
    'wrapped', 'input', 'save', 'clear',
];

// Um formatador por idioma: montar Intl a cada render pesa na TV
const formatadoresDeData = new Map<string, Intl.DateTimeFormat>();

function formatDate(epochMs: number | null): string {
    if (!epochMs) return '—';
    const locale = getLocale();
    let formatador = formatadoresDeData.get(locale);
    if (!formatador) {
        formatador = new Intl.DateTimeFormat(locale);
        formatadoresDeData.set(locale, formatador);
    }
    return formatador.format(new Date(epochMs));
}

type LanguageId = Language;
const LANGUAGES: Array<{ id: LanguageId; label: string }> =
    (Object.keys(metadadosDoIdioma) as Language[]).map(id => ({ id, label: metadadosDoIdioma[id].nome }));

/**
 * Gravação de conta que não coube nem depois de podar os caches (T107). Dizer
 * "salvo" aqui era mentira: o PIN ou a playlist sumiam no boot seguinte.
 */
const semEspaco = () => tt('settings_no_space');

interface SettingsProps {
    onAddPlaylist?: () => void;
}

/** De quem é o dado que o grupo apaga: o perfil ativo ou a casa toda. */
function quemApaga(group: DataGroup): string {
    if (DATA_GROUPS[group].escopo !== 'perfil') return '';
    const nome = profileService.getActiveProfile()?.name ?? 'Principal';
    return tt('settings_reset_scope', { name: nome });
}

function formatHours(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) return `${hours}h ${minutes}min`;
    return `${minutes}min`;
}

export function Settings({ onAddPlaylist }: SettingsProps) {
    const { t } = useTranslation();
    const { focusZone: appFocusZone, setFocusZone: setAppFocusZone } = useFocusZone();
    const [tmdbKey, setTmdbKey] = useState(() => storage.getTmdbApiKey());
    const [savedKey, setSavedKey] = useState(() => storage.getTmdbApiKey());
    const [message, setMessage] = useState('');
    const [editing, setEditing] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    // Tema
    const [background, setBackground] = useState<BackgroundId>(() => themeService.getBackground());
    const [accent, setAccent] = useState<AccentId>(() => themeService.getAccent());

    // Idioma
    const [language, setLanguage] = useState<LanguageId>(() => storage.getSettings().language);

    // Playlists (multi-provedor)
    const [playlists, setPlaylists] = useState<PlaylistEntry[]>(() => playlistService.list());
    const [activePlaylistId, setActivePlaylistId] = useState<string | null>(() => playlistService.getActiveId());
    // Seções do menu (TV ao vivo / Filmes e Séries): antes só o Login mexia
    const [secoes, setSecoes] = useState<SecoesVisiveis>(() => sectionVisibility.get());

    // TV ao vivo: fuso do EPG (item 15) + boot no último canal (item 14)
    const [epgOffsetHours, setEpgOffsetHours] = useState(() => epgOffset.get());
    const [bootLast, setBootLast] = useState(() => bootLastChannel.get());
    const [askProfile, setAskProfile] = useState(() => escolhaDePerfil.get());
    // Teto global de qualidade (item 47): rede fraca não aguenta 1080p
    const [cap, setCap] = useState<QualityCap>(() => qualityCap.get());

    // Reprodução (item 66)
    const [playback, setPlayback] = useState(() => playbackPrefs.get());
    // Acessibilidade (itens 58, 64, 65)
    const [contrast, setContrast] = useState<ContrastMode>(() => a11yService.getContrast());
    const [textScale, setTextScale] = useState<TextScale>(() => a11yService.getTextScale());
    const [reduceMotion, setReduceMotion] = useState(() => a11yService.getReduceMotion());
    // Anti burn-in (item 78)
    const [dimmer, setDimmer] = useState(() => burnIn.isEnabled());
    // Minha conta (item 56)
    const [account] = useState(() => accountService.get());
    // Controle parental (item 55)
    const [pinSet, setPinSet] = useState(() => parentalService.isSet());
    const [gates, setGates] = useState(() => parentalService.getGates());
    // 'entry'  = trava de ENTRADA da página (cancelar NÃO destranca)
    // 'unlock' = destravar as opções parentais (cancelar só fecha o diálogo)
    // 'define' = criar um PIN novo
    // 'recover' = PIN esquecido: a senha da conta IPTV remove o PIN (T073)
    const [pinMode, setPinMode] = useState<'none' | 'entry' | 'unlock' | 'define' | 'recover'>(
        () => (parentalService.requires('settings') ? 'entry' : 'none')
    );
    // De qual teclado de PIN o resgate saiu: Voltar devolve pra ele
    const [resgateDe, setResgateDe] = useState<'entry' | 'unlock'>('entry');
    // O que fazer depois de um 'unlock' bem-sucedido
    const [afterUnlock, setAfterUnlock] = useState<
        | null
        | { kind: 'removepin' }
        | { kind: 'resetconta' }
        | { kind: 'kidscats' }
        | { kind: 'addplaylist' }
        | { kind: 'gate'; gate: 'settings' | 'leaveKids'; value: boolean }
    >(null);
    // Mexer nas travas exige ter provado o PIN nesta visita. Sem PIN definido,
    // não há o que destravar.
    const [parentalUnlocked, setParentalUnlocked] = useState(() => !parentalService.isSet());
    // Sistema (itens 57, 59, 61, 62, 63)
    const [showGuide, setShowGuide] = useState(false);
    const [showDiag, setShowDiag] = useState(false);
    const [showQr, setShowQr] = useState(false);
    const [snapshots] = useState(() => configSnapshot.list());
    const [snapshotIndex, setSnapshotIndex] = useState(0);
    const [resetIndex, setResetIndex] = useState(0);
    // Apagar dado é irreversível: o primeiro OK só arma, o segundo executa
    const [resetArmed, setResetArmed] = useState(false);

    // Estatísticas (lidas 1x ao abrir a página) + Wrapped
    const [usage] = useState<UsageSummary>(() => usageStats.summary());
    const [showWrapped, setShowWrapped] = useState(false);
    const [showKidsCats, setShowKidsCats] = useState(false);

    // Zonas ativas: 'wrapped' só existe quando há estatística (o botão só
    // renderiza nesse caso — zona invisível virava parada morta do D-pad)
    // Zona sem elemento na tela vira parada morta do D-pad: 'wrapped' só
    // existe com estatística e 'account' só com dados de conta salvos
    const zones: FocusZone[] = ZONES.filter(zone => {
        if (zone === 'wrapped') return usage.totalSeconds > 0;
        if (zone === 'account') return !!account;
        return true;
    });

    // Foco por zona + índice horizontal dentro da zona
    const [focusZone, setFocusZone] = useState<FocusZone>('bg');
    const [bgIndex, setBgIndex] = useState(() => Math.max(0, BACKGROUND_IDS.indexOf(themeService.getBackground())));
    const [accentIndex, setAccentIndex] = useState(() => Math.max(0, ACCENT_IDS.indexOf(themeService.getAccent())));
    const [langIndex, setLangIndex] = useState(() => Math.max(0, LANGUAGES.findIndex(l => l.id === storage.getSettings().language)));
    const [playlistIndex, setPlaylistIndex] = useState(0);
    // Caminho de volta da pergunta "Trazer favoritos e progresso?": quem respondeu
    // Não (ou escolheu a origem errada) ainda alcança o dado de outro provedor
    const [podeTrazer, setPodeTrazer] = useState(() => origensDaHeranca().length > 0);
    const [showHeranca, setShowHeranca] = useState(false);

    useEffect(() => {
        if (!message) return;
        // Frase longa (memória cheia, PIN removido...) não se lê em 3 s a 3 metros
        const timeout = setTimeout(() => setMessage(''), message.length > 60 ? 7000 : 3500);
        return () => clearTimeout(timeout);
    }, [message]);

    const saveKey = () => {
        storage.saveTmdbApiKey(tmdbKey);
        const current = storage.getTmdbApiKey();
        setSavedKey(current);
        setTmdbKey(current);
        setMessage(current ? t('settings_tmdb_saved') : t('settings_tmdb_removed'));
    };

    const clearKey = () => {
        storage.clearTmdbApiKey();
        setTmdbKey('');
        setSavedKey('');
        setMessage(t('settings_tmdb_removed_device'));
    };

    const applyBackground = (id: BackgroundId) => {
        themeService.setBackground(id);
        setBackground(id);
    };

    const applyAccent = (id: AccentId) => {
        themeService.setAccent(id);
        setAccent(id);
    };

    const applyLanguage = (id: LanguageId) => {
        // Só grava e avisa a interface depois de a tabela chegar; o t deste render ainda é do idioma antigo
        trocarIdioma(id, () => {
            setLanguage(id);
            setMessage(tt('settings_lang_changed'));
        });
    };

    // Mesmas chaves dos checkboxes do Login; o serviço espelha na playlist
    // ativa e avisa a sidebar, que re-renderiza na hora.
    const applySecoes = (parcial: Partial<SecoesVisiveis>) => {
        setSecoes(sectionVisibility.set(parcial));
    };

    // Trocar de playlist re-autentica do zero (reload é o caminho robusto na TV)
    const switchPlaylist = (entry: PlaylistEntry) => {
        if (entry.id === activePlaylistId) return;
        if (playlistService.setActive(entry.id)) {
            escolhaDePerfil.recarregar({ trocaDePlaylist: true });
        } else {
            setMessage(semEspaco());
        }
    };

    const removePlaylist = (entry: PlaylistEntry) => {
        if (entry.id === activePlaylistId) {
            setMessage(t('settings_playlist_active_locked'));
            return;
        }
        if (playlistService.remove(entry.id)) {
            setPlaylists(playlistService.list());
            setActivePlaylistId(playlistService.getActiveId());
            setMessage(t('settings_playlist_removed', { name: entry.alias }));
        } else {
            setMessage(semEspaco());
        }
    };

    // Slots da zona de playlists: uma por entrada + "➕ Adicionar" (+ "Trazer dados")
    const playlistSlots = playlists.length + 1 + (podeTrazer ? 1 : 0);
    const safePlaylistIndex = Math.min(playlistIndex, playlistSlots - 1);

    // Nos 0,9 s entre restaurar/apagar e recarregar, OK segurado ou repetido
    // refaria a ação: restaurar de novo voltava ao estado de antes (guardado como
    // o retrato mais novo) e a tela alternava entre os dois até recarregar.
    const recarregando = useRef(false);

    const restaurarPonto = () => {
        const resultado = configSnapshot.restore(snapshotIndex);
        if (resultado) {
            recarregando.current = true;
            themeService.apply();
            a11yService.apply();
            setMessage(resultado.guardado ? t('settings_restored_kept') : t('settings_restored_reloading'));
            setTimeout(() => escolhaDePerfil.recarregar(), 900);
        }
    };

    // Remover playlist (🔴) e restaurar o ponto também não têm volta: dois toques,
    // cada ação com a sua janela. Mudar de item ou de linha desarma (onNavigate).
    const remocao = useConfirmacaoDupla(() => {
        const entry = playlists[Math.min(playlistIndex, playlists.length - 1)];
        if (entry) removePlaylist(entry);
    });
    const restauracao = useConfirmacaoDupla(() => restaurarPonto());

    useTVNavigation({
        enabled: appFocusZone === 'content' && !editing && !showWrapped && !showKidsCats
            && pinMode === 'none' && !showGuide && !showDiag && !showQr && !showHeranca,
        onNavigate: (direction) => {
            // Qualquer movimento cancela o "OK de novo": o alvo pode ter mudado
            remocao.desarmar();
            restauracao.desarmar();
            // E o aviso de antes fala da linha ou do item anterior
            setMessage('');
            if (direction === 'up' || direction === 'down') {
                setResetArmed(false); // sair da linha cancela a confirmação
                setFocusZone((current) => {
                    const idx = Math.max(0, zones.indexOf(current));
                    const next = direction === 'up' ? Math.max(0, idx - 1) : Math.min(zones.length - 1, idx + 1);
                    return zones[next];
                });
                return;
            }
            // left/right dentro da zona
            if (focusZone === 'bg') {
                setBgIndex(prev => direction === 'left' ? Math.max(0, prev - 1) : Math.min(BACKGROUND_IDS.length - 1, prev + 1));
            } else if (focusZone === 'accent') {
                setAccentIndex(prev => direction === 'left' ? Math.max(0, prev - 1) : Math.min(ACCENT_IDS.length - 1, prev + 1));
            } else if (focusZone === 'lang') {
                setLangIndex(prev => direction === 'left' ? Math.max(0, prev - 1) : Math.min(LANGUAGES.length - 1, prev + 1));
            } else if (focusZone === 'playlists') {
                setPlaylistIndex(prev => direction === 'left' ? Math.max(0, prev - 1) : Math.min(playlistSlots - 1, prev + 1));
            } else if (focusZone === 'showtv') {
                applySecoes({ tv: direction === 'right' });
            } else if (focusZone === 'showvod') {
                applySecoes({ vod: direction === 'right' });
            } else if (focusZone === 'epgoffset') {
                setEpgOffsetHours(prev => {
                    const next = Math.max(-12, Math.min(12, prev + (direction === 'left' ? -1 : 1)));
                    epgOffset.set(next);
                    return next;
                });
            } else if (focusZone === 'bootlast') {
                const next = direction === 'right';
                bootLastChannel.set(next);
                setBootLast(next);
            } else if (focusZone === 'askprofile') {
                const next = direction === 'right';
                escolhaDePerfil.set(next);
                setAskProfile(next);
            } else if (focusZone === 'autonext') {
                const next = direction === 'right';
                playbackPrefs.set({ autoNextEpisode: next });
                setPlayback(prev => ({ ...prev, autoNextEpisode: next }));
            } else if (focusZone === 'resume') {
                const next = direction === 'right';
                playbackPrefs.set({ resume: next });
                setPlayback(prev => ({ ...prev, resume: next }));
            } else if (focusZone === 'buffer') {
                setPlayback(prev => {
                    const idx = Math.max(0, BUFFER_PROFILES.indexOf(prev.bufferProfile));
                    const nextIdx = direction === 'left'
                        ? Math.max(0, idx - 1)
                        : Math.min(BUFFER_PROFILES.length - 1, idx + 1);
                    const bufferProfile: BufferProfile = BUFFER_PROFILES[nextIdx];
                    playbackPrefs.set({ bufferProfile });
                    return { ...prev, bufferProfile };
                });
            } else if (focusZone === 'contrast') {
                const next: ContrastMode = direction === 'right' ? 'alto' : 'normal';
                a11yService.setContrast(next);
                setContrast(next);
            } else if (focusZone === 'textscale') {
                setTextScale(prev => {
                    const idx = Math.max(0, TEXT_SCALES.indexOf(prev));
                    const nextIdx = direction === 'left'
                        ? Math.max(0, idx - 1)
                        : Math.min(TEXT_SCALES.length - 1, idx + 1);
                    const next = TEXT_SCALES[nextIdx];
                    a11yService.setTextScale(next);
                    return next;
                });
            } else if (focusZone === 'motion') {
                const next = direction === 'right';
                a11yService.setReduceMotion(next);
                setReduceMotion(next);
            } else if (focusZone === 'burnin') {
                const next = direction === 'right';
                burnIn.setEnabled(next);
                setDimmer(next);
            } else if (focusZone === 'gatesettings' || focusZone === 'gatekids') {
                const gate = focusZone === 'gatesettings' ? 'settings' as const : 'leaveKids' as const;
                const value = direction === 'right';
                if (!parentalUnlocked) {
                    // Desligar a trava sem provar o PIN esvaziava o controle
                    // parental inteiro em duas teclas
                    setAfterUnlock({ kind: 'gate', gate, value });
                    setPinMode('unlock');
                    return;
                }
                if (parentalService.setGates({ [gate]: value })) setGates(prev => ({ ...prev, [gate]: value }));
                else setMessage(semEspaco());
            } else if (focusZone === 'snapshot') {
                setSnapshotIndex(prev => direction === 'left'
                    ? Math.max(0, prev - 1)
                    : Math.min(Math.max(0, snapshots.length - 1), prev + 1));
            } else if (focusZone === 'reset') {
                setResetArmed(false); // trocou de grupo: desarma
                setResetIndex(prev => direction === 'left'
                    ? Math.max(0, prev - 1)
                    : Math.min(DATA_GROUP_IDS.length - 1, prev + 1));
            } else if (focusZone === 'qualitycap') {
                setCap(prev => {
                    const idx = Math.max(0, QUALITY_CAPS.indexOf(prev));
                    const nextIdx = direction === 'left'
                        ? Math.max(0, idx - 1)
                        : Math.min(QUALITY_CAPS.length - 1, idx + 1);
                    const next = QUALITY_CAPS[nextIdx];
                    qualityCap.set(next);
                    return next;
                });
            } else if (focusZone === 'save' && direction === 'right') {
                setFocusZone('clear');
            } else if (focusZone === 'clear' && direction === 'left') {
                setFocusZone('save');
            }
        },
        onEnter: () => {
            if (recarregando.current) return;
            if (focusZone === 'bg') applyBackground(BACKGROUND_IDS[bgIndex]);
            else if (focusZone === 'accent') applyAccent(ACCENT_IDS[accentIndex]);
            else if (focusZone === 'lang') applyLanguage(LANGUAGES[langIndex].id);
            else if (focusZone === 'playlists') {
                if (safePlaylistIndex === playlists.length) pedirAdicionar();
                else if (safePlaylistIndex === playlists.length + 1) abrirHeranca();
                else {
                    const entry = playlists[safePlaylistIndex];
                    if (entry) switchPlaylist(entry);
                }
            }
            else if (focusZone === 'showtv') applySecoes({ tv: !secoes.tv });
            else if (focusZone === 'showvod') applySecoes({ vod: !secoes.vod });
            else if (focusZone === 'epgoffset') {
                epgOffset.set(0);
                setEpgOffsetHours(0);
                setMessage(t('settings_epg_reset'));
            }
            else if (focusZone === 'bootlast') {
                setBootLast(prev => {
                    bootLastChannel.set(!prev);
                    return !prev;
                });
            }
            else if (focusZone === 'askprofile') {
                setAskProfile(prev => {
                    escolhaDePerfil.set(!prev);
                    return !prev;
                });
            }
            // 🔘 Numa TV, OK é a tecla de "acionar isto" — e a linha logo acima
            // ensina exatamente isso. Sem os ramos abaixo, sete linhas de cara
            // idêntica não respondiam a OK, só a ←→, sem nada na tela dizendo:
            // a pessoa no sofá parava em "Alto contraste", apertava OK três
            // vezes e concluía que a opção estava quebrada.
            else if (focusZone === 'autonext') {
                setPlayback(prev => {
                    const autoNextEpisode = !prev.autoNextEpisode;
                    playbackPrefs.set({ autoNextEpisode });
                    return { ...prev, autoNextEpisode };
                });
            }
            else if (focusZone === 'resume') {
                setPlayback(prev => {
                    const resume = !prev.resume;
                    playbackPrefs.set({ resume });
                    return { ...prev, resume };
                });
            }
            else if (focusZone === 'contrast') {
                const next: ContrastMode = contrast === 'alto' ? 'normal' : 'alto';
                a11yService.setContrast(next);
                setContrast(next);
            }
            else if (focusZone === 'motion') {
                const next = !reduceMotion;
                a11yService.setReduceMotion(next);
                setReduceMotion(next);
            }
            else if (focusZone === 'burnin') {
                const next = !dimmer;
                burnIn.setEnabled(next);
                setDimmer(next);
            }
            else if (focusZone === 'gatesettings' || focusZone === 'gatekids') {
                const gate = focusZone === 'gatesettings' ? 'settings' as const : 'leaveKids' as const;
                const value = !gates[gate];
                if (!parentalUnlocked) {
                    // Mesma trava do ←→: inverter a trava sem provar o PIN
                    // esvaziava o controle parental inteiro em duas teclas.
                    setAfterUnlock({ kind: 'gate', gate, value });
                    setPinMode('unlock');
                    return;
                }
                if (parentalService.setGates({ [gate]: value })) setGates(prev => ({ ...prev, [gate]: value }));
                else setMessage(semEspaco());
            }
            else if (focusZone === 'qualitycap') {
                qualityCap.set(0);
                setCap(0);
                setMessage(t('settings_cap_removed'));
            }
            // Réguas de vários valores: OK volta ao padrão, o mesmo que o fuso
            // do EPG e o teto de qualidade já fazem.
            else if (focusZone === 'buffer') {
                const bufferProfile: BufferProfile = 'equilibrado';
                playbackPrefs.set({ bufferProfile });
                setPlayback(prev => ({ ...prev, bufferProfile }));
                setMessage(t('settings_buffer_reset'));
            }
            else if (focusZone === 'textscale') {
                a11yService.setTextScale(100);
                setTextScale(100);
                setMessage(t('settings_textscale_reset'));
            }
            else if (focusZone === 'parentalpin') {
                if (pinSet) {
                    // Remover o PIN exige o próprio PIN
                    setAfterUnlock({ kind: 'removepin' });
                    setPinMode('unlock');
                } else {
                    setPinMode('define');
                }
            }
            else if (focusZone === 'kidscats') {
                // Mexer no que o Kids vê exige o PIN, como as travas
                if (!parentalUnlocked) {
                    setAfterUnlock({ kind: 'kidscats' });
                    setPinMode('unlock');
                    return;
                }
                setShowKidsCats(true);
            }
            else if (focusZone === 'guide') setShowGuide(true);
            else if (focusZone === 'diag') setShowDiag(true);
            else if (focusZone === 'qrbackup') setShowQr(true);
            else if (focusZone === 'snapshot') {
                if (snapshots.length === 0) setMessage(t('settings_no_snapshot'));
                else restauracao.pedir();
            }
            else if (focusZone === 'reset') {
                const group = DATA_GROUP_IDS[resetIndex];
                // O grupo "conta" carrega o PIN parental: apagá-lo sem provar
                // o PIN destravava o modo Kids por um caminho lateral
                if (group === 'conta' && !parentalUnlocked && parentalService.isSet()) {
                    setAfterUnlock({ kind: 'resetconta' });
                    setPinMode('unlock');
                    return;
                }
                // Armado, a própria linha já diz "OK de novo apaga" e de quem: o
                // aviso fixo cairia em cima dela
                if (!resetArmed) {
                    setResetArmed(true);
                } else {
                    const result = resetGroup(group);
                    recarregando.current = true;
                    setResetArmed(false);
                    setMessage(t('settings_reset_done', { n: result.removed }));
                    setTimeout(() => escolhaDePerfil.recarregar(), 900);
                }
            }
            else if (focusZone === 'wrapped') setShowWrapped(true);
            else if (focusZone === 'input') {
                setEditing(true);
                inputRef.current?.focus();
            }
            else if (focusZone === 'save') saveKey();
            else if (focusZone === 'clear') clearKey();
        },
        onBack: () => {
            setResetArmed(false); // confirmação pendente não pode sobreviver à saída
            remocao.desarmar();
            restauracao.desarmar();
            setAppFocusZone('sidebar');
        },
        onAction: (action) => {
            if (recarregando.current) return;
            // 🔴 remove a playlist focada (não-ativa), no segundo toque
            if (action === 'red' && focusZone === 'playlists' && safePlaylistIndex < playlists.length) {
                const entry = playlists[safePlaylistIndex];
                if (!entry) return;
                if (entry.id === activePlaylistId) removePlaylist(entry); // só avisa que não pode
                else remocao.pedir();
            }
        },
    });

    // Rola a seção da zona focada pra viewport (a página tem várias dobras)
    useEffect(() => {
        const sectionIds: Record<FocusZone, string> = {
            bg: 'sec-aparencia',
            accent: 'sec-aparencia',
            lang: 'sec-idioma',
            playlists: 'sec-playlists',
            showtv: 'sec-playlists',
            showvod: 'sec-playlists',
            epgoffset: 'sec-tv',
            bootlast: 'sec-tv',
            askprofile: 'sec-tv',
            qualitycap: 'sec-player',
            autonext: 'sec-player',
            resume: 'sec-player',
            buffer: 'sec-player',
            contrast: 'sec-a11y',
            textscale: 'sec-a11y',
            motion: 'sec-a11y',
            burnin: 'sec-a11y',
            account: 'sec-conta',
            parentalpin: 'sec-parental',
            gatesettings: 'sec-parental',
            gatekids: 'sec-parental',
            kidscats: 'sec-parental',
            guide: 'sec-sistema',
            diag: 'sec-sistema',
            qrbackup: 'sec-sistema',
            snapshot: 'sec-sistema',
            reset: 'sec-sistema',
            wrapped: 'sec-uso',
            input: 'sec-tmdb',
            save: 'sec-tmdb',
            clear: 'sec-tmdb',
        };
        const secao = document.getElementById(sectionIds[focusZone]);
        // A linha focada no CENTRO: com a seção encostada no pé da tela o aviso
        // fixo do rodapé cobria justamente a linha em que se acabou de apertar OK
        // (scroll-margin não existe no Chromium 69)
        const alvo = secao?.querySelector('.focused') ?? secao;
        alvo?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // pinMode: o PinPrompt troca a página inteira e a rolagem voltava ao topo ao fechar
    }, [focusZone, pinMode]);

    const hasSavedKey = savedKey.length > 0;
    const expiryDays = accountService.daysUntilExpiry(account);

    // Relê as origens ao abrir: o perfil que guardava o dado pode ter sido apagado com esta página montada
    const abrirHeranca = () => {
        const ainda = origensDaHeranca().length > 0;
        setPodeTrazer(ainda);
        if (ainda) setShowHeranca(true);
        else setMessage(t('settings_bring_none'));
    };

    // Entrar com OUTRA conta troca quem resgata o PIN (a senha da conta ativa):
    // com PIN definido e a página destravada sem ele (trava de entrada
    // desligada), o ➕ pede o PIN, como Sair e "Usar outro login" já pedem.
    const pedirAdicionar = () => {
        if (parentalService.isSet() && !parentalUnlocked) {
            setAfterUnlock({ kind: 'addplaylist' });
            setPinMode('unlock');
            return;
        }
        onAddPlaylist?.();
    };

    // PIN esquecido (T073): sem isto a trava de entrada não tinha saída — o
    // único apagador do PIN morava DENTRO da página trancada. Só é oferecido
    // quando há senha de conta pra conferir.

    const esqueciOPin = (de: 'entry' | 'unlock') => (
        parentalService.podeResgatar()
            ? () => {
                setResgateDe(de);
                setPinMode('recover');
            }
            : undefined
    );

    if (pinMode === 'recover') {
        return (
            <PinRecovery
                enabled={appFocusZone === 'content'}
                onRecovered={() => {
                    setPinSet(false);
                    setParentalUnlocked(true);
                    setAfterUnlock(null);
                    setPinMode('none');
                    setMessage(t('settings_pin_recovered'));
                }}
                onCancel={() => setPinMode(resgateDe)}
            />
        );
    }

    // Porta de entrada: com PIN parental exigido, a página não renderiza nada
    // antes de o PIN ser aceito (item 55). Cancelar devolve o foco à sidebar —
    // a Settings não tinha caminho de volta por D-pad nenhum.
    if (pinMode === 'entry') {
        return (
            <PinPrompt
                title={t('pin_settings_title')}
                hint={t('pin_settings_hint')}
                parental
                // Cancelar devolve o foco pra sidebar mas a trava CONTINUA na
                // tela: sem isto os dois receberiam a mesma tecla
                enabled={appFocusZone === 'content'}
                onForgot={esqueciOPin('entry')}
                onSubmit={async (pin) => {
                    const ok = await parentalService.verify(pin);
                    if (!ok) return false;
                    setParentalUnlocked(true);
                    setPinMode('none');
                    return true;
                }}
                onCancel={() => {
                    // NÃO destranca: só devolve o foco pra sidebar. Fazer
                    // setPinMode('none') aqui abria a página inteira com um
                    // toque em Voltar — o gate virava decoração.
                    setAppFocusZone('sidebar');
                }}
            />
        );
    }

    if (pinMode === 'unlock') {
        return (
            <PinPrompt
                title={t('pin_confirm_title')}
                parental
                enabled={appFocusZone === 'content'}
                onForgot={esqueciOPin('unlock')}
                hint={afterUnlock?.kind === 'removepin'
                    ? t('pin_remove_hint')
                    : afterUnlock?.kind === 'resetconta'
                        ? t('pin_resetconta_hint')
                    : afterUnlock?.kind === 'kidscats'
                        ? t('settings_pin_hint_kidscats')
                    : afterUnlock?.kind === 'addplaylist'
                        ? t('settings_pin_hint_addplaylist')
                    : t('pin_gates_hint')}
                onSubmit={async (pin) => {
                    const ok = await parentalService.verify(pin);
                    if (!ok) return false;
                    setParentalUnlocked(true);
                    const action = afterUnlock;
                    setAfterUnlock(null);
                    setPinMode('none');
                    if (action?.kind === 'removepin') {
                        parentalService.clear();
                        setPinSet(false);
                        setParentalUnlocked(true);
                        setMessage(t('settings_pin_removed'));
                    } else if (action?.kind === 'resetconta') {
                        // PIN provado: o usuário ainda precisa confirmar
                        setResetArmed(true);
                        setMessage(t('settings_reset_confirm', { group: DATA_GROUPS.conta.label }));
                    } else if (action?.kind === 'kidscats') {
                        setShowKidsCats(true);
                    } else if (action?.kind === 'addplaylist') {
                        onAddPlaylist?.();
                    } else if (action?.kind === 'gate') {
                        if (parentalService.setGates({ [action.gate]: action.value })) {
                            setGates(prev => ({ ...prev, [action.gate]: action.value }));
                        } else {
                            setMessage(semEspaco());
                        }
                    }
                    return true;
                }}
                onCancel={() => {
                    // Aqui a página já está destravada: cancelar só descarta a
                    // ação pendente, sem mexer no gate de entrada
                    setAfterUnlock(null);
                    setPinMode('none');
                }}
            />
        );
    }

    if (pinMode === 'define') {
        return (
            <PinPrompt
                title={t('pin_define_title')}
                enabled={appFocusZone === 'content'}
                hint={t('settings_pin_define_hint')}
                onSubmit={async (pin) => {
                    const ok = await parentalService.set(pin);
                    if (!ok) {
                        // O PinPrompt só entrega 4 dígitos: false aqui é o PIN
                        // que não coube. Devolver false mostraria "PIN
                        // incorreto" — fecha e diz o que houve de verdade.
                        setPinMode('none');
                        setMessage(semEspaco());
                        return true;
                    }
                    setPinSet(true);
                    // Quem acabou de criar o PIN já o provou
                    setParentalUnlocked(true);
                    setPinMode('none');
                    setMessage(t('settings_pin_created'));
                    return true;
                }}
                onCancel={() => setPinMode('none')}
            />
        );
    }

    return (
        <div className={`settings-page${appFocusZone !== 'content' ? ' sem-foco' : ''}`}>
            <div className="settings-panel">
                <header className="settings-header">
                    <span className="settings-kicker">{t('settings_kicker')}</span>
                    <h1>{t('settings_subtitle')}</h1>
                </header>

                {/* Aparência */}
                <section id="sec-aparencia" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_appearance')}</h2>

                    <label className="settings-label">{t('settings_background')}</label>
                    <div className="settings-options-row">
                        {BACKGROUND_IDS.map((id, index) => (
                            <button
                                key={id}
                                className={`settings-option ${background === id ? 'selected' : ''} ${focusZone === 'bg' && bgIndex === index ? 'focused' : ''}`}
                                onClick={() => applyBackground(id)}
                            >
                                {BACKGROUNDS[id]}
                            </button>
                        ))}
                    </div>

                    <label className="settings-label">{t('settings_accent')}</label>
                    <div className="settings-options-row">
                        {ACCENT_IDS.map((id, index) => (
                            <button
                                key={id}
                                className={`settings-accent ${accent === id ? 'selected' : ''} ${focusZone === 'accent' && accentIndex === index ? 'focused' : ''}`}
                                style={{ backgroundColor: ACCENTS[id].hex }}
                                onClick={() => applyAccent(id)}
                                title={ACCENTS[id].label}
                            >
                                {accent === id ? '✓' : ''}
                            </button>
                        ))}
                    </div>
                </section>

                {/* Idioma */}
                <section id="sec-idioma" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_language')}</h2>
                    <p className="settings-muted">
                        {t('settings_lang_note')}
                    </p>
                    <div className="settings-options-row">
                        {LANGUAGES.map((lang, index) => (
                            <button
                                key={lang.id}
                                className={`settings-option ${language === lang.id ? 'selected' : ''} ${focusZone === 'lang' && langIndex === index ? 'focused' : ''}`}
                                onClick={() => applyLanguage(lang.id)}
                            >
                                {lang.label}
                            </button>
                        ))}
                    </div>
                </section>

                {/* Playlists */}
                <section id="sec-playlists" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_playlists')}</h2>
                    <p className="settings-muted">
                        {t('settings_playlists_hint')}
                    </p>
                    <div className="settings-options-row settings-playlists">
                        {playlists.map((entry, index) => (
                            <button
                                key={entry.id}
                                className={`settings-option ${entry.id === activePlaylistId ? 'selected' : ''} ${remocao.armado && focusZone === 'playlists' && safePlaylistIndex === index ? 'settings-option-armado' : ''} ${focusZone === 'playlists' && safePlaylistIndex === index ? 'focused' : ''}`}
                                onClick={() => switchPlaylist(entry)}
                                title={entry.url}
                            >
                                {entry.alias}
                                {focusZone === 'playlists' && safePlaylistIndex === index && entry.id !== activePlaylistId && (
                                    <span className="playlist-remove">
                                        {remocao.armado ? t('settings_pl_remove_again') : t('settings_pl_remove')}
                                    </span>
                                )}
                            </button>
                        ))}
                        <button
                            className={`settings-option ${focusZone === 'playlists' && safePlaylistIndex === playlists.length ? 'focused' : ''}`}
                            onClick={() => pedirAdicionar()}
                        >
                            {t('settings_add')}
                        </button>
                        {podeTrazer && (
                            <button
                                className={`settings-option ${focusZone === 'playlists' && safePlaylistIndex === playlists.length + 1 ? 'focused' : ''}`}
                                onClick={() => abrirHeranca()}
                            >
                                {t('settings_bring_data')}
                            </button>
                        )}
                    </div>

                    {/* Os checkboxes "Incluir" do Login, pra quem já entrou */}
                    <div className={`settings-row ${focusZone === 'showtv' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_show_tv')}</span>
                        <span className={`settings-value ${focusZone === 'showtv' ? 'focused' : ''} ${secoes.tv ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {secoes.tv ? t('common_on') : t('common_off')}
                        </span>
                    </div>
                    <div className={`settings-row ${focusZone === 'showvod' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_show_vod')}</span>
                        <span className={`settings-value ${focusZone === 'showvod' ? 'focused' : ''} ${secoes.vod ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {secoes.vod ? t('common_on') : t('common_off')}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_sections_note')}
                    </p>
                </section>

                {/* TV ao Vivo */}
                <section id="sec-tv" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_tv')}</h2>
                    <div className={`settings-row ${focusZone === 'epgoffset' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_epg_offset')}</span>
                        <span className={`settings-value ${focusZone === 'epgoffset' ? 'focused' : ''}`}>
                            {epgOffsetHours > 0 ? `+${epgOffsetHours}h` : epgOffsetHours < 0 ? `${epgOffsetHours}h` : t('settings_epg_none')}
                        </span>
                    </div>
                    <div className={`settings-row ${focusZone === 'bootlast' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_boot_last')}</span>
                        <span className={`settings-value ${focusZone === 'bootlast' ? 'focused' : ''} ${bootLast ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {bootLast ? t('common_on') : t('common_off')}
                        </span>
                    </div>
                    <div className={`settings-row ${focusZone === 'askprofile' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_askprofile')}</span>
                        <span className={`settings-value ${focusZone === 'askprofile' ? 'focused' : ''} ${askProfile ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {askProfile ? t('common_on') : t('common_off')}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_askprofile_note')}
                    </p>
                </section>

                {/* Reprodução */}
                <section id="sec-player" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_playback')}</h2>
                    <div className={`settings-row ${focusZone === 'qualitycap' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_quality_cap')}</span>
                        <span className={`settings-value ${focusZone === 'qualitycap' ? 'focused' : ''}`}>
                            {qualityCap.label(cap)}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_cap_note')}
                    </p>

                    <div className={`settings-row ${focusZone === 'autonext' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_auto_next')}</span>
                        <span className={`settings-value ${focusZone === 'autonext' ? 'focused' : ''} ${playback.autoNextEpisode ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {playback.autoNextEpisode ? t('common_on') : t('common_off')}
                        </span>
                    </div>

                    <div className={`settings-row ${focusZone === 'resume' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_resume')}</span>
                        <span className={`settings-value ${focusZone === 'resume' ? 'focused' : ''} ${playback.resume ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {playback.resume ? t('common_on') : t('common_off')}
                        </span>
                    </div>

                    <div className={`settings-row ${focusZone === 'buffer' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_buffer')}</span>
                        <span className={`settings-value ${focusZone === 'buffer' ? 'focused' : ''}`}>
                            {BUFFER_LABELS[playback.bufferProfile]}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_buffer_note')}
                    </p>
                </section>

                {/* Acessibilidade (itens 58, 64, 65) */}
                <section id="sec-a11y" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_a11y')}</h2>

                    <div className={`settings-row ${focusZone === 'contrast' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_contrast')}</span>
                        <span className={`settings-value ${focusZone === 'contrast' ? 'focused' : ''} ${contrast === 'alto' ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {contrast === 'alto' ? t('common_on') : t('common_off')}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_contrast_note')}
                    </p>

                    <div className={`settings-row ${focusZone === 'textscale' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_textscale')}</span>
                        <span className={`settings-value ${focusZone === 'textscale' ? 'focused' : ''}`}>
                            {textScale}%
                        </span>
                    </div>

                    <div className={`settings-row ${focusZone === 'motion' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_motion')}</span>
                        <span className={`settings-value ${focusZone === 'motion' ? 'focused' : ''} ${reduceMotion ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {reduceMotion ? t('common_on') : t('common_off')}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_motion_note')}
                    </p>

                    <div className={`settings-row ${focusZone === 'burnin' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_burnin')}</span>
                        <span className={`settings-value ${focusZone === 'burnin' ? 'focused' : ''} ${dimmer ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {dimmer ? t('common_on') : t('common_off')}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_burnin_note')}
                    </p>
                </section>

                {/* Minha conta (item 56) */}
                <section id="sec-conta" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_account')}</h2>
                    {!account ? (
                        <p className="settings-muted">
                            {t('settings_account_none')}
                        </p>
                    ) : (
                        <>
                            <div className={`settings-row ${focusZone === 'account' ? 'settings-row-foco' : ''}`}>
                                <span className="settings-label">{t('settings_user')}</span>
                                <span className={`settings-value settings-value-leitura ${focusZone === 'account' ? 'focused' : ''}`}>
                                    {account.username || '—'}
                                </span>
                            </div>
                            <div className="settings-row">
                                <span className="settings-label">{t('settings_status')}</span>
                                <span className="settings-value settings-value-leitura">
                                    {account.status || '—'}{account.isTrial ? t('settings_trial') : ''}
                                </span>
                            </div>
                            <div className="settings-row">
                                <span className="settings-label">{t('settings_expiry')}</span>
                                <span className="settings-value settings-value-leitura">
                                    {account.expiresAt ? formatDate(account.expiresAt) : t('settings_no_date')}
                                    {expiryDays != null && expiryDays >= 0 && t('settings_days', { n: expiryDays })}
                                    {expiryDays != null && expiryDays < 0 && t('settings_expired')}
                                </span>
                            </div>
                            <div className="settings-row">
                                <span className="settings-label">{t('settings_connections')}</span>
                                <span className="settings-value settings-value-leitura">
                                    {t('settings_conn_inuse', { a: account.activeConnections ?? '?', b: account.maxConnections ?? '?' })}
                                </span>
                            </div>
                            <div className="settings-row">
                                <span className="settings-label">{t('settings_since')}</span>
                                <span className="settings-value settings-value-leitura">{formatDate(account.createdAt)}</span>
                            </div>
                            {account.inseguro && (
                                <p className="settings-warning">
                                    {t('settings_insecure_warn')}
                                </p>
                            )}
                            <p className="settings-muted">
                                {t('settings_account_note')}
                                {expiryDays != null && expiryDays <= EXPIRY_WARN_DAYS && expiryDays >= 0 &&
                                    t('settings_account_expiry_note')}
                            </p>
                        </>
                    )}
                </section>

                {/* Controle parental (item 55) */}
                <section id="sec-parental" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_parental')}</h2>
                    <div className={`settings-row ${focusZone === 'parentalpin' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">
                            {pinSet ? t('settings_pin_ok_remove') : t('settings_pin_ok_define')}
                        </span>
                        <span className={`settings-value ${focusZone === 'parentalpin' ? 'focused' : ''}`}>
                            {pinSet ? t('common_set') : t('common_notset')}
                        </span>
                    </div>

                    <div className={`settings-row ${focusZone === 'gatesettings' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_gate_settings')}</span>
                        <span className={`settings-value ${focusZone === 'gatesettings' ? 'focused' : ''} ${pinSet ? '' : 'settings-value-off'} ${gates.settings ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {gates.settings ? t('common_on') : t('common_off')}
                        </span>
                        {!pinSet && <span className="settings-value-aviso">{t('settings_no_effect')}</span>}
                    </div>

                    <div className={`settings-row ${focusZone === 'gatekids' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_gate_kids')}</span>
                        <span className={`settings-value ${focusZone === 'gatekids' ? 'focused' : ''} ${pinSet ? '' : 'settings-value-off'} ${gates.leaveKids ? 'settings-value-ligado' : 'settings-value-desligado'}`}>
                            {gates.leaveKids ? t('common_on') : t('common_off')}
                        </span>
                        {!pinSet && <span className="settings-value-aviso">{t('settings_no_effect')}</span>}
                    </div>

                    <div className="settings-row">
                        <span className="settings-label">{t('settings_kids_cats')}</span>
                        <span className={`settings-value ${focusZone === 'kidscats' ? 'focused' : ''}`}>{t('settings_ok_opens')}</span>
                    </div>
                    <p className="settings-muted">
                        {pinSet
                            ? t('settings_parental_on_note')
                            : t('settings_parental_off_note')}
                    </p>
                </section>

                {/* Sistema (itens 57, 59, 61, 62, 63) */}
                <section id="sec-sistema" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_system')}</h2>

                    <div className={`settings-row ${focusZone === 'guide' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_remote_guide')}</span>
                        <span className={`settings-value ${focusZone === 'guide' ? 'focused' : ''}`}>{t('settings_ok_opens')}</span>
                    </div>

                    <div className={`settings-row ${focusZone === 'diag' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_diag')}</span>
                        <span className={`settings-value ${focusZone === 'diag' ? 'focused' : ''}`}>{t('settings_ok_opens')}</span>
                    </div>

                    <div className={`settings-row ${focusZone === 'qrbackup' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_qrbackup')}</span>
                        <span className={`settings-value ${focusZone === 'qrbackup' ? 'focused' : ''}`}>{t('settings_ok_opens')}</span>
                    </div>

                    <div className={`settings-row ${focusZone === 'snapshot' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">
                            {t('settings_restore_point')} {snapshots.length > 0 ? t('settings_restore_hint') : ''}
                        </span>
                        <span className={`settings-value ${focusZone === 'snapshot' ? 'focused' : ''} ${restauracao.armado ? 'settings-value-danger' : ''}`}>
                            {restauracao.armado
                                ? t('settings_restore_armed')
                                : snapshots.length === 0
                                    ? t('settings_none_yet')
                                    : `${snapshotIndex + 1}/${snapshots.length} · ${formatDate(snapshots[snapshotIndex]?.at ?? null)}`}
                        </span>
                    </div>
                    <p className="settings-muted">
                        {t('settings_snapshot_note')}
                    </p>

                    <div className={`settings-row ${focusZone === 'reset' ? 'settings-row-foco' : ''}`}>
                        <span className="settings-label">{t('settings_reset')}</span>
                        <span className={`settings-value ${focusZone === 'reset' ? 'focused' : ''} ${resetArmed ? 'settings-value-danger' : ''}`}>
                            {DATA_GROUPS[DATA_GROUP_IDS[resetIndex]].label}
                            {quemApaga(DATA_GROUP_IDS[resetIndex]) && ` (${quemApaga(DATA_GROUP_IDS[resetIndex])})`}
                            {' · '}{groupSizeKb(DATA_GROUP_IDS[resetIndex])} KB
                        </span>
                    </div>
                    <p className="settings-muted">
                        {resetArmed
                            ? (quemApaga(DATA_GROUP_IDS[resetIndex])
                                ? t('settings_reset_armed_scope', { scope: quemApaga(DATA_GROUP_IDS[resetIndex]) })
                                : t('settings_reset_armed'))
                            : `${DATA_GROUPS[DATA_GROUP_IDS[resetIndex]].description}${quemApaga(DATA_GROUP_IDS[resetIndex]) && ` ${t('settings_reset_scope_note', { scope: quemApaga(DATA_GROUP_IDS[resetIndex]) })}`}`}
                    </p>
                </section>

                {/* Seu uso */}
                <section id="sec-uso" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_usage')}</h2>
                    {usage.totalSeconds === 0 ? (
                        <p className="settings-muted">{t('settings_usage_empty')}</p>
                    ) : (
                        <>
                            <div className="usage-cards">
                                <div className="usage-card">
                                    <span className="usage-value">{formatHours(usage.totalSeconds)}</span>
                                    <span className="usage-label">{t('settings_usage_total')}</span>
                                </div>
                                <div className="usage-card">
                                    <span className="usage-value">{formatHours(usage.last7Seconds)}</span>
                                    <span className="usage-label">{t('settings_usage_7d')}</span>
                                </div>
                                <div className="usage-card">
                                    <span className="usage-value">{formatHours(usage.byKind.live)}</span>
                                    <span className="usage-label">{t('settings_usage_live')}</span>
                                </div>
                                <div className="usage-card">
                                    <span className="usage-value">{formatHours(usage.byKind.movie)}</span>
                                    <span className="usage-label">{t('settings_usage_movies')}</span>
                                </div>
                                <div className="usage-card">
                                    <span className="usage-value">{formatHours(usage.byKind.series)}</span>
                                    <span className="usage-label">{t('settings_usage_series')}</span>
                                </div>
                            </div>
                            {usage.topItems.length > 0 && (
                                <div className="usage-top">
                                    <span className="settings-label">{t('settings_top')}</span>
                                    <ol className="usage-top-list">
                                        {usage.topItems.map(item => (
                                            <li key={`${item.kind}|${item.name}`}>
                                                <span className="usage-top-name">{item.name}</span>
                                                <span className="usage-top-time">{formatHours(item.seconds)}</span>
                                            </li>
                                        ))}
                                    </ol>
                                </div>
                            )}
                            <div className="settings-actions">
                                <button
                                    className={`settings-button primary ${focusZone === 'wrapped' ? 'focused' : ''}`}
                                    onClick={() => setShowWrapped(true)}
                                >
                                    {t('settings_wrapped')}
                                </button>
                            </div>
                        </>
                    )}
                </section>

                {/* TMDB */}
                <section id="sec-tmdb" className="settings-section">
                    <h2 className="settings-section-title">{t('settings_sec_tmdb')}</h2>
                    <p className="settings-muted">
                        {t('settings_tmdb_note')}
                    </p>
                    <label className="settings-label" htmlFor="tmdb-key">
                        {t('settings_tmdb_key')}
                    </label>
                    <input
                        id="tmdb-key"
                        ref={inputRef}
                        className={`settings-input ${focusZone === 'input' ? 'focused' : ''}`}
                        value={tmdbKey}
                        onChange={(event) => setTmdbKey(event.target.value)}
                        onFocus={() => {
                            setFocusZone('input');
                            setEditing(true);
                        }}
                        onBlur={() => setEditing(false)}
                        // O hook da página fica desligado durante a edição (religá-lo
                        // faria o OK reabrir o teclado em laço), então OK, Concluído,
                        // Cancelar e Voltar fecham o campo por aqui
                        onKeyDown={(event) => {
                            if (!teclaFechaCampo(event)) return;
                            event.preventDefault();
                            event.stopPropagation();
                            inputRef.current?.blur();
                        }}
                        placeholder={t('settings_tmdb_placeholder')}
                        autoComplete="off"
                        spellCheck={false}
                    />

                    <div className="settings-status">
                        {t('settings_tmdb_status')} {hasSavedKey ? t('settings_tmdb_status_saved') : t('settings_tmdb_status_none')}
                    </div>

                    <div className="settings-actions">
                        <button
                            className={`settings-button primary ${focusZone === 'save' ? 'focused' : ''}`}
                            onClick={saveKey}
                        >
                            {t('settings_save_key')}
                        </button>
                        <button
                            className={`settings-button secondary ${focusZone === 'clear' ? 'focused' : ''}`}
                            onClick={clearKey}
                            disabled={!hasSavedKey && !tmdbKey}
                        >
                            {t('settings_remove_key')}
                        </button>
                    </div>
                </section>
            </div>

            {showKidsCats && <KidsCategoriasEditor onClose={() => setShowKidsCats(false)} />}
            {/* Fixo no rodapé: dentro da última seção o aviso saía várias telas abaixo do foco */}
            {message && <p className="settings-toast" role="status">{message}</p>}

            {/* Retrospectiva (Wrapped) */}
            {showWrapped && (
                <WrappedOverlay onClose={() => setShowWrapped(false)} />
            )}

            {showGuide && <RemoteGuide onClose={() => setShowGuide(false)} />}
            {showDiag && (
                <DiagnosticsOverlay
                    onClose={() => setShowDiag(false)}
                    speedTestStreamId={storage.getLastChannel()}
                />
            )}
            {showQr && <QrBackupOverlay onClose={() => setShowQr(false)} />}
            {showHeranca && (
                <HerancaDeProvedor
                    enabled={appFocusZone === 'content'}
                    onDone={(trouxe) => {
                        setShowHeranca(false);
                        setPodeTrazer(origensDaHeranca().length > 0);
                        if (trouxe) {
                            // Os lembretes trazidos ainda não têm timer
                            reminderService.reset();
                            setMessage(t('settings_bring_done'));
                        }
                    }}
                />
            )}
        </div>
    );
}
