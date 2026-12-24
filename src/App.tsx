// Main App Component - NeoStream TV

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { api, foiRebaixadoParaHttp } from './services/api';
import { storage } from './services/storage';
import { Welcome } from './pages/Welcome';
import { Login } from './pages/Login';
import { Home } from './pages/Home';
import { LiveTV } from './pages/LiveTV';
import { Movies } from './pages/Movies';
import { Series } from './pages/Series';
import { Favorites } from './pages/Favorites';
import { MyList } from './pages/MyList';
import { Settings } from './pages/Settings';
import { LanguageSelection } from './pages/LanguageSelection';
import { Sidebar } from './components/Sidebar';
import { ProfileManager } from './components/ProfileManager';
import { GlobalSearch } from './components/GlobalSearch';
import { SetupWizard } from './components/SetupWizard';
import { HerancaDeProvedor } from './components/HerancaDeProvedor';
import { BootLoading } from './components/BootLoading';
import { setupWizard } from './services/wizardState';
import { playlistService, type PlaylistEntry } from './services/playlistService';
import type { Credentials } from './types';
import { parentalService } from './services/parentalService';
import { PinPrompt, PinRecovery } from './components/PinPrompt';
import { profileService } from './services/profileService';
import { escolhaDePerfil } from './services/escolhaDePerfil';
import { migrateScopeOnce, migrateHiddenScope, garantirDonoDosDados, devoOferecerHeranca, adiarHeranca } from './services/profileScope';
import { storageSchema } from './services/storageSchema';
import { accountService } from './services/accountService';
import { bootLastChannel } from './services/liveExtras';
import { reminderService, type Reminder } from './services/reminderService';
import { FocusContext, type FocusZone } from './contexts/FocusContext';
import { useTVNavigation, aprenderCodigoDaTecla } from './hooks/useTVNavigation';
import { useExitPrompt } from './hooks/useExitPrompt';
import { themeService } from './services/themeService';
import { a11yService } from './services/a11yService';
import { configSnapshot } from './services/configSnapshot';
import { installErrorCapture } from './services/diagnostics';
import { applyFlexGapFallback } from './services/flexGap';
import { burnIn } from './services/burnIn';
import { lerFocado } from './services/guiaDeVoz';
import './index.css';
import './flex-gap-fallback.css';
import './aspect-ratio-fallback.css';
import './App.css';
import './components/LivePanels.css';

// Quanto tempo escondido vale como "desligou a TV" (e não como um intervalo).
// Número a combinar com o dono: abaixo disso a espera é curta e não pergunta.
const ESPERA_LONGA_MS = 4 * 60 * 60 * 1000;

type Page = 'home' | 'live' | 'movies' | 'series' | 'mylist' | 'favorites' | 'settings';
type AuthState = 'loading' | 'languageSelection' | 'welcome' | 'login' | 'authenticated' | 'offline' | 'escolhendoPerfil';

// No Tizen real, teclas além de setas/OK/Back (CH±, dígitos, color keys,
// media keys) só chegam ao web app se registradas via tvinputdevice.
const TIZEN_KEYS = [
  'ChannelUp', 'ChannelDown',
  'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  'MediaPlayPause', 'MediaPause', 'MediaPlay', 'MediaStop',
  // O player trata estas no seek/troca de episódio (item 38) — sem registrar
  // aqui, o pressionamento nunca chega ao web app na TV real
  'MediaRewind', 'MediaFastForward', 'MediaTrackPrevious', 'MediaTrackNext',
  // GUIA e INFO: abrem o guia e a agenda do canal na TV ao vivo
  'Guide', 'Info',
];

function registerTizenKeys() {
  const tizen = (window as unknown as {
    tizen?: { tvinputdevice?: { registerKey: (key: string) => void; getKey?: (key: string) => { code?: number } | null } };
  }).tizen;
  if (!tizen?.tvinputdevice) return;
  for (const key of TIZEN_KEYS) {
    try {
      tizen.tvinputdevice.registerKey(key);
    } catch {
      // Tecla não suportada nesse modelo — segue o baile
      continue;
    }
    // O código de GUIA/INFO é a TV quem diz: o número muda de modelo para modelo
    if (key === 'Guide' || key === 'Info') {
      try {
        aprenderCodigoDaTecla(key, tizen.tvinputdevice.getKey?.(key)?.code);
      } catch {
        // Sem getKey: resta o nome da tecla (event.key)
      }
    }
  }
}

/**
 * Versões antigas apagavam só a credencial única no "senha recusada" e
 * deixavam a lista de playlists: a TV abria nas boas-vindas com A e B guardadas.
 * Reativa a ativa (ou a primeira) e segue o boot normal.
 */
function restaurarCredencialDaLista(): Credentials | null {
  const lista = playlistService.list();
  if (lista.length === 0) return null;
  const alvo = lista.find(p => p.id === playlistService.getActiveId()) ?? lista[0];
  // A ativa de sempre: só devolve a credencial. O setActive é para TROCAR de
  // provedor e não precisa rodar para este mesmo.
  if (alvo.id === playlistService.getActiveId()) {
    storage.saveCredentials({ url: alvo.url, username: alvo.username, password: alvo.password });
  } else {
    playlistService.setActive(alvo.id);
  }
  // Memória cheia: nada foi gravado, mas a entrada serve para entrar agora
  return storage.getCredentials() ?? { url: alvo.url, username: alvo.username, password: alvo.password };
}

/** Por que a conferência da conta falhou, na língua de quem olha a TV. */
interface FalhaDoBoot {
  /** Letra grande: é o que se lê a 3 metros, então tem de acertar o motivo. */
  titulo: string;
  texto: string;
}

const TITULO_SEM_CONEXAO = 'Sem conexão com o servidor';
const TITULO_PROVEDOR_COM_PROBLEMA = 'O provedor não está respondendo direito';

const FALHA_DE_REDE: FalhaDoBoot = {
  titulo: TITULO_SEM_CONEXAO,
  texto: 'Suas credenciais foram mantidas. Verifique a rede da TV e pressione OK para tentar de novo — ou use outro login se o problema for do provedor.',
};

