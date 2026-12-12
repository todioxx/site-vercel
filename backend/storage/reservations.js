export async function reserveHash(sql,sha256,token){
  if(!/^[a-f0-9]{64}$/.test(sha256)||! /^[a-f0-9-]{36}$/.test(token))throw new Error('Invalid reservation');
  const rows=await sql`INSERT INTO storage_upload_reservations(sha256,owner_token,expires_at)
    VALUES (${sha256},${token},now()+interval '65 minutes')
    ON CONFLICT(sha256) DO UPDATE SET owner_token=EXCLUDED.owner_token,expires_at=EXCLUDED.expires_at
    WHERE storage_upload_reservations.expires_at<=now() OR storage_upload_reservations.owner_token=EXCLUDED.owner_token
    RETURNING sha256`;
  return rows.length===1;
}
