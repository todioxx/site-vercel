# Capas de livros

Diretório reservado à integração de upload e gerenciamento das capas pelo backend.

Não armazene arquivos enviados em produção neste diretório: o sistema de arquivos das funções da Vercel não é persistente. O fluxo de upload deverá enviar as imagens a um serviço de armazenamento persistente (bucket) e salvar no PostgreSQL somente a chave/URL do objeto.

O projeto Neon atual está em `aws-sa-east-1`, região que não consta entre as regiões atualmente listadas para o Neon Object Storage. Antes de escolher o bucket, confirmar um provedor compatível com a região e a infraestrutura do projeto.
