// Stessa persona indicata col numero e col codice nascosto (@lid): una sola chat, mai «numeri strani».
import { beforeEach, describe, expect, it } from 'vitest';
import { allegatoDi, creaMemoria, nomeChat, testoDi } from './memoria.mjs';

let chats, imparaDaContatto, imparaLid, jidChat, ricorda, nomeDi, senzaNome, grezzo, esporta, importa, nomePersona, nomeGruppo;

const PN = '391234567890@s.whatsapp.net';
const LID = '219876543210987@lid';
const msg = (id, remoteJid, testo, extra = {}) => ({
  key: { id, remoteJid, fromMe: false, ...extra },
  pushName: extra.fromMe ? undefined : 'martina',
  messageTimestamp: 1000 + Number(id.replace(/\D/g, '') || 0),
  message: { conversation: testo },
});

beforeEach(() => {
  ({ chats, imparaDaContatto, imparaLid, jidChat, ricorda, nomeDi, senzaNome, grezzo, esporta, importa, nomePersona, nomeGruppo } = creaMemoria());
});

describe('memoria hub-wa: codice nascosto (@lid) e numero', () => {
  it('remoteJidAlt nella busta: tutto finisce nella chat col numero', () => {
    ricorda(msg('a1', PN, 'ciao'));
    ricorda(msg('a2', LID, 'come va', { remoteJidAlt: PN }));
    expect([...chats.keys()]).toEqual([PN]);
    expect(chats.get(PN).messaggi.map((m) => m.testo)).toEqual(['ciao', 'come va']);
  });

  it('due chat già separate si uniscono quando si scopre chi è (lid-mapping)', () => {
    ricorda(msg('b1', PN, 'uno'));
    ricorda(msg('b2', LID, 'due', { fromMe: true }));
    expect(chats.size).toBe(2);
    imparaLid(LID + '', PN.replace('@', ':12@'));
    expect([...chats.keys()]).toEqual([PN]);
    const c = chats.get(PN);
    expect(c.nome).toBe('martina');
    expect(c.messaggi.map((m) => m.testo)).toEqual(['uno', 'due']);
    expect(jidChat(LID)).toBe(PN); // HUB con il vecchio jid trova ancora la chat (anche per «Invia»)
  });

  it('chat solo col codice nascosto diventa la chat col numero, senza duplicati di messaggi', () => {
    ricorda(msg('c1', LID, 'x'));
    ricorda(msg('c1', LID, 'x'));
    imparaLid(LID, PN);
    expect([...chats.keys()]).toEqual([PN]);
    expect(chats.get(PN).messaggi).toHaveLength(1);
  });

  it('dalla rubrica: contatto con lid e phoneNumber', () => {
    imparaDaContatto({ id: LID, phoneNumber: PN });
    ricorda(msg('d1', LID, 'ehi'));
    expect([...chats.keys()]).toEqual([PN]);
  });

  it('senza numero conosciuto: «Contatto senza nome», non il codice spacciato per numero', () => {
    expect(nomeChat({ jid: LID, nome: '' })).toBe('Contatto senza nome');
    expect(nomeChat({ jid: PN, nome: '' })).toBe('+391234567890');
    expect(nomeChat({ jid: LID, nome: 'Anna' })).toBe('Anna');
  });

  it('ignora stati, canali e dati sbagliati', () => {
    expect(ricorda(msg('e1', 'status@broadcast', 'stato'))).toBe('');
    expect(ricorda(msg('e2', '123@newsletter', 'canale'))).toBe('');
    imparaLid(PN, LID); // al contrario: ignorato
    expect(jidChat(PN)).toBe(PN);
    expect(chats.size).toBe(0);
  });

  it('Personale e Business hanno memorie separate', () => {
    const altra = creaMemoria();
    ricorda(msg('f1', PN, 'personale'));
    altra.ricorda(msg('f2', PN, 'business'));
    expect(chats.get(PN).messaggi.map((m) => m.testo)).toEqual(['personale']);
    expect(altra.chats.get(PN).messaggi.map((m) => m.testo)).toEqual(['business']);
  });

  it('nomi arrivati PRIMA delle chat non si perdono; la rubrica vince sul nome WhatsApp', () => {
    imparaDaContatto({ id: PN, name: 'Martina B.' });
    imparaDaContatto({ id: LID, phoneNumber: PN, notify: 'tina' });
    ricorda(msg('g1', PN, 'ciao', { fromMe: true }));
    expect(nomeDi(chats.get(PN))).toBe('Martina B.');
    expect(senzaNome()).toBe(0);
  });
  it('solo nome WhatsApp (notify) o niente: numero come ultima scelta', () => {
    const altro = '33600000000@s.whatsapp.net';
    ricorda(msg('h1', altro, 'x', { fromMe: true }));
    expect(nomeDi(chats.get(altro))).toBe('+33600000000');
    expect(senzaNome()).toBe(1);
    imparaDaContatto({ id: altro, notify: 'Paul' });
    expect(nomeDi(chats.get(altro))).toBe('Paul');
  });
  it('nome della rubrica salvato sul codice nascosto vale anche per la chat col numero', () => {
    imparaLid(LID, PN);
    imparaDaContatto({ id: LID, name: 'Martina' });
    ricorda(msg('i1', PN, 'ok', { fromMe: true }));
    expect(nomeDi(chats.get(PN))).toBe('Martina');
  });

});

