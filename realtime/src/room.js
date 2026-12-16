import { sceneDecision, loadSignedScene } from './scene-state.js';
import { runtimeScene } from '../../frontend/clube/engine/published-scene.js';
import { TILE } from '../../frontend/clube/map.js';
import { createTileWorld } from '../../frontend/clube/engine/tile-world.js';
import { cleanRoomRows } from '../../frontend/clube/engine/private-room.js';
// Uma sala do Clube do Livro (por enquanto só a biblioteca).
//
// Usa a API de hibernação de WebSocket: quando ninguém manda nada, a sala
// dorme e não gasta cota. Por isso o estado de cada pessoa fica guardado no
// próprio socket (serializeAttachment), e não em variáveis da classe.
// O histórico global fica na memória e é temporário. Conversas privadas
// ficam no armazenamento do Durable Object, separadas por par de usuários.
import { DurableObject } from 'cloudflare:workers';
import { signChatMessage } from '../../backend/lib/world-token.js';
import { cleanAvatar } from '../../frontend/clube/avatar-data.js';
import { SPAWN, DESTINATIONS } from '../../frontend/clube/map.js';
import { checkChat, checkMove, cleanChat, DIRECTIONS, HISTORY_SIZE, KICK_MS, MAX_PEOPLE } from './rules.js';

