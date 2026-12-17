// What sits between the agent and the page: consent banners the engine clears
// itself, and the words that tell a close button from any other button.
// Classic script, like keys.js: a content script loaded before content.js, and a
// side-effect import in the unit tests, so it only sets a global. The label and
// text rules are pure; find() and next() read the page through the helpers
// content.js hands them (env) and never click anything: the panel clicks, through
// the same click path a model's click takes.
globalThis.TuffObstacles ??= (() => {
  // ── Labels ──
  // A label as a match key: lower case, accents and punctuation gone ("Tout
  // refuser ›" → "tout refuser", "Save & Exit" → "save and exit").
  const norm = (s) => String(s ?? '').replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[’‘`´]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const whole = (parts) => new RegExp(`^(?:${parts.join('|')})$`);

  // Every list is the whole label, never a part of one: "Decline offer",
  // "Accept and pay" and "Reject and subscribe" match nothing.
  // English, French, German, Spanish, Italian, Dutch, Portuguese.
  const REJECT = whole([
    "(?:no )?(?:i )?(?:reject|decline|deny|refuse)(?: all| them all)?(?: (?:optional|non essential|nonessential|non necessary|unnecessary|additional|analytics|other))?(?: cookies| tracking| trackers)?(?: and (?:close|continue))?",
    "(?:i )?disagree(?: to all)?(?: and close)?", "(?:i )?(?:do not|don't) (?:accept|agree|consent)(?: cookies)?", 'opt out(?: of all)?',
    'only (?:the )?(?:strictly )?(?:necessary|essential|required)(?: cookies)?', '(?:strictly )?(?:necessary|essential|required)(?: cookies)? only',
    '(?:accept|allow|use|keep)(?: only)?(?: the)?(?: strictly)? (?:necessary|essential|required)(?: cookies)?(?: only)?',
    '(?:continue|proceed) without (?:accepting|agreeing|consent(?:ing)?)',
    "(?:tout |je )?(?:refuser?|rejeter?|rejette|decliner?)(?: tout| tous)?(?: (?:les|tous les|ces)(?: autres)? (?:cookies|temoins|traceurs)(?: (?:optionnels|facultatifs|non essentiels|non necessaires|non obligatoires))?)?(?: et (?:fermer|continuer))?",
    "(?:continuer|poursuivre) sans (?:accepter|consentir)", "(?:je )?n'accepte pas", 'ne pas accepter',
    '(?:accepter |autoriser |utiliser )?(?:uniquement |seulement )(?:les |des )?(?:cookies |temoins )?(?:strictement )?(?:necessaires|essentiels|obligatoires|requis)',
    '(?:cookies |temoins )?(?:strictement )?(?:necessaires|essentiels|obligatoires) (?:uniquement|seulement)',
    '(?:accepter|autoriser) (?:les |uniquement les |seulement les )?(?:cookies |temoins )(?:strictement )?(?:necessaires|essentiels|obligatoires|requis)(?: uniquement| seulement)?',
    '(?:alles? |alle cookies |cookies |optionale cookies |nicht notwendige cookies )?(?:ablehnen|verweigern)(?: und (?:schliessen|weiter|fortfahren))?', 'ich lehne ab', 'nicht (?:akzeptieren|zustimmen|einverstanden)',
    'nur (?:die )?(?:technisch |unbedingt )?(?:notwendigen?|erforderlichen?|essenziellen?|essentiellen?)(?: cookies)?(?: (?:akzeptieren|zulassen|verwenden|erlauben|annehmen))?',
    '(?:technisch |unbedingt )?(?:notwendige|erforderliche|essenzielle|essentielle) cookies (?:akzeptieren|zulassen|erlauben)', '(?:weiter|fortfahren) ohne (?:zustimmung|einwilligung|zu akzeptieren)', 'ohne zustimmung (?:fortfahren|weiter)',
    '(?:rechazar|denegar|rehusar)(?: todo| todas| todos)?(?: (?:las |los )?cookies)?(?: (?:opcionales|no esenciales|no necesarias))?(?: y cerrar)?', 'no acept(?:ar|o)',
    '(?:aceptar |permitir |usar )?(?:solo|solamente|unicamente) (?:las |cookies )?(?:estrictamente )?(?:necesarias|esenciales)', 'continuar sin aceptar',
    '(?:rifiut[ao]|nega)(?: tutto| tutti)?(?: (?:i |tutti i )?cookie)?(?: (?:opzionali|non necessari|non essenziali))?(?: e chiudi)?', 'non accett(?:o|are)',
    '(?:accetta |usa |consenti )?solo (?:i |cookie )?(?:strettamente )?(?:necessari|essenziali|tecnici)', '(?:continua|prosegui) senza accettare',
    '(?:alles |alle |alle cookies |cookies |optionele cookies )?(?:weigeren|afwijzen)', '(?:weiger|wijs)(?: alles| alle cookies)?(?: af)?', 'niet (?:accepteren|akkoord)',
    'alleen (?:de )?(?:strikt )?(?:noodzakelijke?|functionele?|essentiele)(?: cookies)?(?: (?:accepteren|toestaan))?', '(?:doorgaan|verdergaan|verder) zonder (?:te )?accepteren',
    '(?:rejeitar|recusar|negar)(?: tudo| todos| todas)?(?: (?:os |todos os )?cookies)?(?: (?:opcionais|nao essenciais|nao necessarios))?', 'nao aceit(?:o|ar)',
    '(?:aceitar |permitir |usar )?(?:apenas|somente|so) (?:os |cookies )?(?:estritamente )?(?:necessarios|essenciais)', 'continuar sem aceitar',
  ]);
  const ACCEPT = whole([
    '(?:yes )?(?:i )?(?:accept|agree|allow|consent|enable)(?: to)?(?: all| to all)?(?: (?:optional|additional|analytics|the|these|recommended))?(?: cookies)?(?: and (?:close|continue|proceed))?',
    "ok(?:ay)?(?: i agree| i accept)?", "(?:that's|i'm|im) (?:ok|okay|fine)(?: with (?:that|this))?", 'yes',
    "(?:tout |j'|je )?(?:accepter?|autoriser?)(?: tout| tous)?(?: (?:les|tous les) (?:cookies|temoins|traceurs))?(?: et (?:fermer|continuer|poursuivre))?",
    "(?:d'accord|oui)(?: j'accepte| pour moi)?", "je suis d'accord", "c'est ok", "ok pour moi",
    '(?:alles? |alle cookies |cookies )?(?:akzeptieren|annehmen|zulassen|erlauben)(?: und (?:schliessen|weiter|fortfahren))?', '(?:allen )?zustimmen', 'einverstanden', 'ich stimme zu', 'ich akzeptiere', 'ja',
    '(?:aceptar|permitir|consentir)(?: todo| todas| todos)?(?: (?:las |los )?cookies)?(?: y (?:cerrar|continuar))?', 'acepto', '(?:estoy )?de acuerdo', 'si acepto', 'vale',
    '(?:accetta|accetto|acconsento|consenti|consento)(?: tutto| tutti)?(?: (?:i |tutti i )?cookie)?(?: e (?:chiudi|continua|prosegui))?', 'va bene', 'si accetto',
    '(?:alles |alle |alle cookies |cookies )?(?:accepteren|toestaan|aanvaarden)', '(?:accepteer|sta)(?: alles| alle cookies)?(?: toe)?', '(?:ik ga )?akkoord', 'ja ik accepteer', 'oke',
    '(?:aceitar|permitir|concordar|consentir)(?: tudo| todos| todas)?(?: (?:os |todos os )?cookies)?(?: e (?:fechar|continuar))?', 'aceito', 'concordo', 'sim aceito', 'de acordo',
  ]);
  // "I have read this": closes a notice without saying yes to anything more.
  const ACK = whole(['(?:ok(?:ay)? )?got it', '(?:i )?understand', 'understood', "(?:ok )?(?:j'ai )?compris", '(?:ok )?verstanden', 'alles klar', 'entendido', 'entiendo', '(?:ho )?capito', 'begrepen', 'entendi', 'percebi', 'compreendi']);
  const MANAGE = whole([
    '(?:manage|customi[sz]e|change|set|choose|edit|adjust|configure)(?: my| your| cookie| cookies| privacy)?(?: options| preferences| settings| choices| cookies| consent)?',
    '(?:(?:cookies?|privacy|consent|more|show|view|advanced) )?(?:options|preferences|settings|choices|purposes|details)', 'let me choose', 'learn more and customi[sz]e',
    '(?:gerer|personnaliser|parametrer|configurer|modifier|choisir)(?: mes| les| vos)?(?: choix| preferences| cookies| temoins| parametres| options)?',
    "(?:parametres|preferences|options|reglages)(?: (?:des|de) (?:cookies|temoins|confidentialite))?", "plus d'options", 'je choisis',
    '(?:cookie |datenschutz )?einstellungen(?: (?:anpassen|verwalten|andern|bearbeiten))?', 'anpassen', '(?:mehr |weitere )?optionen', '(?:auswahl|cookies) (?:anpassen|verwalten|bearbeiten)', 'zwecke anzeigen', 'details(?: anzeigen)?', 'konfigurieren',
    '(?:configurar|personalizar|gestionar|administrar)(?: (?:las |mis )?(?:cookies|preferencias|opciones))?', '(?:configuracion|preferencias|ajustes|opciones)(?: de (?:cookies|privacidad))?', 'mas opciones',
    '(?:personalizza|gestisci|configura|scegli)(?: (?:le |i )?(?:preferenze|opzioni|cookie|impostazioni))?', '(?:impostazioni|preferenze|opzioni)(?: (?:dei |sui )?(?:cookie|privacy))?', 'piu opzioni', 'scopri di piu e personalizza',
    '(?:cookie )?(?:instellingen|voorkeuren)(?: (?:aanpassen|beheren|wijzigen))?', 'aanpassen', '(?:meer )?opties', 'zelf instellen', 'cookies (?:aanpassen|beheren)',
    '(?:personalizar|gerir|gerenciar|configurar|definir)(?: (?:as |os )?(?:preferencias|opcoes|cookies|definicoes))?', '(?:definicoes|configuracoes|preferencias|opcoes)(?: de (?:cookies|privacidade))?', 'mais opcoes',
  ]);
  // Keeps whatever the switches say: a "reject" only when they are all off.
  const SAVE = whole([
    '(?:save|confirm|submit|apply)(?: (?:my |your |and |these )?(?:preferences|settings|choices|selection|selections|exit|close|continue))?', '(?:allow|accept|use|save) (?:selection|selected)',
    '(?:enregistrer|sauvegarder|confirmer|valider|appliquer)(?: (?:mes |les |et )?(?:choix|preferences|parametres|selection|fermer|quitter|continuer))?',
    '(?:auswahl |einstellungen )?(?:speichern|bestatigen|ubernehmen)(?: und (?:schliessen|verlassen|beenden))?', 'auswahl (?:erlauben|akzeptieren|zulassen)',
    '(?:guardar|confirmar|aplicar)(?: (?:mis |las |y )?(?:preferencias|configuracion|seleccion|ajustes|salir|cerrar))?',
    '(?:salva|conferma|applica)(?: (?:le |le mie |ed? )?(?:preferenze|scelte|impostazioni|selezione|esci|chiudi))?',
    '(?:voorkeuren |keuze |instellingen |selectie )?(?:opslaan|bevestigen)(?: en sluiten)?', 'selectie toestaan', 'bevestig mijn keuzes?',
    '(?:guardar|salvar|confirmar|aplicar)(?: (?:as |as minhas |minhas |e )?(?:preferencias|escolhas|definicoes|configuracoes|selecao|sair|fechar))?',
  ]);
  // Closing something without answering it, and turning an offer down.
  const CLOSE = whole(['x', '(?:close|dismiss)(?: (?:this |the )?(?:dialog|modal|popup|pop up|window|banner|message|notice|notification|panel|overlay|menu|ad))?', 'fermer(?: (?:la |le )?(?:fenetre|bandeau|message))?', 'schliessen', 'cerrar', 'chiudi', 'sluiten', 'fechar']);
  const DECLINE = whole(['no thanks?(?: you)?', 'not now', '(?:maybe |remind me )?later', 'skip(?: for now)?', 'cancel', 'no', 'non merci', 'plus tard', 'pas maintenant', 'ignorer', 'annuler', 'passer',
    'nein danke', 'spater', 'jetzt nicht', 'abbrechen', 'uberspringen', 'no gracias', 'ahora no', 'mas tarde', 'cancelar', 'omitir', 'no grazie', 'non ora', 'piu tardi', 'annulla', 'salta',
    'nee bedankt', 'niet nu', 'annuleren', 'overslaan', 'nao obrigad[oa]', 'agora nao', 'mais tarde', 'ignorar']);
  const GLYPH = /^[\s×✕✖✗✘⨉⨯╳]+$/;
  const AND = ['et', 'und', 'y', 'e', 'ed', 'en'];

  // What a consent control does, from its label alone: 'reject', 'accept',
  // 'save', 'manage', 'ack', 'close', or null for anything else.
  function kind(label) {
    if (GLYPH.test(String(label ?? '')) && String(label).trim()) return 'close';
    const s = norm(label);
    if (!s || s.length > 60) return null;
    // "&" was read as "and": in another language it stands for that language's word.
    for (const t of s.includes(' and ') ? [s, ...AND.map((w) => s.replaceAll(' and ', ` ${w} `))] : [s]) {
      const k = REJECT.test(t) ? 'reject' : SAVE.test(t) ? 'save' : ACCEPT.test(t) ? 'accept' : ACK.test(t) ? 'ack' : MANAGE.test(t) ? 'manage' : CLOSE.test(t) ? 'close' : null;
      if (k) return k;
    }
    return null;
  }
  // Does this label close or turn down whatever it sits in? 'close', 'decline' or null.
  function closes(label) {
    const raw = String(label ?? '');
    if (raw.trim() && GLYPH.test(raw)) return 'close';
    if (/^\[icon: [^\]]*\b(?:close|dismiss|times|xmark|cross|cancel)\b/.test(raw)) return 'close';
    const s = norm(raw);
    return !s || s.length > 40 ? null : CLOSE.test(s) ? 'close' : DECLINE.test(s) ? 'decline' : null;
  }
  // "Reject and subscribe for 2,99 €": a consent-or-pay wall's refusal costs
  // money or opens a sign-up, so it is never taken for a plain refusal.
  const PAY = /[€£$]|\b(?:subscri|abonn|abo\b|pay(?:er|ing)?\b|bezahl|zahlen|suscri|premium|ad[- ]?free|sans pub|werbefrei|pur\b|purchase|buy\b|acheter|kaufen|member)/i;
  const payWall = (label) => PAY.test(String(label ?? ''));

  // ── Text ──
  // Is this a notice about cookies, and not text that merely has the word in it
  // (a recipe, a bakery's promotion)? The word has to sit in one of the phrases
  // such notices are made of. Run on norm()ed text.
  const C = '(?:cookies?|temoins|traceurs)';
  const re = (s) => new RegExp(s);
  const NOTICE = [
    /\b(?:we|this (?:web)?site|our (?:web)?site|our partners|it) (?:also )?(?:use[sd]?|stores?|sets?|places?)(?: \w+){0,3} cookies\b/,
    /\b(?:use|usage|placement|storing) of (?:\w+ ){0,3}cookies\b/, /\bcookies? (?:policy|notice|settings|preferences|consent|statement|declaration|choices)\b/,
    /\b(?:strictly necessary|necessary|essential|optional|analytics?|analytical|marketing|advertising|functional|performance|targeting|third party|non essential|statistics) cookies\b/,
    /\bcookies (?:and|or) (?:similar|other|related) (?:tracking )?(?:technolog|tools|methods)/, /\b(?:accept|reject|decline|allow|refuse|manage|consent to|agree to|opt out of)(?: \w+){0,3} cookies\b/,
    /\bstore and or access information on (?:a|your) device\b/, /\bby (?:clicking|continuing|using)(?: \w+){0,12} cookies\b/,
    re(`\\b(?:utilis\\w+|depos\\w+|emplo\\w+|stock\\w+|recour\\w+)(?: \\w+){0,4} ${C}\\b`), re(`\\b(?:politique|gestion|parametres|preferences|utilisation|usage)(?: \\w+){0,4} ${C}\\b`),
    re(`\\b${C} (?:strictement )?(?:necessaires|essentiels|optionnels|facultatifs|analytiques|publicitaires|fonctionnels|statistiques|tiers|de performance|de mesure)\\b`),
    re(`\\b(?:accepte[rz]?|refuse[rz]?|autorise[rz]?|consentez|gere[rz]?)(?: \\w+){0,4} ${C}\\b`), /\bstocker et ou acceder a des informations sur un (?:appareil|terminal)\b/,
    /\b(?:verwende[nt]|nutz(?:en|t)|setz(?:en|t)|einsatz von|verwendung von)(?: \w+){0,4} cookies\b/, /\bcookie (?:einstellungen|richtlinie|hinweis|einwilligung)\b/,
    /\b(?:notwendige|erforderliche|essenzielle|optionale|funktionale|statistik|marketing) cookies\b/, /\bcookies (?:akzeptieren|ablehnen|zulassen|und ahnliche)\b/,
    /\b(?:utiliza(?:mos)?|usa(?:mos)?|emplea(?:mos)?|uso de|utilizacao de)(?: \w+){0,4} cookies\b/, /\b(?:politica|configuracion|preferencias|aviso|definicoes|configuracoes) de cookies\b/,
    /\bcookies (?:necesarias|esenciales|opcionales|analiticas|publicitarias|de terceros|propias|necessarios|essenciais|opcionais|analiticos|de publicidade)\b/, /\b(?:aceptar|rechazar|configurar|aceitar|rejeitar|recusar)(?: \w+){0,3} cookies\b/,
    /\b(?:utilizza|utilizziamo|usa|usiamo|uso (?:de[il]|di)|utilizzo (?:de[il]|di))(?: \w+){0,4} cookie\b/, /\b(?:informativa|politica|preferenze|impostazioni)(?: \w+){0,2} cookie\b/,
    /\bcookie (?:tecnici|necessari|essenziali|analitici|di profilazione|di terze parti|opzionali)\b/, /\b(?:accetta(?:re)?|rifiuta(?:re)?)(?: \w+){0,3} cookie\b/,
    /\b(?:gebruik(?:t|en)?|plaats(?:t|en)?)(?: \w+){0,4} cookies\b/, /\bcookies? ?(?:beleid|instellingen|voorkeuren|verklaring|melding)\b/, /\b(?:noodzakelijke|functionele|analytische|optionele|tracking) cookies\b/, /\bcookies (?:accepteren|weigeren|toestaan)\b/,
  ];
  // Anything a dialog asks for besides a cookie choice: an offer, an account, an
  // order, an age gate, terms to agree to. Such a dialog is the model's to read.
  const OTHER = /\b(?:newsletter|subscribe|subscription|sign ?up|sign in|log ?in|password|email address|your email|checkout|add to cart|your cart|your order|payment|purchase|coupon|discount|free shipping|terms of (?:service|use)|terms and conditions|years? old|verify your age|download (?:the|our) app|get the app|notifications?|infolettre|abonnez|abonnement|inscrivez|inscription|connexion|mot de passe|courriel|panier|commande|paiement|rabais|conditions (?:generales|d'utilisation)|anmelden|registrieren|passwort|warenkorb|bestellung|gutschein|nutzungsbedingungen|agb|suscrib\w*|boletin|contrasena|carrito|pedido|iscriviti|carrello|ordine|abbonati|aanmelden|inloggen|wachtwoord|winkelwagen|nieuwsbrief|assine|senha|carrinho)\b/;
  const isNotice = (text) => { const t = norm(String(text ?? '').slice(0, 4000)); return NOTICE.some((r) => r.test(t)) && !OTHER.test(t); };

  // ── Platforms ──
  // mark: a container or script that says the platform runs here, which makes a
  //   banner that mounts late worth a short wait. answered: a cookie that says the
  //   choice was made on an earlier visit (no wait then). host: an open shadow
  //   root the banner lives in. root: the first layer; without one the buttons
  //   themselves are the test. reject / accept / manage / save / close: its
  //   buttons; save keeps the switches (toggles) as they are. layer2, reject2,
  //   save2, toggles2, close2: the settings layer "manage" opens. frame: the
  //   banner is a cross-origin iframe. on: only on these hosts.
  // Where a selector finds nothing, a button of the same layer whose label kind()
  // knows takes its place, so a renamed id does not lose the banner.
  const PLATFORMS = [
    { id: 'onetrust', name: 'OneTrust', mark: '#onetrust-consent-sdk, script[src*="cookielaw.org"], script[src*="otSDKStub"]', answered: /(?:^|; )OptanonAlertBoxClosed=/,
      root: '#onetrust-banner-sdk', reject: '#onetrust-reject-all-handler', accept: '#onetrust-accept-btn-handler', manage: '#onetrust-pc-btn-handler',
      layer2: '#onetrust-pc-sdk', reject2: '.ot-pc-refuse-all-handler', save2: '.save-preference-btn-handler', toggles2: 'input.category-switch-handler', close2: '#close-pc-btn-handler' },
    { id: 'cookiebot', name: 'Cookiebot', mark: '#CybotCookiebotDialog, script#Cookiebot, script[src*="consent.cookiebot.com"]', answered: /(?:^|; )CookieConsent=/,
      root: '#CybotCookiebotDialog', reject: '#CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
      accept: '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll, #CybotCookiebotDialogBodyButtonAccept, #CybotCookiebotDialogBodyLevelButtonAccept',
      save: '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection', toggles: 'input.CybotCookiebotDialogBodyLevelButton' },
    { id: 'didomi', name: 'Didomi', mark: '#didomi-host, script[src*="privacy-center.org"]', answered: /(?:^|; )didomi_token=/,
      root: '#didomi-notice, .didomi-popup-notice', reject: '#didomi-notice-disagree-button, .didomi-continue-without-agreeing', accept: '#didomi-notice-agree-button',
      manage: '#didomi-notice-learn-more-button', layer2: '.didomi-consent-popup-preferences' },
    { id: 'inmobi', name: 'InMobi Choice', mark: '#qc-cmp2-container, script[src*="cmp.inmobi.com"], script[src*="quantcast.mgr.consensu.org"], script[src*="cmp.quantcast.com"]', answered: /(?:^|; )euconsent-v2=/,
      root: '#qc-cmp2-ui', reject: '#disagree-btn', accept: '.qc-cmp2-summary-buttons button[mode="primary"]', layer2: '#qc-cmp2-ui', save2: '.qc-cmp2-buttons-desktop > button[mode="primary"]' },
    // Its settings open in a cross-origin iframe (consent-pref.trustarc.com):
    // Manage Preferences opens frame2, which the panel then scans via frames.js.
    { id: 'trustarc', name: 'TrustArc', mark: '#truste-consent-track, #teconsent, script[src*="consent.trustarc.com"]', answered: /(?:^|; )(?:notice_preferences|notice_gdpr_prefs|cmapi_cookie_privacy)=/,
      root: '#truste-consent-track', reject: '#truste-consent-required', accept: '#truste-consent-button', manage: '#truste-show-consent',
      frame2: 'iframe.truste_popframe, iframe[src*="trustarc.com"], iframe[id^="pop-frame"]' },
    // Inside TrustArc's settings frame: Required Only rejects in one click;
    // Submit/Save keeps switches as they are (safe only when optional toggles
    // are off); Close backs out when neither is offered.
    { id: 'trustarcframe', name: 'TrustArc', mark: '.pdynamicbutton',
      gate: '.pdynamicbutton',
      reject: '.pdynamicbutton a.required, .pdynamicbutton button.required, a.required, button.required',
      save: '.pdynamicbutton a.submit, .pdynamicbutton button.submit, .pdynamicbutton a.shp, a.submit, button.submit',
      accept: '.pdynamicbutton a.call, .pdynamicbutton button.call',
      toggles: 'input[type="checkbox"], [role="switch"], [role="checkbox"], input[type="radio"][value="1"], input[type="radio"][value="true"]',
      close: 'a.close, button.close, .closeBtn',
      manage: null },
    { id: 'usercentrics', name: 'Usercentrics', mark: '#usercentrics-root, #usercentrics-cmp-ui, script#usercentrics-cmp, script[src*="usercentrics.eu"]', host: '#usercentrics-root, #usercentrics-cmp-ui',
      reject: '[data-testid="uc-deny-all-button"], button[data-action-type="deny"]', accept: '[data-testid="uc-accept-all-button"], button[data-action-type="accept"]',
      manage: '[data-testid="uc-more-button"], [data-testid="uc-customize-button"], button[data-action-type="more"]', save2: '[data-testid="uc-save-button"], button[data-action-type="save"]' },
    { id: 'osano', name: 'Osano', mark: '.osano-cm-window, script[src*="cmp.osano.com"]', answered: /(?:^|; )osano_consentmanager=/,
      root: '.osano-cm-dialog:not(.osano-cm-dialog--hidden)', reject: '.osano-cm-denyAll, .osano-cm-deny', accept: '.osano-cm-accept-all, .osano-cm-accept', manage: null, close: '.osano-cm-dialog--type_bar .osano-cm-dialog__close' },
    { id: 'cookieyes', name: 'CookieYes', mark: '.cky-consent-container, script#cookieyes, script[src*="cdn-cookieyes.com"]', answered: /(?:^|; )cookieyes-consent=[^;]*action:yes/,
      root: '.cky-consent-container', reject: '[data-cky-tag="reject-button"], .cky-btn-reject', accept: '[data-cky-tag="accept-button"], .cky-btn-accept', manage: null, close: '[data-cky-tag="close-button"]' },
    { id: 'cookielawinfo', name: 'GDPR Cookie Consent', mark: '#cookie-law-info-bar', answered: /(?:^|; )viewed_cookie_policy=/,
      root: '#cookie-law-info-bar', reject: '#cookie_action_close_header_reject, [data-cli_action="reject"]', accept: '[data-cli_action="accept_all"], [data-cli_action="accept"]', manage: null },
    { id: 'complianz', name: 'Complianz', mark: '#cmplz-cookiebanner-container', answered: /(?:^|; )cmplz_banner-status=dismissed/,
      root: '#cmplz-cookiebanner-container .cmplz-cookiebanner', reject: '.cmplz-btn.cmplz-deny', accept: '.cmplz-btn.cmplz-accept', manage: null, close: '.cmplz-close' },
    { id: 'iubenda', name: 'iubenda', mark: '#iubenda-cs-banner, script[src*="iubenda.com/cs"], script[src*="iubenda_cs"]', answered: /(?:^|; )_iub_cs-/,
      root: '#iubenda-cs-banner', reject: '.iubenda-cs-reject-btn', accept: '.iubenda-cs-accept-btn', manage: null, close: '.iubenda-cs-close-btn' },
    { id: 'klaro', name: 'Klaro', mark: '#klaro, .klaro', answered: /(?:^|; )klaro=/,
      root: '.klaro .cookie-notice, .klaro .cookie-modal', reject: '.klaro .cn-decline, .klaro .cm-btn-decline', accept: '.klaro .cookie-notice .cm-btn-success, .klaro .cm-btn-accept-all', manage: null },
    { id: 'sourcepoint', name: 'Sourcepoint', mark: 'div[id^="sp_message_container_"], script[src*="privacy-mgmt.com"]', answered: /(?:^|; )consentUUID=/,
      root: 'div[id^="sp_message_container_"]', frame: 'iframe[id^="sp_message_iframe_"]' },
    // Inside that frame (the panel scans it through frames.js): its buttons carry
    // choice-type classes. Options opens yet another frame, so it isn't followed.
    { id: 'sourcepointframe', name: 'Sourcepoint', mark: 'button.sp_choice_type_11, button.sp_choice_type_13',
      reject: 'button.sp_choice_type_13', accept: 'button.sp_choice_type_11', manage: null },
    { id: 'cookieconsent', name: 'Cookie Consent', mark: '.cc-window', answered: /(?:^|; )cookieconsent_status=/,
      root: '.cc-window:not(.cc-invisible)', reject: '.cc-deny', accept: '.cc-allow', ack: '.cc-dismiss', manage: null },
    { id: 'vanillacc', name: 'CookieConsent', mark: '#cc-main, #cc--main', answered: /(?:^|; )cc_cookie=/,
      root: '#cc-main .cm, #cc--main #cm', reject: '#cc-main .cm [data-role="necessary"]', accept: '#cc-main .cm [data-role="all"]', manage: null },
    { id: 'google', name: 'Google', on: /(?:^|\.)google\.[a-z.]{2,6}$/, reject: 'button#W0wltc', accept: 'button#L2AGLb', manage: null },
    // The whole page is the question (consent.google.com, consent.youtube.com).
    { id: 'googlepage', name: 'Google', on: /^consent\.(?:google|youtube)\./,
      reject: 'form[action$="/save"]:has(input[name="set_eom"][value="true"]) button', accept: 'form[action$="/save"]:has(input[name="set_eom"][value="false"]) button', manage: null },
    { id: 'youtube', name: 'YouTube', on: /(?:^|\.)youtube\.com$/, root: 'ytd-consent-bump-v2-lightbox tp-yt-paper-dialog',
      reject: '.eom-buttons .eom-button-row:first-child ytd-button-renderer:first-child button', accept: '.eom-buttons .eom-button-row:first-child ytd-button-renderer:last-child button', manage: null },
  ];

  // ── The choice ──
  // policy 'reject' (the default) never says yes for the user: the banner's
  // refusal, else the same on its settings layer, else a way to close it without
  // answering; a banner that offers nothing but Accept stays, and the model is
  // told. policy 'accept' takes the banner's yes. have: { kind: label or true }.
  // twoStep: the settings layer is one this code can finish.
  function choose(policy, have = {}, { twoStep = false, togglesOn = null } = {}) {
    const ok = (k) => have[k] != null && have[k] !== false && !payWall(have[k] === true ? '' : have[k]);
    if (policy === 'accept') return ok('accept') ? 'accept' : ok('ack') ? 'ack' : null;
    if (policy !== 'reject') return null;
    if (ok('reject')) return 'reject';
    if (ok('save') && togglesOn === 0) return 'save';
    if (ok('manage') && twoStep) return 'manage';
    if (ok('close')) return 'close';
    // A plain notice ("We use cookies. Got it"): nothing to refuse, nothing granted by closing it.
    if (ok('ack') && !ok('accept') && !ok('manage')) return 'ack';
    return null;
  }

  // ── Reading the page ──
  const CONTROLS = 'button, a[href], a[role="button"], a[tabindex], [role="button"], input[type="button"], input[type="submit"]';
  // Anything to fill in or switch: a layer with one is a form or a settings
  // panel, not a first-layer banner, and is the model's to read.
  const FIELDS = 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="image"]):not([type="reset"]), textarea, select, [role="switch"], [role="checkbox"], [contenteditable="true"]';
  // Entry fields forbidden even in a settings frame (switches/checkboxes are allowed there).
  const ENTRY_FIELDS = 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="image"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]';
  const TOGGLES = 'input[type="checkbox"], [role="switch"], [role="checkbox"], input[type="radio"][value="1"], input[type="radio"][value="true"]';
  const NAMED = '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="gdpr" i], [class*="gdpr" i]';
  const DIALOGS = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const SKIP_FRAME = /(?:stripe|paypal|braintree|adyen|checkout|captcha|recaptcha|hcaptcha|turnstile|youtube|vimeo|maps\.google|intercom|zendesk|drift|hubspot|crisp|freshchat|tawk|livechat|doubleclick|googlesyndication|adservice|amazon-adsystem|adnxs|criteo|taboola|outbrain)/i;
  const FRAME_HINT = /\b(?:cookie|consent|gdpr|ccpa|privacy|cmp|tcf|trustarc|truste|sourcepoint|didomi|onetrust|cookiebot|quantcast|usercentrics|osano|iubenda|ketch|transcend|axeptio|sirdata)\b/i;
  const isCrossIframe = (el) => {
    if (!el || el.tagName !== 'IFRAME') return false;
    try { return !el.contentDocument; } catch { return true; }
  };
  const frameTag = (el) => [el.id, typeof el.className === 'string' ? el.className : '', el.getAttribute('title'), el.getAttribute('aria-label'), el.getAttribute('src')].filter(Boolean).join(' ');
  // Where banners sit: along the bottom, in the corners, across the middle, along the top.
  const SPOTS = [[0.5, -24], [0.1, -24], [0.9, -24], [0.5, -100], [0.1, -100], [0.9, -100], [0.5, 0.5], [0.5, 0.33], [0.5, 0.66], [0.5, 24], [0.5, 90]];
  // One selector for "is any known platform's banner in the document", so a page
  // with none costs one walk of the tree, not one per platform.
  const ANY = PLATFORMS.map((p) => p.gate || p.host || p.root || [p.reject, p.accept].filter(Boolean).join(', ')).join(', ');
  const MARKS = PLATFORMS.map((p) => p.mark).filter(Boolean).join(', ');
  // A page about cookie settings: whatever it shows was asked for.
  const SETTINGS_PAGE = /(?:cookies?|consent|privacy)[-_ /]?(?:settings|preferences|choices|cent(?:er|re)|manager|options)/i;

  // Elements under a root, through open shadow roots (its own and its descendants').
  function* deep(root, sel) {
    if (root.shadowRoot) yield* deep(root.shadowRoot, sel);
    yield* root.querySelectorAll(sel);
    for (const h of root.querySelectorAll('*')) if (h.shadowRoot) yield* deep(h.shadowRoot, sel);
  }
  const all = (root, sel, max = 60) => {
    const out = [];
    for (const el of deep(root, sel)) { out.push(el); if (out.length >= max) break; }
    return out;
  };
  function deepText(root, max = 3000) {
    let s = '';
    const walk = (node) => {
      if (node.shadowRoot) walk(node.shadowRoot);
      for (let n = node.firstChild; n && s.length < max; n = n.nextSibling) {
        if (n.nodeType === 3) s += n.data + ' ';
        else if (n.nodeType === 1 && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.tagName)) walk(n);
      }
    };
    walk(root);
    return s;
  }
  const labelOf = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim() || el.getAttribute('aria-label') || el.value || el.getAttribute('title') || '';
  const cookiesOf = (doc) => { try { return doc.cookie || ''; } catch { return ''; } };

  // The banner of a known platform, when its first layer (or, with second, the
  // settings layer its "manage" button opens) is showing.
  function platform(env, p, { second = false } = {}) {
    const { doc } = env;
    if (p.on && !p.on.test(doc.location.hostname)) return null;
    let scope = doc;
    if (p.host) {
      scope = [...doc.querySelectorAll(p.host)].map((h) => h.shadowRoot).find(Boolean);
      if (!scope) return null;
    }
    // The first showing match, taking a list's selectors in the order written
    // (", " between them; none here has a comma of its own).
    const first = (sel) => {
      for (const one of sel ? sel.split(', ') : []) { const el = [...scope.querySelectorAll(one)].find(env.visible); if (el) return el; }
      return null;
    };
    if (p.gate && !first(p.gate)) return null;
    const rootSel = second ? p.layer2 : p.root;
    const root = first(rootSel);
    if (rootSel && !root) return null;
    const out = { p, root, buttons: {}, togglesOn: null };
    if (!second && p.frame) {
      const f = first(p.frame);
      return f ? { ...out, frame: f } : null;
    }
    if (second && p.frame2) {
      const f = first(p.frame2);
      return f ? { ...out, frame: f } : null;
    }
    const keys = second ? { reject: p.reject2 ?? p.reject, save: p.save2, close: p.close2 } : { reject: p.reject, accept: p.accept, manage: p.manage, save: p.save, close: p.close, ack: p.ack };
    for (const [k, sel] of Object.entries(keys)) { const el = first(sel); if (el) out.buttons[k] = el; }
    // Buttons the selectors missed, by what they say: within this layer only,
    // and never for a kind the platform marks unusable (null).
    const layer = root || (scope !== doc ? scope : p.gate ? doc.body : null);
    const used = new Set(Object.values(out.buttons));
    if (layer) {
      for (const el of all(layer, CONTROLS)) {
        if (used.has(el) || !env.visible(el)) continue;
        const k = kind(labelOf(el));
        if (k && k in keys && keys[k] !== null && !(k in out.buttons)) out.buttons[k] = el;
      }
    }
    // A button that says the opposite of what its selector is taken for is not
    // trusted. One whose refusal costs money makes the banner a consent-or-pay
    // wall: that choice is the user's, so nothing on it is clicked.
    for (const [k, el] of Object.entries(out.buttons)) {
      const said = kind(labelOf(el));
      if (payWall(labelOf(el))) { out.pay = true; delete out.buttons[k]; }
      else if ((k === 'reject' && said === 'accept') || (k === 'accept' && said === 'reject')) delete out.buttons[k];
    }
    const tg = second ? p.toggles2 : p.toggles;
    if (tg) out.togglesOn = [...scope.querySelectorAll(tg)].filter((t) => !t.disabled && (t.checked || t.getAttribute('aria-checked') === 'true')).length;
    return root || Object.keys(out.buttons).length ? out : null;
  }

  // The strict rule for banners of no known platform: a fixed, sticky or modal
  // layer that is a notice about cookies and nothing else, with nothing to fill
  // in or switch, and a button whose whole label is a consent choice.
  // framed: inside a cross-origin iframe, where document.body itself is the layer.
  // layer2: inside a settings frame opened via Manage Preferences (toggles allowed).
  function generic(env, { framed = false, layer2 = false } = {}) {
    const { doc, win } = env, w = win.innerWidth, h = win.innerHeight, layers = [], kinds = new Map();
    if (SETTINGS_PAGE.test(doc.location.pathname + doc.location.hash)) return null;
    const add = (el) => {
      const l = el && env.layerOf(el);
      if (l && !layers.includes(l.el)) { layers.push(l.el); kinds.set(l.el, l.kind); }
    };
    for (const [fx, fy] of SPOTS) add(env.hitDeep(fx * w, fy < 0 ? h + fy : fy <= 1 ? fy * h : fy).el);
    let n = 0;
    for (const el of doc.querySelectorAll(`${DIALOGS}, ${NAMED}`)) { if (++n > 60) break; if (env.visible(el)) add(el); }
    const hasIframes = !framed && doc.getElementsByTagName('iframe').length > 0;
    if (hasIframes) {
      let fi = 0;
      for (const f of doc.getElementsByTagName('iframe')) {
        if (++fi > 40) break;
        if (env.visible(f) && isCrossIframe(f) && FRAME_HINT.test(frameTag(f))) add(f);
      }
    }
    if (framed && doc.body && !layers.includes(doc.body)) layers.push(doc.body);
    let frameHit = null;
    for (const root of layers) {
      if (root.id === env.HOST_ID || /^(HEADER|NAV|MAIN|HTML)$/.test(root.tagName) || (!framed && root.tagName === 'BODY')) continue;
      const r = root.getBoundingClientRect();
      if (r.width * r.height < 5000 || r.bottom < 0 || r.top > h) continue;
      if (!framed ? root.querySelector('main, article, nav, [role="main"], [role="navigation"], [role="search"]')
        : [...root.querySelectorAll('article, nav, [role="navigation"], [role="search"]')].some(env.visible)) continue;
      const badFields = layer2 ? ENTRY_FIELDS : FIELDS;
      if (all(root, badFields, 8).some(env.visible)) continue;
      const text = deepText(root, 2600);
      if (text.length <= 2500 && isNotice(text)) {
        const buttons = {}, other = [];
        let pay = false;
        for (const el of all(root, CONTROLS, 40)) {
          if (!env.visible(el)) continue;
          const label = labelOf(el), k = kind(label);
          if (payWall(label)) pay = true;
          else if (k && !(k in buttons)) buttons[k] = el;
          else if (framed && label && other.length < 4) other.push(el);
        }
        // A consent-or-pay wall is the model's to read, and the user's to answer.
        if (pay) {
          if (framed) return { p: { id: 'generic', name: '', manage: null }, root, buttons, togglesOn: null, generic: true, pay: true };
          continue;
        }
        const togglesOn = layer2 ? [...root.querySelectorAll(TOGGLES)].filter((t) => env.visible(t) && !t.disabled && (t.checked || t.getAttribute('aria-checked') === 'true')).length : null;
        // Settings behind "manage" are not followed on an unknown banner.
        if (!layer2) delete buttons.save;
        if (buttons.reject || buttons.accept || buttons.ack || buttons.close || (layer2 && buttons.save)) {
          return { p: { id: 'generic', name: '', manage: null }, root, buttons, togglesOn, generic: true };
        }
        if (framed && other.length) {
          return { p: { id: 'generic', name: '', manage: null }, root, buttons: {}, unrecognised: other, togglesOn, generic: true };
        }
      }
      // On the main page: an overlay whose body is a cross-origin iframe may be
      // an unknown consent platform. Check inside that frame before deciding.
      if (hasIframes && !frameHit) {
        const frames = root.tagName === 'IFRAME' ? [root] : all(root, 'iframe', 8);
        for (const f of frames) {
          if (!env.visible(f) || !isCrossIframe(f)) continue;
          const fr = f.getBoundingClientRect();
          if (fr.width < 160 || fr.height < 50 || fr.bottom < 0 || fr.top > h) continue;
          const meta = `${frameTag(root)} ${frameTag(f)}`;
          if (SKIP_FRAME.test(meta)) continue;
          const hinted = FRAME_HINT.test(meta);
          const overlayKind = kinds.get(root);
          if (hinted || (text.length < 200 && (overlayKind === 'fixed' || overlayKind === 'dialog'))) {
            frameHit = { p: { id: 'generic', name: '', manage: null }, root, frame: f, buttons: {}, togglesOn: null, generic: true };
            break;
          }
        }
      }
    }
    return frameHit;
  }

  const named = (found) => Object.fromEntries(Object.entries(found.buttons).map(([k, el]) => [k, labelOf(el) || true]));
  // Is a known platform on this page with its choice still to be made? Then a
  // banner may yet mount, and is worth a short wait.
  function pending(env) {
    const { doc } = env;
    if (!doc.querySelector(MARKS)) return false;
    const cookie = cookiesOf(doc);
    return PLATFORMS.some((p) => p.mark && (!p.on || p.on.test(doc.location.hostname)) && !(p.answered && p.answered.test(cookie)) && doc.querySelector(p.mark));
  }

  // What is on the page now: { p, root, buttons, pick, ... } or null. pick is the
  // kind to click under this policy, or null when the banner is to be left.
  // A platform whose choice was made on an earlier visit is skipped: its dialog
  // being up again means someone opened it on purpose.
  function find(env, { policy = 'reject', framed = false, layer2 = false } = {}) {
    const { doc } = env;
    let found = null;
    if (doc.querySelector(ANY)) {
      const cookie = cookiesOf(doc);
      for (const p of PLATFORMS) {
        if (p.answered && p.answered.test(cookie)) continue;
        found = platform(env, p);
        if (found) break;
      }
    }
    found ||= generic(env, { framed, layer2 });
    if (!found) return null;
    if (found.frame || found.pay) return { ...found, pick: null };
    const twoStep = !!(found.p.manage !== null && (found.p.layer2 || found.p.frame2 || found.p.reject2 || found.p.save2));
    let pick = choose(policy, named(found), { twoStep, togglesOn: found.togglesOn });
    // Inside a settings frame opened via Manage Preferences, Close backs out
    // instead of dismissing the banner.
    if (layer2 && pick === 'close') pick = 'close2';
    return { ...found, pick };
  }

  // After a click: what the banner did. { gone } when nothing of it is left,
  // { pick, el } for the settings layer's next button, { frame } for a settings
  // layer that opened in a cross-origin iframe, { stuck } otherwise.
  // after: the kind just clicked. Looks once; the caller waits and looks again.
  function next(env, { id, after, framed = false, layer2 = false }) {
    const p = PLATFORMS.find((x) => x.id === id);
    if (!p) return generic(env, { framed, layer2 }) ? { stuck: true } : { gone: true };
    const first = platform(env, p), second = p.layer2 || p.frame2 || p.reject2 || p.save2 ? platform(env, p, { second: true }) : null;
    // One container for both layers (InMobi): it is the second once "manage" was clicked.
    const layer2Hit = second && (p.layer2 !== p.root || after === 'manage' || after === 'reject2') ? second : null;
    if (!first && !layer2Hit) return { gone: true };
    if (layer2Hit && after === 'manage' && layer2Hit.frame) return { frame: layer2Hit.frame };
    if (layer2Hit && (after === 'manage' || after === 'reject2')) {
      const b = layer2Hit.buttons;
      if (after === 'manage' && b.reject) return { pick: 'reject2', el: b.reject };
      // Saving keeps the switches as they are: a refusal only when none is on, or right after "Reject all".
      if (b.save && (after === 'reject2' || layer2Hit.togglesOn === 0)) return { pick: 'save2', el: b.save };
      if (after === 'manage' && b.close) return { pick: 'close2', el: b.close, last: true };
    }
    return { stuck: true };
  }

  return { norm, kind, closes, payWall, isNotice, choose, PLATFORMS, find, next, pending, labelOf, deepText, all };
})();
