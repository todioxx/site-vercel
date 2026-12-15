export function globalGenre(value) {
 const s=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const rules=[
 ['Ficção científica',/ficcao cientifica|sci.fi|distop|cyberpunk|space opera|pos.apocal|viagem no tempo/],
 ['Fantasia',/fantasia|fantasy|realismo magico/],
 ['Terror',/terror|horror|gotic/],
 ['Mistério e suspense',/misterio|suspense|thriller|policial|investigacao/],
 ['Romance',/romance|romant|chick.lit/],
 ['Clássicos',/classico/],
 ['Não ficção',/nao.ficcao|biografia|autobiografia|memorias|autoajuda|ensaio|historia|filosofia/],
 ['Poesia',/poesia|poema/],
 ['Aventura',/aventura/],
 ['Ficção',/ficcao|drama|conto|literatura/]];
 return rules.find(([,r])=>r.test(s))?.[0]||'Outros';
}