function descreverFalhaDoBoot(message: string): FalhaDoBoot {
  if (message.includes('incorretos')) {
    return {
      titulo: 'Usuário ou senha recusados',
      texto: 'O provedor recusou o usuário ou a senha. Suas credenciais continuam guardadas: confira com o provedor ou entre com outro login.',
    };
  }
  const http = message.match(/HTTP (\d{3})/);
  if (http) {
    return { titulo: TITULO_PROVEDOR_COM_PROBLEMA, texto: `O provedor respondeu HTTP ${http[1]}: o problema é dele, não da rede da TV. Suas credenciais foram mantidas.` };
  }
  if (message.includes('página de erro')) {
    return { titulo: TITULO_PROVEDOR_COM_PROBLEMA, texto: 'O provedor respondeu uma página de erro em vez dos dados. Suas credenciais foram mantidas.' };
  }
  // 200 com corpo vazio, sem JSON ou sem user_info: o servidor respondeu, a rede está boa
  if (message.includes('resposta vazia') || message.includes('Resposta inválida')) {
    return { titulo: TITULO_PROVEDOR_COM_PROBLEMA, texto: 'O provedor respondeu, mas sem os dados da conta. Suas credenciais foram mantidas.' };
  }
  if (message.includes('Tempo esgotado')) {
    return { titulo: TITULO_SEM_CONEXAO, texto: 'Tempo esgotado: o provedor demorou demais para responder. Suas credenciais foram mantidas.' };
  }
  return FALHA_DE_REDE;
}

const SEM_ESPACO_NA_TV = 'Não foi possível trocar de playlist: a memória da TV está cheia. Apague algum aplicativo da TV e tente de novo, ou entre por Usar outro login.';

function OfflineRetry({ falha, onRetry, onOtherLogin, onTrocouDePlaylist, onRequestExit, onCancelExit }: {
  falha: FalhaDoBoot;
  onRetry: () => void;
  onOtherLogin: () => void;
  onTrocouDePlaylist: () => void;
  onRequestExit: () => void;
  onCancelExit: () => void;
}) {
  // 0 = tentar de novo, 1 = usar outro login (o erro pode ser do provedor,
  // não da rede — sem esta saída a tela virava beco sem saída), 2+ = as outras
  // playlists já salvas na TV (sem isto era redigitar tudo no D-pad)
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [aviso, setAviso] = useState('');
  // A playlist a trocar, ou 'login' (usar outro login): os dois pedem o mesmo PIN
  const [pedindoPin, setPedindoPin] = useState<PlaylistEntry | 'login' | null>(null);
  // "Esqueci o PIN": quem perdeu o provedor não chega às Configurações, onde
  // ficava o resgate. Sem esta saída, "Usar outro login" virava beco sem saída.
  const [resgatandoPin, setResgatandoPin] = useState(false);
  const outras = useMemo(() => {
    const ativa = playlistService.getActiveId();
    return playlistService.list().filter(p => p.id !== ativa);
  }, []);

  const trocarPara = useCallback((entry: PlaylistEntry) => {
    // Memória cheia: a ativa não mudou, então tentar de novo seria a mesma conta
    if (!playlistService.setActive(entry.id)) {
      setAviso(SEM_ESPACO_NA_TV);
      return;
    }
    onTrocouDePlaylist();
    onRetry();
  }, [onRetry, onTrocouDePlaylist]);

  useTVNavigation({
    // O PIN tem D-pad próprio: dois ouvintes dariam uma tecla, duas ações
    enabled: !pedindoPin,
    onNavigate: (direction) => {
      setAviso('');
      onCancelExit();
      if (direction === 'left' || direction === 'up') setFocusedIndex(i => Math.max(0, i - 1));
      else setFocusedIndex(i => Math.min(1 + outras.length, i + 1));
    },
    onEnter: () => {
      if (focusedIndex === 0) onRetry();
      else if (focusedIndex === 1) pedirOutroLogin();
      else escolherPlaylist(outras[focusedIndex - 2]);
    },
    // Voltar aqui fecha o app (certificação Samsung), como nas boas-vindas;
    // "Usar outro login" é o botão
    onBack: onRequestExit,
  });

  // Outro login troca a senha que resgata o PIN ("esqueci o PIN" compara com a
  // conta atual): com PIN definido, qualquer um com o controle abriria a porta
  function pedirOutroLogin() {
    if (parentalService.isSet()) setPedindoPin('login');
    else onOtherLogin();
  }

  // Trocar de provedor aqui é o mesmo poder das Configurações: mesmo PIN
  function escolherPlaylist(entry: PlaylistEntry | undefined) {
    if (!entry) return;
    if (parentalService.requires('settings')) setPedindoPin(entry);
    else trocarPara(entry);
  }

  // Rede da TV voltou (evento do sistema) → tenta sozinho
  useEffect(() => {
    window.addEventListener('online', onRetry);
    return () => window.removeEventListener('online', onRetry);
  }, [onRetry]);

  return (
    <>
    <div className="app-loading">
      <div className="app-loading-logo">📡</div>
      <p className="app-loading-text">{falha.titulo}</p>
      <p className="app-offline-hint">{falha.texto}</p>
      <div className="app-offline-actions">
        <button
          className={`app-offline-retry ${focusedIndex === 0 ? 'tv-focused' : ''}`}
          onClick={onRetry}
        >
          🔄 Tentar novamente
        </button>
        <button
          className={`app-offline-retry app-offline-secondary ${focusedIndex === 1 ? 'tv-focused' : ''}`}
          onClick={pedirOutroLogin}
        >
          👤 Usar outro login
        </button>
      </div>
      {outras.length > 0 && (
        <div className="app-offline-playlists">
          {outras.map((entry, i) => (
            <button
              key={entry.id}
              className={`app-offline-retry app-offline-secondary ${focusedIndex === i + 2 ? 'tv-focused' : ''}`}
              onClick={() => escolherPlaylist(entry)}
            >
              📋 Usar {entry.alias}
            </button>
          ))}
        </div>
      )}
      {aviso && <p className="app-offline-hint" role="alert">{aviso}</p>}
    </div>
    {/* Fora do .app-loading: filho dele pegava a margem do fallback de gap e o véu descia */}
    {pedindoPin && resgatandoPin && (
      <PinRecovery
        onRecovered={() => {
          // A senha da conta conferiu e o PIN saiu: segue o que foi pedido
          const alvo = pedindoPin;
          setResgatandoPin(false);
          setPedindoPin(null);
          if (alvo === 'login') onOtherLogin();
          else trocarPara(alvo);
        }}
        onCancel={() => setResgatandoPin(false)}
      />
    )}
    {pedindoPin && !resgatandoPin && (
      <PinPrompt
        title={pedindoPin === 'login' ? 'Usar outro login' : 'Trocar de playlist'}
        onForgot={parentalService.podeResgatar() ? () => setResgatandoPin(true) : undefined}
        hint={pedindoPin === 'login'
          ? 'Digite o PIN parental para entrar com outra conta.'
          : 'Digite o PIN parental para usar outra playlist.'}
        parental
        onSubmit={async (pin) => {
          const ok = await parentalService.verify(pin);
          if (!ok) return false;
          const alvo = pedindoPin;
          setPedindoPin(null);
          if (alvo === 'login') onOtherLogin();
          else trocarPara(alvo);
          return true;
        }}
        onCancel={() => setPedindoPin(null)}
      />
    )}
    </>
  );
}

