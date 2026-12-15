import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import {createHash} from 'node:crypto';

export const engine=new PGlite();
export const demoPdf = await readFile(new URL('demo.pdf', import.meta.url));
const file=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
export function db(){
  return async (parts,...args)=>{
    const query=parts.reduce((s,p,i)=>s+(i?'$'+i:'')+p,'');
    return (await engine.query(query,args)).rows;
  };
}
export async function seed(){
  await engine.exec((await file('backend/database/schema.sql')).replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;',''));
  await engine.exec(await file('database/migrations/20261205_rate_limits.sql'));
  await engine.exec(await file('backend/migrations/022_pdf_limits.sql'));
  await engine.exec(`
    CREATE TABLE storage_assets(id int primary key,provider text,bucket text,object_key text,sha256 text,status text,deletion_started_at timestamptz,size_bytes bigint);
    ALTER TABLE books ADD COLUMN pdf_asset_id int;
    CREATE TABLE book_ratings(user_id uuid,book_id text,rating int);
    ALTER TABLE favorites ADD COLUMN is_favorite boolean default false, ADD COLUMN status text,
      ADD COLUMN current_page int, ADD COLUMN page_count int, ADD COLUMN updated_at timestamptz DEFAULT now();`);
  const hash=await bcrypt.hash('teste123',6);
  const sql=db();
  for(const name of ['admin','leitor','leitor2']){
    await sql`INSERT INTO users(username,email,password_hash,status,role)
    VALUES(${name},${name+'@example.invalid'},${hash},'approved',${name==='admin'?'admin':'member'})`;
  }
  const titles=['Cartas do observatório','A ilha das marés','Caderno de inverno'];
  const sha=createHash('sha256').update(demoPdf).digest('hex');
  for(const [i,provider] of ['coritan','backblaze','coritan'].entries()){
    const key='PDFs/teste-'+i+'--'+sha+'--'+'0'.repeat(32)+'.pdf';
    const url='https://site-vercel-vert.vercel.app/api/pdf-file?key='+encodeURIComponent(key)+(provider==='coritan'?'&provider=coritan':'');
    await sql`INSERT INTO storage_assets VALUES(${i},${provider},'configured-pdf-bucket',${key},${sha},'verified',null,${demoPdf.length})`;
    await sql`INSERT INTO books(id,title,author,description,genre,pages,download_url,pdf_asset_id,sort_order)
      VALUES(${'livro-'+i},${titles[i]},'Acervo de teste',${'PDF fictício • '+provider+' simulado'},'Teste local','1',${url},${i},${i})`;
  }
}
