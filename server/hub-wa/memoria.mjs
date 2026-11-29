// hub-wa — memoria delle chat, SOLO in RAM (mai su disco).
// WhatsApp indica la stessa persona a volte col numero (…@s.whatsapp.net) e a volte con un codice
// nascosto (…@lid). Teniamo in RAM chi è chi e usiamo il numero appena lo conosciamo,
// così la stessa persona non compare due volte e non si vede un «numero strano».

export const MAX_CHAT = 150;
export const MAX_MSG = 40;

export const chatSingola = (jid) => !!jid && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));
export const gruppo = (jid) => !!jid && jid.endsWith('@g.us');
/** Chat che HUB mostra: persone singole e gruppi (mai stati, canali o liste broadcast). */
export const chatValida = (jid) => chatSingola(jid) || gruppo(jid);
const soloUtente = (j) => String(j || '').replace(/:\d+(?=@)/, ''); // toglie il «:dispositivo»

const vistaUnica = (c) => c?.viewOnceMessage || c?.viewOnceMessageV2 || c?.viewOnceMessageV2Extension;
/** Contenuto vero del messaggio, togliendo gli involucri (effimero, documento con didascalia, «visualizza una volta»). */
function contenuto(c) {
  let x = c?.ephemeralMessage?.message || c;
  const vu = vistaUnica(x);
  if (vu) x = vu.message || x;
  if (x?.documentWithCaptionMessage?.message) x = x.documentWithCaptionMessage.message;
  return x || {};
}
const numero = (v) => Number(v?.low ?? v ?? 0) || 0;

/**
 * Allegato scaricabile a richiesta: solo foto e documenti (PDF ecc.).
 * Mai i «visualizza una volta»: si rispettano, si guardano solo sul telefono.
 */
export function allegatoDi(m) {
  const c = m?.message;
  if (!c || vistaUnica(c?.ephemeralMessage?.message || c)) return null;
  const x = contenuto(c);
  if (x.imageMessage) return { tipo: 'foto', mime: x.imageMessage.mimetype || 'image/jpeg', byte: numero(x.imageMessage.fileLength), nome: '' };
  if (x.documentMessage)
    return { tipo: 'documento', mime: x.documentMessage.mimetype || 'application/octet-stream', byte: numero(x.documentMessage.fileLength), nome: String(x.documentMessage.fileName || x.documentMessage.title || 'documento').slice(0, 200) };
  return null;
}

export function testoDi(m) {
  const c = m?.message;
  if (!c) return '';
  if (vistaUnica(c?.ephemeralMessage?.message || c)) return '[da vedere una volta: aprila sul telefono]';
  const x = contenuto(c);
  if (x.conversation) return x.conversation;
  if (x.extendedTextMessage?.text) return x.extendedTextMessage.text;
  if (x.imageMessage) return '[foto]' + (x.imageMessage.caption ? ' ' + x.imageMessage.caption : '');
  if (x.videoMessage) return '[video]' + (x.videoMessage.caption ? ' ' + x.videoMessage.caption : '');
  if (x.audioMessage) return '[messaggio vocale]';
  if (x.documentMessage) return '[documento] ' + (x.documentMessage.fileName || '');
  if (x.stickerMessage) return '[sticker]';
  if (x.locationMessage) return '[posizione]';
  if (x.contactMessage) return '[contatto] ' + (x.contactMessage.displayName || '');
  return '';
}

/** Nome da mostrare: mai il codice nascosto spacciato per numero. */
export const nomeChat = (c) => c.nome || (gruppo(c.jid) ? 'Gruppo senza nome' : c.jid.endsWith('@lid') ? 'Contatto senza nome' : '+' + c.jid.replace(/@.*/, ''));


