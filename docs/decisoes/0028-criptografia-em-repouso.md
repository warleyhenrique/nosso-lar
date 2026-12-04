# 0028. Criptografia em repouso e apagar de verdade

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T7).

## Contexto

Com documentos e exames, um celular ou disco perdido não pode expor a família.

## Decisão

- No celular: banco com SQLCipher e arquivos criptografados, com a chave no cofre do Android (Keystore).
- No servidor: disco de dados criptografado. A regra de destravar depois de queda de luz está em `08-operacao.md`.
- Apagar remove o conteúdo e o arquivo e deixa só a marca de exclusão.
- Histórico de acesso em exames e arquivos de documento.

## Consequências

Detalhes em `06-seguranca.md`.
