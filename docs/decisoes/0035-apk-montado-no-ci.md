# 0035. O APK é montado e assinado no CI

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Warley em 04/12/2026: não pode instalar o Android Studio nem o SDK no computador dele.

## Contexto

A 0029 pede a chave de assinatura fora do repositório, com cópia no backup. As specs supunham que o APK seria montado no computador do admin.

## Decisão

- O GitHub Actions monta o APK e o assina com uma chave fixa, que já é a definitiva.
- A chave vive nos GitHub Secrets do repositório. Warley guarda o arquivo `.p12` e a senha (no papel); a partir da F0.7 o arquivo entra no backup.
- Até a F1.8, o APK é baixado dos artefatos do Actions e instalado à mão.
- O APK de depuração nunca é distribuído: a chave dele muda a cada execução.

## Consequências

Quem controla a conta do GitHub consegue assinar um APK. Perder a chave obriga a reinstalar o app em todos os celulares. Na F1.8, o `publish-apk` confere a assinatura no servidor.
