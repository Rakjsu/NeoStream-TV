// Inventário único das chaves de armazenamento (item 84).
//
// Antes desta lista, as chaves viviam espalhadas por 15 serviços e eram
// RE-LISTADAS à mão em dataReset, profileScope, configSnapshot e backupService.
// Toda chave nova precisava ser lembrada em quatro lugares — e a que fosse
// esquecida virava dado órfão que nenhum reset alcançava (aconteceu com
// `neostream_config_snapshots` e `neostream_wizard_done` na R6).

/** Chaves de CREDENCIAL e identidade do aparelho. Nunca entram em backup. */
export const KEYS_CONTA = [
    'neostream_credentials',
    'neostream_playlists',
    'neostream_tv_profiles',
    'neostream_parental_pin',
    'neostream_parental_gates',
    'neostream_parental_lock',
    // Categorias que o adulto liberou/bloqueou no Kids, por perfil e por lista
    'neostream_kids_categorias',
    // Quais chaves antigas dessa tabela já tiveram os bloqueios somados à chave do provedor
    'neostream_kids_semeadas',
    // Tentativas erradas do PIN de cada perfil (T048): estado do aparelho
    'neostream_profile_pin_lock',
    'neostream_account_info',
    'neostream_expiry_snooze',
    'neostream_settings',
    'neostream_tmdb_api_key',
    // Flags DA PLAYLIST ativa: o playlistService as reescreve a cada troca
    'includeTV',
    'includeVOD',
    // Estado do aparelho, não preferência
    'neostream_config_snapshots',
    'neostream_wizard_done',
    'neostream_scope_migrated',
    'neostream_scope_migrated_v2',
    'neostream_schema_version',
] as const;

/**
 * Quem é dono das chaves de dado sem marca, quais provedores já ouviram a
 * pergunta da herança e quando cada um foi usado. Ficam FORA da conta de
 * propósito: o "Apagar conta e perfis" não leva favoritos e progresso, e sem o
 * dono o próximo login adotaria as chaves sem marca (que são de outro
 * provedor) como suas. Só deixam de valer quando o dado deixa de existir.
 */
export const KEYS_ESCOPO_PROVEDOR = [
    'neostream_data_owner',
    'neostream_heranca_perguntada',
    'neostream_heranca_pendente',
    'neostream_heranca_legado',
    'neostream_heranca_legado_lista',
    'neostream_heranca_legado_so_ocultos',
    'neostream_provedores_usados',
] as const;

/**
 * Chaves que vivem em sessionStorage, não em localStorage: morrem junto com a
 * sessão e por isso NÃO entram em reset, backup nem diagnóstico. Ficam
 * listadas aqui só para o teste de contrato saber que são deliberadas.
 */
export const KEYS_SESSAO = [
    'neostream_autoplay_last',
    'neostream_reload_keep_profile',
] as const;

/** Dado de QUEM assiste — vive por perfil (ver profileScope). */
export const KEYS_PROGRESSO = [
    'neostream_movie_progress',
    'neostream_series_progress',
    'neostream_usage_stats',
    'neostream_zap_history',
    // Quem segue a série e já viu o episódio novo é de QUEM assiste: com a
    // chave só do aparelho, um perfil abrir a ficha apagava o selo dos outros
    'neostream_series_lastmod',
] as const;

export const KEYS_LISTAS = [
    // Ocultação de canais é decisão de QUEM assiste (e é a base do controle
    // parental na prática), não ajuste do aparelho
    'neostream_hidden_channels',
    'neostream_hidden_categories',
    'neostream_favorites',
    'neostream_watch_later',
    'neostream_fav_channel_order',
    'neostream_reminders',
    'neostream_last_channel',
    // Listas nomeadas do item 30. Chave NOVA: a lista padrao continua sendo
    // neostream_watch_later, byte por byte — zero migracao, zero risco
    'neostream_lists',
] as const;

/** Ajustes do aparelho: é isto que o snapshot e o backup por QR carregam. */
export const KEYS_PREFERENCIAS = [
    'neostream_theme_accent',
    'neostream_theme_bg',
    'neostream_a11y_contrast',
    'neostream_a11y_text_scale',
    'neostream_a11y_reduce_motion',
    'neostream_quality_by_content',
    'neostream_quality_cap',
    'neostream_subtitle_size',
    'neostream_player_stats',
    'neostream_playback_prefs',
    'neostream_aspect_prefs',
    'neostream_live_only_epg',
    'neostream_group_variants',
    'neostream_boot_last_channel',
    'neostream_ask_profile_on_boot',
    'neostream_hide_watched',
    'neostream_burnin_dimmer',
] as const;

// Só entra aqui o que volta sozinho de graça. O catálogo e o TMDB vêm por
// prefixo (PREFIXOS_CACHE).
export const KEYS_CACHE: readonly string[] = [];

/** Famílias com sufixo dinâmico (aba, playlist). */
export const PREFIXOS_PREFERENCIAS = [
    'neostream_sort_',
    'neostream_filters_',
    'neostream_epg_offset_',
] as const;

export const PREFIXOS_CACHE = [
    'tmdb_',
    // O catálogo guardado leva o tipo e a playlist no nome da chave
    'neostream_catalog_cache',
] as const;

/** Sufixo que o escopo por perfil acrescenta às chaves de dado. */
export const SUFIXO_PERFIL = '__p_';

/** Sufixo da marca do provedor, depois do de perfil (ver profileScope). */
export const SUFIXO_PROVEDOR = '__v_';

/** Toda chave conhecida — usada em conferências e no diagnóstico. */
export const TODAS_AS_BASES: readonly string[] = [
    ...KEYS_CONTA,
    ...KEYS_ESCOPO_PROVEDOR,
    ...KEYS_PROGRESSO,
    ...KEYS_LISTAS,
    ...KEYS_PREFERENCIAS,
    ...KEYS_CACHE,
];

/** Base da chave do retrato da Home (homeSnapshot); o perfil e a playlist entram depois, nesta ordem, para o nome terminar no id da playlist */
export const HOME_SNAPSHOT_BASE = 'neostream_catalog_cache_home';