const foto = (id, jid = PN, extra = {}) => ({
  key: { id, remoteJid: jid, fromMe: false },
  messageTimestamp: 2000,
  message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 120000, caption: 'guarda', mediaKey: new Uint8Array([1, 2, 3]), url: 'https://x' }, ...extra },
});
const pdf = (id) => ({
  key: { id, remoteJid: PN, fromMe: false },
  messageTimestamp: 2001,
  message: { documentWithCaptionMessage: { message: { documentMessage: { mimetype: 'application/pdf', fileLength: { low: 300000, high: 0 }, fileName: 'offerta.pdf', caption: 'ecco' } } } },
});

describe('allegati: foto e documenti a richiesta', () => {
  it('riconosce foto e PDF (anche documento con didascalia)', () => {
    expect(allegatoDi(foto('a'))).toEqual({ tipo: 'foto', mime: 'image/jpeg', byte: 120000, nome: '' });
    expect(allegatoDi(pdf('b'))).toEqual({ tipo: 'documento', mime: 'application/pdf', byte: 300000, nome: 'offerta.pdf' });
    expect(testoDi(pdf('b'))).toBe('[documento] offerta.pdf');
  });
  it('«visualizza una volta» non è mai scaricabile', () => {
    const vu = { key: { id: 'v', remoteJid: PN }, message: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } } };
    expect(allegatoDi(vu)).toBeNull();
    expect(testoDi(vu)).toMatch(/una volta/);
  });
  it('tiene il messaggio originale solo finché è nella chat giusta', () => {
    ricorda({ ...foto('f1'), messageTimestamp: 1 }); // la più vecchia
    expect(grezzo(PN, 'f1')?.message.imageMessage.mimetype).toBe('image/jpeg');
    expect(grezzo('altro@s.whatsapp.net', 'f1')).toBeNull();
    expect(chats.get(PN).messaggi[0].allegato.tipo).toBe('foto');
    for (let i = 0; i < 45; i++) ricorda(msg('t' + i, PN, 'testo ' + i));
    expect(grezzo(PN, 'f1')).toBeNull(); // uscito dalla lista: dimenticato
  });
  it('passaggio da un servizio all\'altro: chat, nomi e allegati ripresi senza doppioni', () => {
    imparaDaContatto({ id: PN, name: 'Martina' });
    ricorda(foto('f2'));
    ricorda(msg('m1', PN, 'ciao'));
    const dati = JSON.parse(JSON.stringify(esporta()));
    const nuova = creaMemoria();
    nuova.ricorda(msg('m1', PN, 'ciao')); // già arrivato anche al servizio nuovo
    expect(nuova.importa(dati)).toBe(1);
    const c = nuova.chats.get(PN);
    expect(c.messaggi.map((m) => m.id).sort()).toEqual(['f2', 'm1']);
    expect(new Set(c.messaggi.map((m) => m.id)).size).toBe(c.messaggi.length);
    expect(c.messaggi.length).toBe(2);
    expect(nuova.nomeDi(c)).toBe('Martina');
    expect(nuova.grezzo(PN, 'f2')).not.toBeNull();
    expect(nuova.importa(null)).toBe(0);
  });
});

const G = '120363000000000001@g.us';
const inGruppo = (id, participant, testo, extra = {}) => ({
  key: { id, remoteJid: G, participant, fromMe: false, ...extra },
  pushName: extra.fromMe ? undefined : 'Paolo WA',
  messageTimestamp: 3000 + Number(id.replace(/\D/g, '') || 0),
  message: { conversation: testo },
});

