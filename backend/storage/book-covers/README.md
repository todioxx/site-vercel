# Capas de livros do Todiox

As capas enviadas pelo painel administrativo são armazenadas diretamente neste diretório do repositório GitHub.

- Formatos aceitos: JPG, PNG, WEBP e GIF.
- Tamanho máximo por imagem: 2,5 MB.
- O banco Neon armazena a URL pública da imagem, não o arquivo.
- Cada envio cria um commit no branch configurado.
- O upload é realizado pela API protegida por autenticação de administrador.

Não coloque tokens ou credenciais neste diretório. O token GitHub deve ficar somente nas variáveis de ambiente da Vercel.