const publicPerson = person => ({
  uid: person.uid, name: person.name, avatar: person.avatar, role: person.role,
  x: person.x, y: person.y, dir: person.dir, moving: false, seat: person.seat || null
});

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.history = [];
    this.seq = 0;
    this.kicked = new Map();
    this.tableSessions = new Map();
    this.scene=runtimeScene(null);
    this.sceneVersion='0';
    // "ping" responde "pong" sem acordar a sala.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.kicked = new Map((await ctx.storage.get('kicked')) || []);
      this.tableSessions = new Map((await ctx.storage.get('tableSessions')) || []);
      const saved=await ctx.storage.get('publishedScene');
      if(saved){this.scene=runtimeScene(saved.scenario);this.sceneVersion=saved.id;}
    });
  }

  async ensureScene(claims, pass) {
    const decision=sceneDecision(this.sceneVersion,claims.sceneVersion);
    if(decision!=='load'){
      if(decision==='reject')console.warn('Scenario rejected',{current:this.sceneVersion,requested:claims.sceneVersion});
      return decision==='reuse';
    }
    let loaded;
    try {loaded=await loadSignedScene(this.env,claims,pass);}
    catch(error){console.error('Scenario fetch failed',{version:claims.sceneVersion,channel:claims.channel,error:error.message});return false;}
    // A mesma sala conserva amizades e DMs; tokens antigos não revertem o mapa.
    return this.ctx.blockConcurrencyWhile(async()=>{
      const current=sceneDecision(this.sceneVersion,claims.sceneVersion);
      if(current!=='load')return current==='reuse';
      try {
        const {id,scene}=loaded;
        await this.ctx.storage.transaction(async txn=>{
          await txn.put('publishedScene',{id,scenario:scene.draft});
          await txn.put('tableSessions',[]);
          for(const table of this.tableSessions.values())await txn.delete('table-chat:'+table.sessionId);
        });
        this.scene=scene;this.sceneVersion=id;
        this.tableSessions.clear();this.history=[];
        // As mesas dependem da geometria antiga. Amigos e mensagens privadas permanecem.
        for(const {ws} of this.people()){
          ws.serializeAttachment(null);
          this.send(ws,{t:'error',code:'scene-updated'});
          try{ws.close(4005,'scene-updated');}catch{}
        }
        await this.ctx.storage.deleteAlarm();
        return true;
      }catch(error){console.error('Scenario persistence failed',{version:claims.sceneVersion,error:error.message});return false;}
    });
  }

  tableSnapshot() {
    return [...this.tableSessions.values()].map(table => ({
      slot: table.slot, book: table.book, members: table.members.length, sessionId: table.sessionId,
      emptyAt: table.emptyAt || null,
      expiresAt: table.emptyAt ? table.emptyAt + 120000 : null
    }));
  }

  async saveTableSessions() {
    await this.ctx.storage.put('tableSessions', [...this.tableSessions]);
  }

  async releaseTablePerson(person) {
    if (!person?.tableSlot) return;
    const table = this.tableSessions.get(person.tableSlot);
    if (!table) return;
    table.members = table.members.filter(uid => uid !== person.uid);
    if (!table.members.length) table.emptyAt = Date.now();
    this.tableSessions.set(table.slot, table);
    await this.saveTableSessions();
    const nextExpiry = [...this.tableSessions.values()]
      .filter(item => !item.members.length && item.emptyAt)
      .reduce((min, item) => Math.min(min, item.emptyAt + 120000), Infinity);
    if (Number.isFinite(nextExpiry)) await this.ctx.storage.setAlarm(nextExpiry);
    else await this.ctx.storage.deleteAlarm();
    this.broadcast({ t: 'table-state', tables: this.tableSnapshot() });
  }

  async clearExpiredTables(now = Date.now()) {
    let changed = false;
    for (const [slot, table] of this.tableSessions) {
      if (!table.members.length && table.emptyAt && table.emptyAt + 120000 <= now) {
        this.tableSessions.delete(slot);
        await this.ctx.storage.delete('table-chat:' + table.sessionId);
        changed = true;
      }
    }
    if (changed) {
      await this.saveTableSessions();
      this.broadcast({ t: 'table-state', tables: this.tableSnapshot() });
    }
    const next = [...this.tableSessions.values()]
      .filter(table => !table.members.length && table.emptyAt)
      .reduce((min, table) => Math.min(min, table.emptyAt + 120000), Infinity);
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAlarm();
    return changed;
  }

  async alarm() {
    await this.clearExpiredTables(Date.now());
  }

  people() {
    const list = [];
    for (const ws of this.ctx.getWebSockets()) {
      const person = ws.deserializeAttachment();
      if (person) list.push({ ws, person });
    }
    return list;
  }

  send(ws, message) {
    try { ws.send(JSON.stringify(message)); } catch { /* conexão já caiu */ }
  }

  broadcast(message, exceptUid = null) {
    const text = JSON.stringify(message);
    for (const { ws, person } of this.people()) {
      if (person.uid === exceptUid) continue;
      try { ws.send(text); } catch { /* conexão já caiu */ }
    }
  }

  refuse(server, code, reason) {
    this.ctx.acceptWebSocket(server);
    this.send(server, { t: 'error', code: reason });
    server.close(code, reason);
  }

  async fetch(request) {
    let claims;
    try { claims = JSON.parse(request.headers.get('X-World-User') || ''); } catch { claims = null; }
    if (!claims?.sub) return new Response('Sem passe.', { status: 401 });

    const privateRoom=String(claims.room||'').startsWith('private-');
    const rows=privateRoom?cleanRoomRows(claims.rows):null;
    if(!privateRoom && !await this.ensureScene(claims,request.headers.get('X-World-Pass')))return new Response('Cenário indisponível ou desatualizado.',{status:409});
    if(privateRoom&&!rows)return new Response('Mapa inválido.',{status:400});
    const active=this.people();
    if(privateRoom&&active.some(({person})=>JSON.stringify(person.rows)!==JSON.stringify(rows)))return new Response('Mapa alterado; aguarde a sala esvaziar.',{status:409});
    const { 0: client, 1: server } = new WebSocketPair();
    const now = Date.now();
    await this.clearExpiredTables(now);

    if ((this.kicked.get(claims.sub) || 0) > now) {
      this.refuse(server, 4003, 'kicked');
      return new Response(null, { status: 101, webSocket: client });
    }

    // A mesma pessoa abriu a sala em outra aba: fecha a conexão antiga.
    const current = this.people();
    for (const { ws, person } of current) {
      if (person.uid === claims.sub) {
        await this.releaseTablePerson(person);
        ws.serializeAttachment(null);
        this.send(ws, { t: 'error', code: 'elsewhere' });
        ws.close(4004, 'elsewhere');
      }
    }
    const others = current.filter(({ person }) => person.uid !== claims.sub);
    if (others.length >= MAX_PEOPLE) {
      this.refuse(server, 4002, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }

    const person = {
      uid: claims.sub,
      name: String(claims.name || 'Leitor').slice(0, 40),
      role: claims.role === 'admin' ? 'admin' : 'member',
      avatar: cleanAvatar(claims.avatar),
      room:claims.room||'biblioteca',rows,sceneVersion:claims.sceneVersion,seat:null,
      x: privateRoom?88:SPAWN.x, y: privateRoom?104:SPAWN.y, dir: 'up',
      moveAt: now, chatAt: 0, strikes: 0, mutedUntil: 0
    };
    this.ctx.acceptWebSocket(server, [person.uid]);
    server.serializeAttachment(person);

    this.send(server, {
      t: 'welcome',
      you: person.uid,
      people: [...others.map(({ person: other }) => publicPerson(other)), publicPerson(person)],
      history: this.history,
      tables: this.tableSnapshot(), rows, sceneVersion:claims.sceneVersion
    });
    this.broadcast({ t: 'join', person: publicPerson(person) }, person.uid);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 1200) return;
    const person = ws.deserializeAttachment();
    if (!person) return;
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    const now = Date.now();

    if(person.rows&&!['move','chat'].includes(message.t))return;
    if(!person.rows && (person.sceneVersion||'0')!==this.sceneVersion)return;
    const layout=person.rows?createTileWorld({rows:person.rows,gardenRows:[],gardenOffset:person.rows.length}):this.scene.layout;
    if(message.t==='sit'||message.t==='stand'){
      const seat=message.t==='sit'?this.scene.seats.get(String(message.id||'')):this.scene.seats.get(person.seat);
      if(!seat||person.rows)return;
      if(message.t==='sit'){
        if(person.seat||Math.hypot(person.x-seat.x,person.y-seat.y)>TILE*1.8 || this.people().some(p=>p.person.seat===seat.id))return;
        Object.assign(person,{x:seat.x,y:seat.y,dir:seat.dir,seat:seat.id,moveAt:now});
      }else{if(!person.seat)return;Object.assign(person,{...seat.stand,seat:null,moveAt:now});}
      ws.serializeAttachment(person);
      this.broadcast({t:'seat',uid:person.uid,x:person.x,y:person.y,dir:person.dir,seat:person.seat});return;
    }
    if (message.t === 'friends-list' || message.t === 'friend-action') {
      const prefix = uid => 'friend:' + encodeURIComponent(uid) + ':';
      const key = (a,b) => prefix(a) + encodeURIComponent(b);
      const sendList = async (socket, uid) => {
        const rows = await this.ctx.storage.list({prefix:prefix(uid)});
        this.send(socket,{t:'friends-list',friends:[...rows.values()]});
      };
      if (message.t === 'friends-list') { await sendList(ws,person.uid); return; }
      const uid = typeof message.uid === 'string' ? message.uid : '';
      if (!uid || uid === person.uid || uid.length > 200 || now-(person.friendAt||0)<700) return;
      person.friendAt=now; ws.serializeAttachment(person);
      const peer=this.people().find(item=>item.person.uid===uid);
      await this.ctx.storage.transaction(async txn=>{
        const a=key(person.uid,uid), b=key(uid,person.uid);
        const existing=await txn.get(a);
        if(message.action==='request' && !existing && peer){
          const list=await txn.list({prefix:prefix(person.uid),limit:200});
          const other=await txn.list({prefix:prefix(uid),limit:200});
          if(list.size>=200 || other.size>=200) return;
          await txn.put(a,{uid,name:peer.person.name,status:'outgoing'});
          await txn.put(b,{uid:person.uid,name:person.name,status:'incoming'});
        } else if(message.action==='accept' && existing?.status==='incoming'){
          await txn.put(a,{...existing,status:'accepted'});
          await txn.put(b,{uid:person.uid,name:person.name,status:'accepted'});
        } else if(message.action==='remove' && existing){
          await txn.delete(a); await txn.delete(b);
        }
      });
      await sendList(ws,person.uid);
      if(peer) await sendList(peer.ws,uid);
      return;
    }
    if (message.t === 'travel') {
      const target = Object.hasOwn(DESTINATIONS, message.destination) ? DESTINATIONS[message.destination] : null;
      if (!target || !layout.isWalkable(target.x,target.y) || now-(person.travelAt||0)<1000) { this.send(ws,{t:'travel-result',destination:message.destination,ok:false,error:'Destino indisponível ou viagem muito rápida.'}); return; }
      Object.assign(person, target, {moveAt:now,travelAt:now,seat:null});
      ws.serializeAttachment(person);
      this.send(ws,{t:'pos',...target,seat:null});
      this.send(ws,{t:'travel-result',destination:message.destination,ok:true,...target});
      this.broadcast({t:'move',uid:person.uid,...target,dir:person.dir,moving:false,seat:null},person.uid);
      return;
    }
    if (message.t === 'move') {
      const to = { x: Number(message.x), y: Number(message.y) };
      const dir = DIRECTIONS.includes(message.dir) ? message.dir : person.dir;
      if (person.seat || !checkMove(person, to, now - person.moveAt, layout.isWalkable)) {
        // Passo impossível: devolve a posição que a sala conhece.
        this.send(ws, { t: 'pos', x: person.x, y: person.y, seat:person.seat||null,dir:person.dir });
        return;
      }
      Object.assign(person, { x: to.x, y: to.y, dir, moveAt: now });
      ws.serializeAttachment(person);
      this.broadcast({ t: 'move', uid: person.uid, x: to.x, y: to.y, dir, moving: Boolean(message.moving) }, person.uid);
      return;
    }

    if (message.t === 'tables-state') {
      this.send(ws, { t: 'table-state', tables: this.tableSnapshot() });
      return;
    }

    if (message.t === 'table-join') {
      const slot = String(message.slot || '');
      const requested = message.book && typeof message.book === 'object' ? message.book : null;
      if (!this.scene.tables.has(slot)) return;
      const configuredBook=this.scene.tables.get(slot).action.bookId;
      await this.clearExpiredTables(now);
      // Uma pessoa só pode participar de uma mesa por vez.
      await this.releaseTablePerson(person);
      let table = this.tableSessions.get(slot);
      if (!table) {
        const bookId = String(requested?.id || '').slice(0, 200);
        if(configuredBook && bookId!==configuredBook)return this.send(ws,{t:'notice',text:'Esta mesa está reservada para outro livro.'});
        const title = String(requested?.title || '').trim().slice(0, 180);
        if (!bookId || !title) {
          this.send(ws, { t: 'notice', text: 'Escolha um livro válido para iniciar a mesa.' });
          return;
        }
        table = {
          slot, book: {
            id: bookId, title,
            author: String(requested.author || '').slice(0, 180),
            coverUrl: String(requested.coverUrl || '').slice(0, 1000),
            description: String(requested.description || '').slice(0, 1600)
          },
          members: [], emptyAt: null, sessionId: String(now) + '-' + String(this.seq++)
        };
      }
      // Se a mesa ainda está na janela de 2 minutos, mantém o livro anterior.
      if (table.emptyAt && table.emptyAt + 120000 <= now) {
        this.tableSessions.delete(slot);
        table = null;
        const bookId = String(requested?.id || '').slice(0, 200);
        const title = String(requested?.title || '').trim().slice(0, 180);
        if (!bookId || !title) {
          this.send(ws, { t: 'notice', text: 'Esta mesa ficou livre. Escolha um livro para começar.' });
          return;
        }
        table = { slot, book: { id: bookId, title, author: String(requested.author || '').slice(0,180), coverUrl: String(requested.coverUrl || '').slice(0,1000), description: String(requested.description || '').slice(0,1600) }, members: [], emptyAt: null, sessionId: String(now) + '-' + String(this.seq++) };
      }
      table.members = [...new Set([...(table.members || []), person.uid])];
      table.emptyAt = null;
      this.tableSessions.set(slot, table);
      person.tableSlot = slot;
      person.tableSessionId = table.sessionId;
      ws.serializeAttachment(person);
      await this.saveTableSessions();
      const history = (await this.ctx.storage.get('table-chat:' + table.sessionId)) || [];
      this.send(ws, { t: 'table-joined', table: { slot, book: table.book, members: table.members.length, sessionId: table.sessionId }, history });
      this.broadcast({ t: 'table-state', tables: this.tableSnapshot() });
      return;
    }

    if (message.t === 'table-leave') {
      await this.releaseTablePerson(person);
      person.tableSlot = null;
      person.tableSessionId = null;
      ws.serializeAttachment(person);
      this.send(ws, { t: 'table-left', slot: message.slot || null });
      return;
    }

    if (message.t === 'table-chat') {
      const slot = person.tableSlot;
      const table = slot && this.tableSessions.get(slot);
      const text = cleanChat(message.text);
      if (!table || !table.members.includes(person.uid) || person.tableSessionId !== table.sessionId || !text) return;
      const result = checkChat(person, now);
      ws.serializeAttachment({ ...person, ...result.state });
      if (!result.ok) { this.send(ws, { t: 'notice', text: result.notice }); return; }
      const chat = { room: 'table:' + slot, sessionId: table.sessionId, id: now * 1000 + (this.seq++ % 1000), uid: person.uid, name: person.name, text, at: now };
      chat.sig = await signChatMessage(this.env.WORLD_TOKEN_SECRET, chat);
      const key = 'table-chat:' + table.sessionId;
      const history = (await this.ctx.storage.get(key)) || [];
      history.push(chat);
      if (history.length > HISTORY_SIZE) history.shift();
      await this.ctx.storage.put(key, history);
      for (const { ws: target, person: member } of this.people()) {
        if (member.tableSlot === slot && member.tableSessionId === table.sessionId) this.send(target, { t: 'table-message', ...chat });
      }
      return;
    }

    if (message.t === 'dm-history') {
      const peer = String(message.uid || '');
      if (!peer || peer === person.uid) return;
      const key = [person.uid, peer].sort().join(':');
      const history = (await this.ctx.storage.get('dm:' + key)) || [];
      this.send(ws, { t: 'dm-history', uid: peer, history });
      return;
    }

    if (message.t === 'dm') {
      const to = String(message.to || '');
      const target = this.people().find(entry => entry.person.uid === to);
      const text = cleanChat(message.text);
      if (!to || to === person.uid || !target || !text) {
        this.send(ws, { t: 'notice', text: 'A pessoa escolhida não está mais na biblioteca.' });
        return;
      }
      const result = checkChat(person, now);
      ws.serializeAttachment({ ...person, ...result.state });
      if (!result.ok) { this.send(ws, { t: 'notice', text: result.notice }); return; }
      const chat = { room: 'private', id: now * 1000 + (this.seq++ % 1000), uid: person.uid, to, name: person.name, text, at: now };
      chat.sig = await signChatMessage(this.env.WORLD_TOKEN_SECRET, chat);
      const key = [person.uid, to].sort().join(':');
      const history = (await this.ctx.storage.get('dm:' + key)) || [];
      history.push(chat);
      if (history.length > HISTORY_SIZE) history.shift();
      await this.ctx.storage.put('dm:' + key, history);
      this.send(ws, { t: 'dm', ...chat });
      this.send(target.ws, { t: 'dm', ...chat });
      return;
    }

    if (message.t === 'chat') {
      const text = cleanChat(message.text);
      if (!text) return;
      const result = checkChat(person, now);
      ws.serializeAttachment({ ...person, ...result.state });
      if (!result.ok) { this.send(ws, { t: 'notice', text: result.notice }); return; }
      const chat = { room: person.room||'biblioteca', id: now * 1000 + (this.seq++ % 1000), uid: person.uid, name: person.name, text, at: now };
      chat.sig = await signChatMessage(this.env.WORLD_TOKEN_SECRET, chat);
      this.history.push(chat);
      if (this.history.length > HISTORY_SIZE) this.history.shift();
      this.broadcast({ t: 'chat', ...chat });
      return;
    }

    if (message.t === 'kick' && person.role === 'admin' && typeof message.uid === 'string' && message.uid !== person.uid) {
      this.kicked.set(message.uid, now + KICK_MS);
      for (const [uid, until] of this.kicked) if (until <= now) this.kicked.delete(uid);
      await this.ctx.storage.put('kicked', [...this.kicked]);
      for (const { ws: target, person: other } of this.people()) {
        if (other.uid !== message.uid) continue;
        await this.releaseTablePerson(other);
        target.serializeAttachment(null);
        this.send(target, { t: 'error', code: 'kicked' });
        target.close(4003, 'kicked');
        this.broadcast({ t: 'leave', uid: other.uid });
        this.broadcast({ t: 'notice', text: other.name + ' foi retirado da sala pela moderação.' });
      }
    }
  }

  async webSocketClose(ws) {
    const person = ws.deserializeAttachment();
    ws.serializeAttachment(null);
    try { ws.close(1000, 'tchau'); } catch { /* já fechado */ }
    if (!person) return;
    const stillHere = this.people().some(other => other.person.uid === person.uid && other.ws !== ws);
    if (!stillHere) {
      await this.releaseTablePerson(person);
      this.broadcast({ t: 'leave', uid: person.uid });
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
