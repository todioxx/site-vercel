export async function reserveHash(sql,sha256,token){
 if(!/^[a-f0-9]{64}$/.test(sha256)||! /^[a-f0-9-]{36}$/.test(token))throw new Error('Invalid reservation');
 const rows=await sql`SELECT reserve_storage_upload(${sha256},${token}) AS ok`;
 return rows[0]?.ok===true;
}