/** Una memoria per ogni numero collegato (Personale, Business): chat e «chi è chi», solo RAM. */
export function creaMemoria() {
  const chats = new Map(); // jid -> { jid, nome, messaggi: [{id, daMe, testo, ts}], ts }
  const lidPn = new Map(); // lid -> pn
  // Nomi, anche se arrivano PRIMA della chat: rubrica del telefono (vince) e nome scelto dalla persona.
  const rubrica = new Map(); // jid -> nome salvato in rubrica
  const notify = new Map(); // jid -> nome che la persona si è data su WhatsApp
  const gruppi = new Map(); // jid del gruppo -> nome del gruppo (da quello che WhatsApp manda già: niente richieste in più)
  // Messaggi originali con allegato (servono per scaricarlo a richiesta): solo RAM, solo quelli ancora in lista.
  const grezzi = new Map(); // id -> { key, message, messageTimestamp }
  const togli = (lista) => { for (const x of lista) grezzi.delete(x.id); };
  /** Jid con cui teniamo la chat: il numero se lo conosciamo, altrimenti quello ricevuto. */
  const jidChat = (j) => {
    const u = soloUtente(j);
    return lidPn.get(u) || u;
  };

  /** Impara che il codice nascosto `lid` è il numero `pn` e unisce le due chat se esistono entrambe. */
  function imparaLid(lid, pn) {
    lid = soloUtente(lid);
    pn = soloUtente(pn);
    if (!lid.endsWith('@lid') || !pn.endsWith('@s.whatsapp.net')) return;
    if (lidPn.get(lid) === pn) return;
    lidPn.set(lid, pn);
    const vecchia = chats.get(lid);
    if (!vecchia) return;
    chats.delete(lid);
    const c = chats.get(pn);
    if (!c) {
      chats.set(pn, { ...vecchia, jid: pn });
      return;
    }
    for (const m of vecchia.messaggi) if (!c.messaggi.some((x) => x.id === m.id)) c.messaggi.push(m);
    c.messaggi.sort((a, b) => a.ts - b.ts);
    if (c.messaggi.length > MAX_MSG) togli(c.messaggi.splice(0, c.messaggi.length - MAX_MSG));
    if (!c.nome && vecchia.nome) c.nome = vecchia.nome;
    c.ts = Math.max(c.ts, vecchia.ts);
    if (vecchia.nonLetti) {
      c.daLeggere = [...(c.daLeggere || []), ...(vecchia.daLeggere || [])].sort((a, b) => a.ts - b.ts).slice(-MAX_MSG);
      c.nonLetti = (c.nonLetti || 0) + vecchia.nonLetti;
    }
  }
  const nomeDa = (mappa, j) => mappa.get(j) || [...lidPn].filter(([, pn]) => pn === j).map(([lid]) => mappa.get(lid)).find(Boolean) || '';

  /** Nome da mostrare: rubrica, poi nome WhatsApp, poi numero; mai il codice nascosto. Gruppi: il loro nome. */
  function nomeDi(c) {
    if (gruppo(c.jid)) return gruppi.get(c.jid) || nomeChat(c);
    return nomeDa(rubrica, c.jid) || c.nome || nomeDa(notify, c.jid) || nomeChat(c);
  }
  /** Chi ha scritto un messaggio in un gruppo: rubrica, poi nome WhatsApp del messaggio, poi numero. */
  function nomePersona(jid, ripiego = '') {
    const j = jidChat(jid);
    if (!j) return ripiego || 'Qualcuno';
    return nomeDa(rubrica, j) || ripiego || nomeDa(notify, j) || nomeChat({ jid: j, nome: '' });
  }
  function nomeGruppo(jid, nome) {
    const n = String(nome || '').trim();
    if (gruppo(jid) && n) gruppi.set(jid, n);
  }

  /** Dalla rubrica/storico: un contatto può portare sia il codice nascosto sia il numero. */
  function imparaDaContatto(k) {
    if (!k) return;
    const pn = soloUtente(k.phoneNumber || (String(k.id || '').endsWith('@s.whatsapp.net') ? k.id : ''));
    const lid = soloUtente(k.lid || (String(k.id || '').endsWith('@lid') ? k.id : ''));
    if (lid && pn) imparaLid(lid, pn);
    const n1 = String(k.name || '').trim();
    const n2 = String(k.notify || k.verifiedName || '').trim();
    for (const j of [pn, lid].filter(Boolean)) {
      if (n1) rubrica.set(j, n1);
      if (n2) notify.set(j, n2);
    }
  }

  /** Ricorda un messaggio. Restituisce il jid della chat (o '' se ignorato). */
  function ricorda(m) {
    const k = m?.key || {};
    const grezzo = soloUtente(k.remoteJid);
    if (!chatValida(grezzo)) return '';
    const inGruppo = gruppo(grezzo);
    const alt = soloUtente(k.remoteJidAlt);
    if (alt && !inGruppo) {
      if (grezzo.endsWith('@lid')) imparaLid(grezzo, alt);
      else imparaLid(alt, grezzo);
    }
    // Nei gruppi: chi ha scritto (anche lui può avere numero e codice nascosto).
    const autore = inGruppo && !k.fromMe ? soloUtente(k.participant) : '';
    const autoreAlt = inGruppo ? soloUtente(k.participantAlt || k.participantPn) : '';
    if (autore && autoreAlt) {
      if (autore.endsWith('@lid')) imparaLid(autore, autoreAlt);
      else imparaLid(autoreAlt, autore);
    }
    const jid = jidChat(grezzo);
    const testo = testoDi(m).trim();
    if (!testo) return '';
    const ts = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? Date.now() / 1000) * 1000;
    let c = chats.get(jid);
    if (!c) {
      c = { jid, nome: '', messaggi: [], ts: 0 };
      chats.set(jid, c);
    }
    if (!k.fromMe && m.pushName && !inGruppo) c.nome = m.pushName;
    if (c.messaggi.some((x) => x.id === k.id)) return jid;
    // Hai scritto tu (da HUB o dal telefono): la chat è letta, come fa WhatsApp.
    if (k.fromMe) lettaQui(c);
    const allegato = allegatoDi(m);
    c.messaggi.push({
      id: k.id, daMe: !!k.fromMe, testo: testo.slice(0, 4000), ts,
      ...(allegato ? { allegato } : {}),
      ...(autore ? { autore, autoreNome: String(m.pushName || '').slice(0, 100) } : {}),
    });
    if (allegato) grezzi.set(k.id, { key: m.key, message: m.message, messageTimestamp: m.messageTimestamp });
    c.messaggi.sort((a, b) => a.ts - b.ts);
    if (c.messaggi.length > MAX_MSG) togli(c.messaggi.splice(0, c.messaggi.length - MAX_MSG));
    c.ts = Math.max(c.ts, ts);
    if (chats.size > MAX_CHAT) {
      const vecchie = [...chats.values()].sort((a, b) => a.ts - b.ts).slice(0, chats.size - MAX_CHAT);
      for (const v of vecchie) {
        togli(v.messaggi);
        chats.delete(v.jid);
      }
    }
    return jid;
  }

  // ---------------------------------------------------------------- Letti / non letti (stessi di WhatsApp)
  // c.nonLetti = quanti messaggi non letti; c.daLeggere = chiavi dei messaggi arrivati e non letti
  // (servono per dire a WhatsApp «letti» quando apri la chat in HUB).
  function lettaQui(c) {
    c.nonLetti = 0;
    c.daLeggere = [];
  }
  /** Messaggio appena arrivato da un'altra persona: conta come non letto. */
  function arrivato(m) {
    const k = m?.key || {};
    if (k.fromMe) return;
    const c = chats.get(jidChat(k.remoteJid));
    if (!c || !c.messaggi.some((x) => x.id === k.id)) return;
    c.daLeggere = c.daLeggere || [];
    if (c.daLeggere.some((x) => x.key.id === k.id)) return;
    const ts = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? Date.now() / 1000);
    c.daLeggere.push({ key: { remoteJid: k.remoteJid, id: k.id, fromMe: false, ...(k.participant ? { participant: k.participant } : {}) }, ts });
    if (c.daLeggere.length > MAX_MSG) c.daLeggere.splice(0, c.daLeggere.length - MAX_MSG);
    c.nonLetti = (c.nonLetti || 0) + 1;
  }
  /** Aperta in HUB: azzera e restituisce cosa dire a WhatsApp (chiavi + ultimo messaggio). */
  function letta(jid) {
    const c = chats.get(jidChat(jid));
    if (!c) return null;
    const chiavi = (c.daLeggere || []).map((x) => x.key);
    const u = c.messaggi[c.messaggi.length - 1];
    const ultimo = u ? { key: { remoteJid: c.jid, id: u.id, fromMe: !!u.daMe, ...(u.autore && !u.daMe ? { participant: u.autore } : {}) }, messageTimestamp: Math.floor(u.ts / 1000) } : null;
    const eraNonLetta = (c.nonLetti || 0) > 0;
    lettaQui(c);
    return { jid: c.jid, chiavi, ultimo, eraNonLetta };
  }
  /** WhatsApp dice (dal telefono o da un altro dispositivo) quanti non letti ha la chat: 0 = letta, -1 = «segna come non letta». */
  function nonLettiDaWhatsApp(jid, n) {
    if (typeof n !== 'number') return;
    const c = chats.get(jidChat(jid));
    if (!c) return;
    if (n === 0) lettaQui(c);
    else if (n < 0) c.nonLetti = Math.max(1, c.nonLetti || 0);
  }
  /** Fotografia iniziale (storico): quanti non letti ha ogni chat sul telefono. */
  function nonLettiIniziali(jid, n) {
    if (typeof n !== 'number' || n < 0) return;
    const c = chats.get(jidChat(jid));
    if (!c) return;
    if (n === 0) lettaQui(c);
    else c.nonLetti = Math.max(n, (c.daLeggere || []).length);
  }
  /** Ricevuta «letto» da un mio dispositivo per un messaggio arrivato: letti lui e quelli prima. */
  function lettoFinoA(jid, id) {
    const c = chats.get(jidChat(jid));
    if (!c || !(c.nonLetti > 0)) return;
    const lista = c.daLeggere || [];
    const i = lista.findIndex((x) => x.key.id === id);
    if (i < 0) {
      // messaggio non in lista: se è l'ultimo arrivato, la chat è tutta letta
      const u = c.messaggi.filter((x) => !x.daMe).pop();
      if (u && u.id === id) lettaQui(c);
      return;
    }
    lista.splice(0, i + 1);
    c.nonLetti = lista.length;
  }

  /** Il messaggio originale di un allegato, solo se è ancora nella chat indicata. */
  function grezzo(jid, id) {
    const c = chats.get(jidChat(jid));
    if (!c || !c.messaggi.some((x) => x.id === id && x.allegato)) return null;
    return grezzi.get(id) || null;
  }

  /** Tutta la memoria, per passarla al servizio nuovo durante un aggiornamento (da RAM a RAM, mai su disco). */
  function esporta() {
    return { chats: [...chats.values()], lidPn: [...lidPn], rubrica: [...rubrica], notify: [...notify], grezzi: [...grezzi], gruppi: [...gruppi] };
  }
  /** Riprende la memoria passata dal servizio vecchio, senza perdere quello che è già arrivato. */
  function importa(d) {
    if (!d || typeof d !== 'object') return 0;
    for (const [a, b] of d.lidPn || []) lidPn.set(a, b);
    for (const [a, b] of d.rubrica || []) if (!rubrica.has(a)) rubrica.set(a, b);
    for (const [a, b] of d.notify || []) if (!notify.has(a)) notify.set(a, b);
    for (const [a, b] of d.grezzi || []) if (!grezzi.has(a)) grezzi.set(a, b);
    for (const [a, b] of d.gruppi || []) if (!gruppi.has(a)) gruppi.set(a, b);
    let n = 0;
    for (const v of d.chats || []) {
      if (!v?.jid || !Array.isArray(v.messaggi)) continue;
      const jid = jidChat(v.jid);
      const c = chats.get(jid);
      if (!c) chats.set(jid, { jid, nome: v.nome || '', messaggi: v.messaggi.slice(-MAX_MSG), ts: v.ts || 0, nonLetti: Number(v.nonLetti) || 0, daLeggere: Array.isArray(v.daLeggere) ? v.daLeggere.slice(-MAX_MSG) : [] });
      else {
        if (!c.nonLetti && v.nonLetti) {
          c.nonLetti = Number(v.nonLetti) || 0;
          c.daLeggere = Array.isArray(v.daLeggere) ? v.daLeggere.slice(-MAX_MSG) : [];
        }
        for (const m of v.messaggi) if (!c.messaggi.some((x) => x.id === m.id)) c.messaggi.push(m);
        c.messaggi.sort((a, b) => a.ts - b.ts);
        if (c.messaggi.length > MAX_MSG) togli(c.messaggi.splice(0, c.messaggi.length - MAX_MSG));
        if (!c.nome && v.nome) c.nome = v.nome;
        c.ts = Math.max(c.ts, v.ts || 0);
      }
      n++;
    }
    return n;
  }

  return {
    chats, jidChat, imparaLid, imparaDaContatto, ricorda, nomeDi, nomePersona, nomeGruppo, grezzo, esporta, importa,
    arrivato, letta, nonLettiDaWhatsApp, nonLettiIniziali, lettoFinoA,
    nomiInRubrica: () => rubrica.size,
    senzaNome: () => [...chats.values()].filter((c) => !gruppo(c.jid) && !nomeDa(rubrica, c.jid) && !c.nome && !nomeDa(notify, c.jid)).length,
    svuota: () => { chats.clear(); lidPn.clear(); rubrica.clear(); notify.clear(); grezzi.clear(); gruppi.clear(); },
  };
}
