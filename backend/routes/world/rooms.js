import { cleanRoomRows } from '../../../frontend/clube/engine/private-room.js';
import { currentUser } from '../../lib/auth.js';
import { db } from '../../lib/db.js';
import { json, method, readBody } from '../../lib/http.js';
import { createPrivateRoom } from '../../rooms/room-policy.js';
export default async function handler(req,res){
 if(!method(req,res,['GET','POST']))return;
 res.setHeader('Cache-Control','private, no-store');
 try{
 const user=await currentUser(req);if(!user)return json(res,401,{message:'Entre para continuar.'});
 const sql=db();
 if(req.method==='POST'){
 const b=await readBody(req);
 if(!['rename','invite','revoke','layout'].includes(b.action))return json(res,400,{message:'Ação inválida.'});
 if(b.action==='rename'&&(typeof b.name!=='string'||!b.name.trim()||b.name.trim().length>80))return json(res,400,{message:'Nome inválido.'});
 if(b.action==='layout'&&!cleanRoomRows(b.rows))return json(res,400,{message:'Cenário inválido.'});
 if(b.action==='invite'&&b.guestId!==undefined&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(b.guestId)))return json(res,400,{message:'Convidado inválido.'});
 if(['invite','revoke'].includes(b.action)&&!(b.action==='invite'&&b.guestId)&&(typeof b.username!=='string'||!b.username.trim()||b.username.length>80))return json(res,400,{message:'Usuário inválido.'});
 await sql`INSERT INTO club_private_rooms(owner_id) VALUES(${user.id}) ON CONFLICT DO NOTHING`;
 if(b.action==='layout')await sql`UPDATE club_private_rooms SET layout=${JSON.stringify(cleanRoomRows(b.rows))}::jsonb,updated_at=now() WHERE owner_id=${user.id}`;
 else if(b.action==='rename')await sql`UPDATE club_private_rooms SET name=${b.name.trim()},updated_at=now() WHERE owner_id=${user.id}`;
 else{
 const [guest]=b.action==='invite'&&b.guestId?await sql`SELECT id FROM users WHERE id=${b.guestId} AND id<>${user.id} AND status='approved' LIMIT 1`:await sql`SELECT id FROM users WHERE lower(username)=lower(${b.username.trim()}) AND id<>${user.id} AND status='approved' LIMIT 1`;
 if(!guest)return json(res,404,{message:'Leitor não encontrado.'});
 if(b.action==='invite')await sql`INSERT INTO club_room_guests(owner_id,guest_id) VALUES(${user.id},${guest.id}) ON CONFLICT DO NOTHING`;
 else await sql`DELETE FROM club_room_guests WHERE owner_id=${user.id} AND guest_id=${guest.id}`;
 }
 return json(res,200,{ok:true});
 }
 const owner=String(req.query?.owner||'');
 if(owner){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(owner))return json(res,404,{message:'Quarto indisponível.'});
 const [room]=await sql`SELECT r.owner_id,r.name,r.layout,u.username FROM club_private_rooms r JOIN users u ON u.id=r.owner_id WHERE r.owner_id=${owner} AND u.status='approved' AND (r.owner_id=${user.id} OR EXISTS(SELECT 1 FROM club_room_guests g WHERE g.owner_id=r.owner_id AND g.guest_id=${user.id}))`;
 if(!room)return json(res,404,{message:'Quarto indisponível.'});
 return json(res,200,{room:{...createPrivateRoom(String(room.owner_id)),name:room.name,rows:cleanRoomRows(room.layout)||createPrivateRoom(String(room.owner_id)).rows,username:room.username},editable:room.owner_id===user.id});
 }
 const [own]=await sql`SELECT name,layout FROM club_private_rooms WHERE owner_id=${user.id}`;
 const guests=await sql`SELECT u.username FROM club_room_guests g JOIN users u ON u.id=g.guest_id WHERE g.owner_id=${user.id} ORDER BY u.username`;
 const invited=await sql`SELECT r.owner_id AS "ownerId",r.name,u.username FROM club_room_guests g JOIN club_private_rooms r ON r.owner_id=g.owner_id JOIN users u ON u.id=r.owner_id WHERE g.guest_id=${user.id} AND u.status='approved' ORDER BY r.name`;
 return json(res,200,{room:{...createPrivateRoom(String(user.id)),name:own?.name||'Meu quarto',rows:cleanRoomRows(own?.layout)||createPrivateRoom(String(user.id)).rows},guests,invited});
 }catch(e){console.error(e);return json(res,500,{message:'Não foi possível acessar os quartos. Verifique a migração do banco.'});}
}