describe('gruppi', () => {
  it('i gruppi entrano nella lista; stati e broadcast no', () => {
    ricorda(inGruppo('g1', PN, 'ciao a tutti'));
    expect(chats.has(G)).toBe(true);
    expect(ricorda({ key: { id: 's', remoteJid: 'status@broadcast' }, message: { conversation: 'x' } })).toBe('');
  });
  it('il nome del gruppo non diventa quello di chi scrive', () => {
    ricorda(inGruppo('g2', PN, 'ehi'));
    expect(nomeDi(chats.get(G))).toBe('Gruppo senza nome');
    nomeGruppo(G, 'Famiglia');
    expect(nomeDi(chats.get(G))).toBe('Famiglia');
  });
  it('ricorda chi ha scritto: rubrica, poi nome WhatsApp, anche col codice nascosto', () => {
    ricorda(inGruppo('g3', LID, 'sono io', { participantAlt: PN }));
    const m = chats.get(G).messaggi[0];
    expect(m.autore).toBe(LID);
    expect(nomePersona(m.autore, m.autoreNome)).toBe('Paolo WA');
    imparaDaContatto({ id: PN, name: 'Paolo Bifulco' });
    expect(nomePersona(m.autore, m.autoreNome)).toBe('Paolo Bifulco');
  });
  it('i miei messaggi nel gruppo non hanno autore; nome del gruppo passa all\'aggiornamento', () => {
    ricorda(inGruppo('g4', undefined, 'rispondo io', { fromMe: true }));
    expect(chats.get(G).messaggi[0].autore).toBeUndefined();
    nomeGruppo(G, 'Famiglia');
    const nuova = creaMemoria();
    nuova.importa(JSON.parse(JSON.stringify(esporta())));
    expect(nuova.nomeDi(nuova.chats.get(G))).toBe('Famiglia');
  });
});

describe('letti / non letti come su WhatsApp', () => {
  it('arrivato conta, letta azzera e restituisce le chiavi per WhatsApp', () => {
    const M = creaMemoria();
    for (const id of ['m1', 'm2']) { const m = msg(id, PN, 'ciao'); M.ricorda(m); M.arrivato(m); }
    const c = M.chats.get(PN);
    expect(c.nonLetti).toBe(2);
    const r = M.letta(PN);
    expect(r.eraNonLetta).toBe(true);
    expect(r.chiavi.map((k) => k.id)).toEqual(['m1', 'm2']);
    expect(r.ultimo.key.id).toBe('m2');
    expect(c.nonLetti).toBe(0);
  });
  it('letta sul telefono (unreadCount 0) → letta anche in HUB; -1 = segnata non letta', () => {
    const M = creaMemoria();
    const m = msg('m1', PN, 'ciao'); M.ricorda(m); M.arrivato(m);
    M.nonLettiDaWhatsApp(PN, 0);
    expect(M.chats.get(PN).nonLetti).toBe(0);
    M.nonLettiDaWhatsApp(PN, -1);
    expect(M.chats.get(PN).nonLetti).toBe(1);
  });
  it('ricevuta «letto» da un mio dispositivo: letti quel messaggio e quelli prima', () => {
    const M = creaMemoria();
    for (const id of ['m1', 'm2', 'm3']) { const m = msg(id, PN, 'x'); M.ricorda(m); M.arrivato(m); }
    M.lettoFinoA(PN, 'm2');
    expect(M.chats.get(PN).nonLetti).toBe(1);
    M.lettoFinoA(PN, 'm3');
    expect(M.chats.get(PN).nonLetti).toBe(0);
  });
  it('se rispondo io la chat è letta; il codice nascosto porta i non letti nella chat col numero', () => {
    const M = creaMemoria();
    const a = msg('m1', LID, 'x'); M.ricorda(a); M.arrivato(a);
    M.imparaLid(LID, PN);
    expect(M.chats.get(PN).nonLetti).toBe(1);
    M.lettoFinoA(LID, 'm1');
    expect(M.chats.get(PN).nonLetti).toBe(0);
    const b = msg('m2', PN, 'y'); M.ricorda(b); M.arrivato(b);
    M.ricorda(msg('m3', PN, 'risposta', { fromMe: true }));
    expect(M.chats.get(PN).nonLetti).toBe(0);
  });
  it('i non letti passano al servizio nuovo durante un aggiornamento', () => {
    const M = creaMemoria();
    const m = msg('m1', PN, 'x'); M.ricorda(m); M.arrivato(m);
    const N = creaMemoria();
    N.importa(JSON.parse(JSON.stringify(M.esporta())));
    expect(N.chats.get(PN).nonLetti).toBe(1);
    expect(N.letta(PN).chiavi[0].id).toBe('m1');
  });
});
