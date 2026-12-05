-- Todiox: limite de tentativas (login, cadastro, publicações, respostas, curtidas e denúncias)
-- Cada linha conta as tentativas de uma chave numa janela de tempo fixa.
-- A chave é guardada como hash SHA-256, então o banco não armazena IPs nem nomes de usuário em texto.

CREATE TABLE IF NOT EXISTS rate_limits (
  key_hash TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key_hash, window_start)
);

CREATE INDEX IF NOT EXISTS rate_limits_window_idx ON rate_limits(window_start);
