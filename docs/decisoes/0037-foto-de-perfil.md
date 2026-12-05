# 0037. Foto de perfil não é anexo

- **Status:** aceita
- **Data:** 05/12/2026
- **Origem:** Proposta aceita por Warley em 05/12/2026 (plano da F1.1c).

## Contexto

O ADR 0018 trata de anexos (de documentos, consultas, exames) e pede miniatura gerada no servidor. A foto de perfil já sobe pequena e aparece em quase toda tela, também sem conexão.

## Decisão

- A foto de perfil não é um Arquivo nem um anexo. É uma imagem quadrada de até 512 px, JPG ou PNG, recortada e reduzida no aparelho (celular ou computador) antes do envio.
- Ela é guardada pelo hash no mesmo depósito dos arquivos, **sem miniatura**: o ADR 0018 continua valendo para os anexos.
- O servidor recusa foto com metadados (EXIF, GPS, XMP, IPTC).
- O celular baixa as fotos no sync, guarda cifradas e não as conta no limite de espaço dos arquivos.
- Não entra no histórico de acesso.
- A foto trocada ou tirada sai do disco quando ninguém mais a usa. O que subiu e nunca foi usado sai depois de 24 h.

## Consequências

O backup ainda guarda uma foto apagada até a retenção vencer, como o resto (ADR 0015 e 0028). A miniatura dos anexos chega na F1.6.
