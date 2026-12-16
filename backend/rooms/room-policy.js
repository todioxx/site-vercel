// Initial private-room domain model. No database or transport side effects.
export function createPrivateRoom(ownerId){
 if(typeof ownerId!=='string'||!ownerId.trim())throw new Error('Invalid owner');
 return {id:'private:'+ownerId,ownerId,name:'Meu quarto',version:1,guests:[],rows:['############','#..........#','#..........#','#..........#','#..........#','#..........#','#..........#','#####d######']};
}
export function canEnterRoom(room,userId){return !!userId&&(room.ownerId===userId||room.guests.includes(userId));}
export function canEditRoom(room,userId){return !!userId&&room.ownerId===userId;}
export function setRoomGuest(room,actorId,guestId,allowed){
 if(!canEditRoom(room,actorId))throw new Error('Forbidden');
 if(typeof guestId!=='string'||!guestId.trim()||guestId===actorId||typeof allowed!=='boolean')throw new Error('Invalid guest');
 const guests=new Set(room.guests);if(allowed)guests.add(guestId);else guests.delete(guestId);
 return {...room,guests:[...guests]};
}