/**
 * Aviso de lembrete (item 3): OK assiste, Voltar dispensa.
 *
 * Enquanto ele está na tela o App muda a zona de foco pra 'overlay', então as
 * páginas e a sidebar se desligam sozinhas. Sem isso o mesmo OK pausava o
 * vídeo por baixo e ainda trocava o "último canal" do usuário.
 */
function ReminderToast({ reminder, jaComecou, onWatch, onDismiss }: {
  reminder: Reminder;
  /** O aviso chegou depois da hora (TV em espera): "começa já" seria mentira */
  jaComecou: boolean;
  onWatch: () => void;
  onDismiss: () => void;
}) {
  // O OK que fecha o teclado da TV (veio de um campo de texto) não é "Assistir agora": o segundo OK é
  useTVNavigation({ onEnter: (deCampoDeTexto) => { if (!deCampoDeTexto) onWatch(); }, onBack: onDismiss });
  return (
    <div className="reminder-toast">
      <span className="reminder-toast-text">
        🔔 {reminder.programTitle} {jaComecou ? 'já começou' : 'começa já'} em {reminder.channelName}
      </span>
      <button className="app-offline-retry tv-focused" onClick={onWatch}>
        ▶ Assistir agora
      </button>
      <span className="reminder-toast-hint">OK assiste · Voltar dispensa</span>
    </div>
  );
}

/**
 * Aviso de "aperte Voltar de novo pra sair".
 *
 * Era JSX solto dentro do return do app principal — que as telas de idioma,
 * boas-vindas e login nunca alcançam, porque elas saem por `return` antes.
 * Resultado: nessas telas a saída podia ser armada sem nenhum aviso na tela.
 * Como componente, o mesmo aviso serve os dois caminhos.
 */
function ExitToast({ visivel, sobreTelaCheia = false }: { visivel: boolean; sobreTelaCheia?: boolean }) {
  if (!visivel) return null;
  return (
    <div className={`app-exit-toast${sobreTelaCheia ? ' app-exit-toast-sobre-tela' : ''}`} role="status">
      Pressione Voltar de novo para sair do NeoStream
    </div>
  );
}

function App() {
  const [authState, setAuthState] = useState<AuthState>('loading');
  // Espelho para ouvintes que vivem fora do render (visibilitychange)
  const authStateRef = useRef<AuthState>('loading');
  useEffect(() => {
    authStateRef.current = authState;
  }, [authState]);
  // "Quem está assistindo?" é do ligar da TV: decidida uma vez por abertura do
  // app (e de novo depois de uma noite de espera)
  // (um reload do próprio app, como trocar de playlist, não é ligar a TV de novo)
  const perfilDecidido = useRef(escolhaDePerfil.veioDeRecarga());
  // Só a troca de playlist não liga a TV: não abre o player sozinho. As outras recargas
  // ("Tentar novamente", restaurar ponto, 🔴 da rede) seguem o "Ligar e assistir"
  const bootVeioDeRecarga = useRef(escolhaDePerfil.veioDeTrocaDePlaylist());
  useEffect(() => {
    escolhaDePerfil.gastarMarcaDeRecarga();
  }, []);
  const avisoRef = useRef<{ reminder: Reminder } | null>(null);
  const escondidoEm = useRef<number | null>(null);
  const lembretesArmados = useRef(false);
  // A escolha veio de uma espera longa (o app já estava aberto): os lembretes
  // estão suspensos e o perfil pode continuar o mesmo
  const voltouDaEspera = useRef(false);
  const perfilAoEscolher = useRef<string | null>(null);
  // O app abriu já tocando o último canal ("Ligar e assistir"): responder "trazer
  // tudo" remonta a TV ao vivo e o canal precisa continuar tocando
  const abriuTocandoCanal = useRef(false);
  const [currentPage, setCurrentPage] = useState<Page>('home');
  const [focusZone, setFocusZone] = useState<FocusZone>('content');
  const [showProfileManager, setShowProfileManager] = useState(false);
  // Troca de perfil remonta a página atual (refetch com o gate kids certo)
  const [profileTick, setProfileTick] = useState(0);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  // Fluxo ➕ Adicionar playlist: Login abre em branco
  const [addingPlaylist, setAddingPlaylist] = useState(false);
  // Lembretes vivem no App: disparam em QUALQUER página (na LiveTV só,
  // o aviso morria ao sair da página e o timer era recriado a cada volta)
  const [activeReminder, setActiveReminder] = useState<{ reminder: Reminder; jaComecou: boolean } | null>(null);
  // O espelho é escrito junto com o state (e não em effect): o visibilitychange
  // pode chegar antes do render do aviso que acabou de disparar
  const definirAviso = useCallback((aviso: { reminder: Reminder; jaComecou: boolean } | null) => {
    avisoRef.current = aviso;
    setActiveReminder(aviso);
  }, []);
  // Assistente de primeira configuração (item 60): só depois do primeiro login
  const [showWizard, setShowWizard] = useState(false);
  // Provedor novo sem dado, com favoritos e progresso em outro: pergunta uma vez (item 18)
  const [perguntaHeranca, setPerguntaHeranca] = useState(false);
  // Espelho da pergunta aberta: a volta de uma espera longa (que reabre a escolha
  // de perfil) e o aviso de lembrete decidem a zona de foco por ele
  const perguntaHerancaRef = useRef(false);
  useEffect(() => {
    perguntaHerancaRef.current = perguntaHeranca;
  }, [perguntaHeranca]);
  // Sair com PIN: ver mais abaixo (declarado aqui porque a volta da espera o fecha)
  const [pedindoPinSair, setPedindoPinSair] = useState(false);
  const [resgatandoSair, setResgatandoSair] = useState(false);
  // Remontar a LiveTV à força: é assim que o "Assistir agora" de um lembrete
  // funciona quando o usuário JÁ está na TV ao Vivo (trocar de página seria
  // um no-op e a flag de autoplay ficaria armada pra uma visita futura)
  const [liveTick, setLiveTick] = useState(0);
  // Voltar tem uma cadeia só no app inteiro: conteúdo → sidebar → Home →
  // aviso de saída → sair. A ponta dessa cadeia mora aqui porque o aviso
  // aparece em cima de qualquer página.
  const { armado: exitArmado, pedirSaida, desarmar: desarmarSaida } = useExitPrompt();

  // O armamento vive no App e sobrevive à troca de tela — trocar de
  // `authState` não desmonta nada, só troca o ramo do render. Sem desarmar
  // aqui, um Voltar apertado por engano na tela de idioma continuava valendo
  // do outro lado: o usuário escolhia o idioma, caía na Welcome e o PRIMEIRO
  // Voltar dela fechava o app, porque o hook via o timer ainda pendente.
  //
  // `desarmarSaida` é `useCallback` com deps vazias, então este efeito só roda
  // quando `authState` muda de verdade — não a cada render, o que desarmaria
  // no mesmo instante em que armou.
  useEffect(() => {
    desarmarSaida();
  }, [authState, desarmarSaida]);


  // Enquanto o aviso está na tela ele é o dono das teclas. A zona muda JUNTO
  // com quem mostra e esconde o aviso — dentro de um effect a regra
  // react-hooks/set-state-in-effect proíbe, e o cleanup ainda por cima
  // rodaria DEPOIS do "Assistir agora", desfazendo a zona que ele escolheu.
  const zoneBeforeReminder = useRef<FocusZone>('content');
  // Espelho da zona atual: o ref é escrito em effect, nunca no render
  const focusZoneRef = useRef<FocusZone>('content');
  useEffect(() => {
    focusZoneRef.current = focusZone;
  }, [focusZone]);

  // Dois lembretes próximos: o segundo espera na fila até o primeiro fechar.
  // `abertoRef` espelha o aviso na tela de forma síncrona (o state só chega no
  // próximo render, e dois disparos seguidos veriam "nada aberto").
  const filaAvisos = useRef<Reminder[]>([]);
  const abertoRef = useRef(false);

  // O "já começou" é decidido na hora em que o aviso APARECE, não quando o
  // lembrete disparou: o segundo da fila pode subir 45s depois do disparo
  const avisoDe = (reminder: Reminder) => {
    return { reminder, jaComecou: reminder.startMs <= Date.now() };
  };

  const showReminderToast = useCallback((reminder: Reminder) => {
    if (abertoRef.current) {
      filaAvisos.current.push(reminder);
      return;
    }
    // Só o primeiro guarda a zona: o segundo guardaria 'overlay' (a do aviso
    // anterior) e Voltar devolvia o app a uma zona sem dono
    abertoRef.current = true;
    // O aviso é para ser lido: com a tela escurecida o primeiro OK dele
    // só acenderia a tela
    burnIn.acordar();
    zoneBeforeReminder.current = focusZoneRef.current;
    definirAviso(avisoDe(reminder));
    setFocusZone('overlay');
    // O aviso aparece sem tecla: com o Guia de Voz ligado ninguém o ouviria
    lerFocado();
  }, [definirAviso]);

  /** Fecha o aviso atual; há outro na fila, ele assume sem soltar a zona. */
  const hideReminderToast = useCallback((limparFila = false) => {
    if (limparFila) filaAvisos.current = [];
    const proximo = filaAvisos.current.shift();
    if (proximo) {
      definirAviso(avisoDe(proximo));
      // Quem não vê a tela não ouviria o segundo aviso
      lerFocado();
      return;
    }
    abertoRef.current = false;
    definirAviso(null);
    // O espelho da zona também volta na hora: um aviso novo que dispare na
    // mesma passada guardaria 'overlay' como zona de volta (o effect só atualiza depois)
    if (focusZoneRef.current === 'overlay') focusZoneRef.current = zoneBeforeReminder.current;
    // Só devolve a zona se ela ainda for a NOSSA: quem dispensou o aviso
    // abrindo outra coisa já escolheu a zona dele
    setFocusZone(zone => (zone === 'overlay' ? zoneBeforeReminder.current : zone));
  }, [definirAviso]);

  /**
   * Voltou ao app com um aviso aberto: recente, ele continua (texto refeito pela
   * hora de agora); velho, sai com a fila. Devolve se ele continua.
   */
  const reavaliarAviso = useCallback((): boolean => {
    if (!abertoRef.current) return false;
    const aberto = avisoRef.current?.reminder;
    if (aberto && aberto.startMs >= Date.now() - 10 * 60_000) {
      definirAviso(avisoDe(aberto));
      return true;
    }
    hideReminderToast(true);
    return false;
  }, [definirAviso, hideReminderToast]);

  // Lembretes são timers EM MEMÓRIA amarrados à chave do provedor: trocar de
  // provedor sem recarregar a página (➕, Sair e entrar, tela sem conexão)
  // deixaria o aviso do antigo disparando dentro do novo, e o "Assistir agora"
  // tocaria o canal de mesmo número do provedor errado. Fila e aviso saem
  // ANTES do reset: ele pode disparar o aviso do provedor novo.
  const trocouDeProvedor = useCallback((rearmar: boolean) => {
    filaAvisos.current = [];
    if (abertoRef.current) hideReminderToast();
    if (rearmar) reminderService.reset();
    else reminderService.parar();
  }, [hideReminderToast]);

  // Pergunta de herança (item 18). Com um aviso de lembrete no ar a zona é
  // dele: ele devolve 'overlay' (a pergunta) ao fechar, não 'content'.
  const perguntarHerancaSeCabe = useCallback(() => {
    // A resposta vale para a casa toda: não é para a criança dar (as Configurações a reabrem)
    // e fica pendente: a criança assistir um minuto no provedor novo não pode apagar a pergunta do adulto
    if (profileService.getActiveProfile()?.isKids) {
      if (devoOferecerHeranca()) adiarHeranca();
      // Pergunta que estava aberta antes de uma escolha de perfil que caiu no
      // Kids: fecha (segue pendente para o adulto) e devolve a zona ao conteúdo
      if (perguntaHerancaRef.current) {
        setPerguntaHeranca(false);
        if (abertoRef.current) zoneBeforeReminder.current = 'content';
        else setFocusZone('content');
      }
      return;
    }
    if (!devoOferecerHeranca()) return;
    setPerguntaHeranca(true);
    if (abertoRef.current) zoneBeforeReminder.current = 'overlay';
    else {
      // O espelho acompanha na hora: o state pode já ser 'overlay' e o effect não rodaria
      focusZoneRef.current = 'overlay';
      setFocusZone('overlay');
    }
  }, []);

  useEffect(() => {
    registerTizenKeys();
    // PRIMEIRO de tudo: a versão do esquema é decidida olhando se já existe
    // dado no aparelho. Rodar depois de profileService.initialize() (que grava
    // os perfis padrão) fazia TODA instalação nova parecer antiga.
    storageSchema.migrate();
    // Antes só o ProfileManager inicializava: até o usuário abrir o
    // gerenciador não havia perfil ativo e o gate Kids ficava inerte
    profileService.initialize();
    // Logo depois do initialize e ANTES de qualquer leitura de dado escopado
    // (checkAuth já lê o último canal)
    migrateScopeOnce();
    // Segunda leva: a ocultação de canais virou dado de perfil depois
    migrateHiddenScope();
    playlistService.migrate();
    // O dado que já existe passa a ser do provedor ativo (item 18)
    garantirDonoDosDados();
    themeService.apply();
    a11yService.apply();
    // Tizen 5.5/6.0 não têm `gap` em flexbox: sem isto, os itens de 102
    // containers ficam colados na TV (e só na TV)
    applyFlexGapFallback();
    // Sem console aberto numa TV, o anel de erros é a única testemunha
    installErrorCapture();
    // Menu parado por horas marca painel OLED (item 78)
    burnIn.install();
    // Retrato semanal das preferências (item 62)
    configSnapshot.maybeTake();
    // subscribe ANTES de init: o init dispara na hora os lembretes cuja
    // janela de aviso já passou, e com a ordem invertida esse disparo ia pra
    // uma lista de ouvintes VAZIA — quem ligasse a TV 20s depois da hora
    // simplesmente nunca via o aviso, e ele não era reagendado.
    const cancelar = reminderService.subscribe(reminder => showReminderToast(reminder));
    // O init mora no efeito logo abaixo: com a pergunta "Quem está assistindo?"
    // o perfil dono dos lembretes só se sabe depois da escolha
    // TV em espera pausa o JavaScript: ao voltar, reagenda pela hora de verdade
    // (true: o lembrete que venceu durante a espera avisa "já começou")
    const aoVoltar = () => {
      if (document.visibilityState === 'hidden') {
        escondidoEm.current = Date.now();
        return;
      }
      if (document.visibilityState !== 'visible') return;
      // Quem desliga a TV no meio de um filme volta com a tela já escura: sem
      // acender, o primeiro OK da escolha só acenderia (e o player já saiu,
      // então o escurecimento passa a valer na hora)
      burnIn.acordar();
      const ficouFora = escondidoEm.current === null ? 0 : Date.now() - escondidoEm.current;
      escondidoEm.current = null;
      // Uma noite de espera é "ligar a TV" de novo: o perfil da véspera não
      // continua aberto (e o PIN dele, muito menos). Espera curta não pergunta.
      const longa = ficouFora >= ESPERA_LONGA_MS;
      if (longa && authStateRef.current === 'authenticated' && escolhaDePerfil.devePerguntar()) {
        // Com a escolha na tela ninguém vê o aviso: os timers esperam parados
        // (a lista guardada fica intacta) e o OK rearma com "já começou"
        reminderService.suspender();
        voltouDaEspera.current = true;
        perfilAoEscolher.current = profileService.getActiveProfile()?.id ?? null;
        // O que estava aberto antes da noite não volta por cima da Home
        setShowProfileManager(false);
        setShowGlobalSearch(false);
        setShowWizard(false);
        setPedindoPinSair(false);
        setResgatandoSair(false);
        // Aviso aberto na hora de desligar: continua dono das teclas (a página
        // por baixo não recebe o OK dele), com o texto refeito pela hora de agora.
        // A pergunta de trazer dados também continua aberta: volta a ser a dona
        // das teclas quando a escolha terminar (o Kids a fecha e a deixa pendente)
        const zonaDeVolta: FocusZone = perguntaHerancaRef.current ? 'overlay' : 'content';
        if (reavaliarAviso()) zoneBeforeReminder.current = zonaDeVolta;
        else setFocusZone(zonaDeVolta);
        setAuthState('escolhendoPerfil');
        return;
      }
      // Fora do app aberto (login do ➕, escolha, sem conexão) não há quem veja
      // o aviso: os timers esperam parados e a volta ao app os rearma
      if (authStateRef.current !== 'authenticated') {
        if (longa) perfilDecidido.current = false;
        if (lembretesArmados.current) {
          reminderService.suspender();
          voltouDaEspera.current = true;
          if (longa && perfilAoEscolher.current === null) perfilAoEscolher.current = profileService.getActiveProfile()?.id ?? null;
        }
        return;
      }
      reminderService.reset(true);
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      cancelar();
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [showReminderToast, reavaliarAviso]);

  // Lembretes só armam com o perfil decidido (o boot, o 'sem conexão' e a
  // escolha ainda não sabem de quem são): o aviso que vence antes disso
  // aparece na Home.
  useEffect(() => {
    if (authState !== 'authenticated') return;
    // Aviso que disparou com o login do ➕ aberto (onde os 45 s não contam) ou
    // durante a escolha: não fica guardado para dizer "começa já" horas depois
    // (adiado um instante: o state não se muda no corpo do effect)
    void Promise.resolve().then(reavaliarAviso);
    if (lembretesArmados.current) {
      // De volta ao app depois de uma espera fora dele: os suspensos rearmam e
      // o que venceu nesse meio-tempo avisa "já começou"
      if (voltouDaEspera.current) {
        voltouDaEspera.current = false;
        reminderService.reset(true);
      }
      return;
    }
    lembretesArmados.current = true;
    reminderService.init();
  }, [authState, reavaliarAviso]);

  // O aviso some sozinho depois de 45s, contados de quando ele aparece na tela
  useEffect(() => {
    if (!activeReminder || authState !== 'authenticated') return;
    const timeout = setTimeout(() => hideReminderToast(), 45000);
    return () => clearTimeout(timeout);
  }, [activeReminder, hideReminderToast, authState]);

  // O wizard cobre a tela inteira: sem mudar a zona de foco, a página por
  // baixo (que só testa `=== 'content'`) continuaria recebendo as MESMAS
  // teclas e cada OK dispararia duas ações
  const openWizard = useCallback(() => {
    setShowWizard(true);
    // Aviso de lembrete já no ar: ele é o dono da zona e a devolve ao fechar. Devolver 'content'
    // deixaria o assistente na tela com a página por baixo recebendo as mesmas teclas
    if (abertoRef.current) zoneBeforeReminder.current = 'overlay';
    else {
      // O espelho acompanha na hora: o state pode já ser 'overlay' e o effect não rodaria
      focusZoneRef.current = 'overlay';
      setFocusZone('overlay');
    }
  }, []);

  const closeWizard = useCallback(() => {
    setShowWizard(false);
    // A pergunta de herança espera o assistente fechar: a zona é dela
    setFocusZone(perguntaHeranca ? 'overlay' : 'content');
  }, [perguntaHeranca]);

  // O gerenciador de perfis é aberto DE DENTRO da sidebar, e a sidebar mantém
  // o handler global de teclas vivo enquanto tiver o foco. Sem trocar a zona,
  // um ↓ movia os dois ao mesmo tempo e o OK seguinte trocava o perfil E
  // executava o "Sair" da sidebar — apagando as credenciais do aparelho.
  const openProfileManager = useCallback(() => {
    setShowProfileManager(true);
    setFocusZone('overlay');
  }, []);

  const closeProfileManager = useCallback(() => {
    setShowProfileManager(false);
    // Volta pra sidebar (não pro conteúdo): é de lá que o modal foi aberto.
    // Aviso de lembrete no ar (o da troca de perfil, por exemplo) segue dono
    // das teclas: o Voltar dele é que devolve a sidebar
    if (abertoRef.current) {
      zoneBeforeReminder.current = 'sidebar';
      return;
    }
    setFocusZone('sidebar');
  }, []);

  // Timers e toast de lembrete são estado EM MEMÓRIA amarrado à
  // chave do perfil anterior: sem re-armar, o aviso de um perfil
  // aparece dentro do outro
  const aoTrocarDePerfil = () => {
    // OK no MESMO perfil da véspera: nada a limpar, os lembretes dele seguem
    // (o entrarNoApp os rearma com "já começou")
    const mesmo = perfilAoEscolher.current !== null && profileService.getActiveProfile()?.id === perfilAoEscolher.current;
    perfilAoEscolher.current = null;
    if (mesmo) {
      setProfileTick(t => t + 1);
      return;
    }
    // Fila e aviso do perfil anterior saem ANTES do reset: o reset
    // pode disparar o aviso do perfil novo, que não pode ser apagado
    filaAvisos.current = [];
    if (abertoRef.current) hideReminderToast();
    reminderService.reset();
    voltouDaEspera.current = false;
    setProfileTick(t => t + 1);
  };

  // Conferência da credencial em voo: o Voltar no spinner aborta por aqui
  const bootAbortRef = useRef<AbortController | null>(null);
  const [falhaDoBoot, setFalhaDoBoot] = useState<FalhaDoBoot>(FALHA_DE_REDE);

  // O que vem depois da conta conferida (e do perfil escolhido, quando há
  // escolha): o último canal é do PERFIL, então só se lê aqui
  const entrarNoApp = useCallback(() => {
    perfilDecidido.current = true;
    // O perfil está aberto (PIN digitado na escolha, ou nada a perguntar): a
    // conta de agora passa a ser a dona do PIN dele
    profileService.recarimbarPerfilAtivo();
    // "Ligar e assistir": abre direto na TV ao vivo tocando o último canal (o do provedor ativo,
    // que cada provedor guarda separado). Só a recarga da TROCA de playlist (Configurações)
    // abre na Home, como sempre abriu; as outras recargas continuam abrindo o canal
    const deRecarga = bootVeioDeRecarga.current;
    bootVeioDeRecarga.current = false;
    if (!deRecarga && bootLastChannel.get() && storage.getLastChannel()) {
      sessionStorage.setItem('neostream_autoplay_last', '1');
      abriuTocandoCanal.current = true;
      setCurrentPage('live');
      // A zona pode ter ficado em 'sidebar' (Sair pela barra, espera, entrar de novo): o player
      // e a barra ouviriam o controle juntos. A pergunta e o assistente, se vierem, assumem 'overlay'
      if (abertoRef.current) {
        zoneBeforeReminder.current = 'content';
      } else {
        focusZoneRef.current = 'content';
        setFocusZone('content');
      }
    }
    setAuthState('authenticated');
    // Só agora, com o perfil decidido: a pergunta de trazer dados é do adulto
    // (no Kids fica pendente) e nunca disputa a tela com "Quem está assistindo?".
    // Antes do assistente: ele assume a zona e a pergunta espera o fechar.
    perguntarHerancaSeCabe();
    if (!setupWizard.isDone()) openWizard();
  }, [openWizard, perguntarHerancaSeCabe]);

  const checkAuth = useCallback(async () => {
    if (!storage.hasSettings()) {
      setAuthState('languageSelection');
      return;
    }

    // Uma conferência por vez: a nova derruba a anterior. Com duas em voo
    // (o StrictMode do main.tsx roda este efeito duas vezes no dev; um retry
    // pode chegar com outra ainda pendente) o Voltar só alcançava a última,
    // e a outra, respondendo depois, levava o usuário pra dentro do app por
    // cima da tela que ele escolheu.
    bootAbortRef.current?.abort();
    const tentativa = new AbortController();
    bootAbortRef.current = tentativa;
    try {
      const credentials = storage.getCredentials() ?? restaurarCredencialDaLista();
      if (credentials) {
        // Try to authenticate with saved credentials
        // O payload traz validade, conexões e status da conta — era descartado
        // Com o sinal abortado o authenticate REJEITA, mesmo que a resposta
        // chegue depois: daqui pra baixo a tentativa ainda vale
        const auth = await api.authenticate(credentials.url, credentials.username, credentials.password, tentativa.signal);
        accountService.save(auth, foiRebaixadoParaHttp(credentials.url, api.getBaseUrl()));
        if (!perfilDecidido.current && escolhaDePerfil.devePerguntar()) {
          setAuthState('escolhendoPerfil');
          return;
        }
        entrarNoApp();
      } else {
        // No credentials saved - show welcome screen
        setAuthState('welcome');
      }
    } catch (err) {
      // Abortada (Voltar ou tentativa mais nova): quem abortou já decidiu a
      // tela, e isto não é falha de login — nada de "sem conexão" por cima
      // do spinner da tentativa nova
      if (tentativa.signal.aborted) return;
      console.error('Auto-login failed:', err);
      // Credencial só sai daqui pelo "Sair": o painel pode ter recusado por
      // engano, ficado fora do ar ou respondido 403, e apagar obrigava a
      // redigitar tudo no D-pad (e escondia as outras playlists salvas).
      // A tela diz o motivo real e oferece o login e as outras playlists.
      const message = err instanceof Error ? err.message : '';
      setFalhaDoBoot(descreverFalhaDoBoot(message));
      setAuthState('offline');
    }
  }, [entrarNoApp]);

  // Voltar no spinner do boot: desiste da tentativa e mostra a tela de sem
  // conexão, que tem "tentar de novo" e "usar outro login"
  const cancelarBoot = useCallback(() => {
    bootAbortRef.current?.abort();
    setFalhaDoBoot(FALHA_DE_REDE);
    setAuthState('offline');
  }, []);

  useEffect(() => {
    void Promise.resolve().then(checkAuth);
  }, [checkAuth]);

  const handleGoToLogin = () => {
    // Pelas boas-vindas nunca é "adicionar playlist". A flag podia sobrar de
    // um ➕ abandonado (idioma → checkAuth → sair da conta) e aí o Voltar do
    // Login mandava pro app principal sem conta nenhuma.
    setAddingPlaylist(false);
    setAuthState('login');
  };

  // Voltar do Login: no ➕ Adicionar playlist volta pro app na mesma página
  // (currentPage continua 'settings'; Configurações remonta, então abre do
  // começo) e sem autenticar de novo; no primeiro uso volta pras boas-vindas.
  const handleLoginBack = () => {
    // Com conta guardada (veio da tela sem conexão), volta a ela
    const destino: AuthState = addingPlaylist ? 'authenticated' : storage.getCredentials() ? 'offline' : 'welcome';
    setAddingPlaylist(false);
    // Uma noite fora do app aberto (incluindo o Login do ➕): o perfil da véspera
    // pergunta de novo
    if (destino === 'authenticated' && !perfilDecidido.current && escolhaDePerfil.devePerguntar()) {
      setAuthState('escolhendoPerfil');
      return;
    }
    // Nada a perguntar agora: a abertura está decidida (como no handleLoginSuccess)
    if (destino === 'authenticated') perfilDecidido.current = true;
    setAuthState(destino);
  };

  const handleLoginSuccess = () => {
    setAddingPlaylist(false);
    // Boot sem conexão + "Usar outro login": é o mesmo ligar da TV, e sem
    // passar pela escolha o último perfil entrava sem o PIN dele
    if (!perfilDecidido.current && escolhaDePerfil.devePerguntar()) {
      // O provedor mudou: o aviso e a fila do anterior saem já, e os lembretes
      // do novo só armam com o perfil decidido (a escolha rearma e avisa na Home)
      trocouDeProvedor(false);
      voltouDaEspera.current = false;
      perfilAoEscolher.current = null;
      setAuthState('escolhendoPerfil');
      return;
    }
    perfilDecidido.current = true;
    profileService.recarimbarPerfilAtivo();
    setAuthState('authenticated');
    trocouDeProvedor(true);
    perguntarHerancaSeCabe();
    // Primeira vez: fecha o fluxo de configuração (fundo, cor, tamanho).
    // Ao ADICIONAR uma playlist extra o assistente não volta.
    if (!setupWizard.isDone() && !addingPlaylist) openWizard();
  };

  // Sair apaga a conta e as playlists, e a senha da conta é o que resgata um PIN
  // esquecido: com PIN definido, só quem o sabe sai (em qualquer perfil)
  const pedirLogout = () => {
    if (!parentalService.isSet()) {
      handleLogout();
      return;
    }
    // O PIN tem D-pad próprio: a sidebar se cala enquanto ele está na tela
    setPedindoPinSair(true);
    setFocusZone('overlay');
  };

  const handleLogout = () => {
    api.logout();
    storage.clearCredentials();
    // A credencial também vive na playlist, em texto claro: sair sem limpar
    // isso deixava a conta do dono anterior pronta pra ser reativada
    playlistService.clearAll();
    accountService.clear();
    // Sem provedor ativo não há lembrete para armar: só para os do anterior
    trocouDeProvedor(false);
    setAuthState('welcome');
  };

  const handlePageChange = (page: string) => {
    if (page === 'search') {
      setShowGlobalSearch(true);
      setFocusZone('overlay');
      return;
    }
    desarmarSaida(); // navegar é sinal de que ele NÃO quer sair
    setCurrentPage(page as Page);
    setFocusZone('content'); // Reset focus to content when changing pages
  };

  // Loading screen
  if (authState === 'loading') {
    return <BootLoading onCancel={cancelarBoot} />;
  }

  // Sem rede no boot: credencial preservada, retry por OK
  if (authState === 'offline') {
    return (
      <>
      <OfflineRetry
        falha={falhaDoBoot}
        onRetry={() => {
          setAuthState('loading');
          void checkAuth();
        }}
        onOtherLogin={handleGoToLogin}
        // Só desarma: o perfil ainda não foi decidido, e quem arma os lembretes é
        // o efeito de 'authenticated' (ou o reset da escolha de perfil)
        onTrocouDePlaylist={() => trocouDeProvedor(false)}
        onRequestExit={pedirSaida}
        onCancelExit={desarmarSaida}
      />
      <ExitToast visivel={exitArmado} />
      </>
    );
  }

  // Quem está assistindo? Antes do app principal existir: o último canal e a
  // Home leem dado do perfil, que ainda não foi escolhido
  if (authState === 'escolhendoPerfil') {
    return (
      <>
        <ProfileManager
          escolher={{ onVoltar: pedirSaida, onMexer: desarmarSaida }}
          onClose={entrarNoApp}
          onProfileSwitched={aoTrocarDePerfil}
        />
        <ExitToast visivel={exitArmado} sobreTelaCheia />
      </>
    );
  }

  // Language selection screen (first time user)
  if (authState === 'languageSelection') {
    return (
      <>
        <LanguageSelection onComplete={checkAuth} onRequestExit={pedirSaida} onCancelExit={desarmarSaida} />
        <ExitToast visivel={exitArmado} />
      </>
    );
  }

  // Welcome screen (no playlist configured)
  if (authState === 'welcome') {
    return (
      <>
        <Welcome onGoToLogin={handleGoToLogin} onRequestExit={pedirSaida} onCancelExit={desarmarSaida} />
        <ExitToast visivel={exitArmado} />
      </>
    );
  }

  // Login screen
  if (authState === 'login') {
    // O 🌐 do Login troca o idioma ali mesmo: sair para 'languageSelection'
    // concluía no checkAuth do boot e jogava fora o formulário (e o ➕)
    return <Login onLoginSuccess={handleLoginSuccess} startBlank={addingPlaylist} onBack={handleLoginBack} />;
  }

  // Main app with sidebar
  return (
    <FocusContext.Provider value={{ focusZone, setFocusZone }}>
      <div className="app">
        <Sidebar
          activeItem={currentPage}
          onItemSelect={handlePageChange}
          onLogout={pedirLogout}
          onProfileClick={openProfileManager}
          onBack={() => {
            // Na sidebar, Voltar sobe um degrau: qualquer página → Home;
            // já na Home, é o pedido de saída.
            if (currentPage !== 'home') handlePageChange('home');
            else pedirSaida();
          }}
          focused={focusZone === 'sidebar'}
        />
        <main className="app-content" key={profileTick}>
          {currentPage === 'home' && <Home onNavigate={handlePageChange} onRequestExit={pedirSaida} onCancelExit={desarmarSaida} />}
          {currentPage === 'live' && <LiveTV key={liveTick} />}
          {currentPage === 'movies' && <Movies />}
          {currentPage === 'series' && <Series />}
          {currentPage === 'mylist' && <MyList onNavigate={handlePageChange} />}
          {currentPage === 'favorites' && <Favorites onNavigate={handlePageChange} />}
          {currentPage === 'settings' && <Settings onAddPlaylist={() => { setAddingPlaylist(true); setAuthState('login'); }} />}
        </main>

        {/* Aviso de saída: a Home era a dona dele, mas a cadeia de Voltar
            termina aqui e o aviso precisa aparecer com a sidebar focada. */}
        <ExitToast visivel={exitArmado} />

        {/* Profile Manager Modal */}
        {/* Aviso de lembrete — acima de tudo, com D-pad próprio */}
        {activeReminder && (
          <ReminderToast
            reminder={activeReminder.reminder}
            jaComecou={activeReminder.jaComecou}
            onWatch={() => {
              // A LiveTV consome a flag no mount e já abre tocando o canal
              sessionStorage.setItem('neostream_autoplay_last', '1');
              storage.setLastChannel(activeReminder.reminder.streamId);
              // Quem estava na fila ainda não foi visto (já saiu da lista
              // guardada ao disparar): assume o lugar, por cima do player
              const proximo = filaAvisos.current.shift();
              abertoRef.current = !!proximo;
              zoneBeforeReminder.current = 'content';
              definirAviso(proximo ? avisoDe(proximo) : null);
              // Já estando na LiveTV, trocar de página não remontaria nada:
              // a key força o mount e o caminho de consumo da flag roda
              if (currentPage === 'live') setLiveTick(tick => tick + 1);
              else setCurrentPage('live');
              // Um overlay aberto por cima (perfis, busca, assistente) deixaria
              // o player rodando embaixo dele
              setShowProfileManager(false);
              setShowGlobalSearch(false);
              // O assistente também: voltaria na próxima abertura por não estar concluído
              setShowWizard(false);
              setPedindoPinSair(false);
              setResgatandoSair(false);
              // A pergunta de herança fica pendente: volta na próxima abertura
              if (perguntaHeranca) adiarHeranca();
              setPerguntaHeranca(false);
              setFocusZone(proximo ? 'overlay' : 'content');
            }}
            onDismiss={() => hideReminderToast()}
          />
        )}

        {showWizard && <SetupWizard onFinish={closeWizard} enabled={!activeReminder} />}

        {perguntaHeranca && !showWizard && (
          <HerancaDeProvedor
            enabled={!activeReminder}
            adiarAoVoltar
            onDone={(trouxe) => {
              setPerguntaHeranca(false);
              const tocandoCanal = abriuTocandoCanal.current;
              abriuTocandoCanal.current = false;
              if (trouxe) {
                // A página já leu o progresso ao montar, e os lembretes
                // trazidos ainda não têm timer
                reminderService.reset();
                // Remontar a TV ao vivo desligaria o canal que "Ligar e assistir"
                // abriu por baixo da pergunta: a flag de autoplay já foi consumida
                if (tocandoCanal && currentPage === 'live' && storage.getLastChannel()) {
                  sessionStorage.setItem('neostream_autoplay_last', '1');
                }
                setProfileTick(t => t + 1);
              }
              // Aviso de lembrete no ar segue dono das teclas
              if (abertoRef.current) zoneBeforeReminder.current = 'content';
              else setFocusZone('content');
            }}
          />
        )}

        {pedindoPinSair && resgatandoSair && (
          <PinRecovery
            enabled={!activeReminder}
            // Aqui a saída segue e apaga a conta: o texto padrão ("nada mais é apagado") mentiria
            descricao="Digite a senha da sua conta IPTV. Se ela conferir, o PIN parental é removido e o Sair continua: a conta e as playlists desta TV são apagadas."
            onRecovered={() => {
              // A senha da conta conferiu e o PIN saiu: o Sair já foi confirmado
              setPedindoPinSair(false);
              setResgatandoSair(false);
              setFocusZone('sidebar');
              handleLogout();
            }}
            onCancel={() => setResgatandoSair(false)}
          />
        )}

        {pedindoPinSair && !resgatandoSair && (
          <PinPrompt
            title="Sair da conta"
            hint="Digite o PIN parental para sair. Isso apaga a conta e as playlists desta TV."
            parental
            // O aviso de lembrete é o dono das teclas enquanto está na tela
            enabled={!activeReminder}
            onForgot={parentalService.podeResgatar() ? () => setResgatandoSair(true) : undefined}
            onSubmit={async (pin) => {
              const ok = await parentalService.verify(pin);
              if (!ok) return false;
              setPedindoPinSair(false);
              setFocusZone('sidebar'); // senão o próximo login abre com o D-pad mudo
              handleLogout();
              return true;
            }}
            onCancel={() => {
              setPedindoPinSair(false);
              setFocusZone('sidebar');
            }}
          />
        )}

        {showGlobalSearch && (
          <GlobalSearch
            enabled={!activeReminder}
            onClose={() => {
              setShowGlobalSearch(false);
              // Aviso de lembrete no ar segue dono das teclas (como no gerenciador de perfis)
              if (abertoRef.current) {
                zoneBeforeReminder.current = 'content';
                return;
              }
              setFocusZone('content');
            }}
          />
        )}

        {showProfileManager && (
          <ProfileManager
            enabled={!activeReminder}
            onClose={closeProfileManager}
            onProfileSwitched={aoTrocarDePerfil}
          />
        )}
      </div>
    </FocusContext.Provider>
  );
}

export default App;
