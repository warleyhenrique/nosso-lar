// Quem pode assinar o app, e quem a casa ainda aceita (docs/06-seguranca.md e docs/05-sync.md).

/** SHA-256 do certificado de assinatura do app. Não é segredo; o CI confere o mesmo valor (ADR 0035). */
export const RELEASE_CERT_SHA256 = '3eb46784c27cfcc39f6278c9df59a5894e052440b6620565ea4815dd65972f07';

export const APP_PACKAGE = 'br.app.quintaldigital.nossolar';

/**
 * Abaixo disto o sync responde 426. Nunca pode passar da primeira versão que entende o 426
 * (a da F1.8a): um app anterior não saberia sair da recusa.
 */
export const MIN_APP_VERSION_CODE = 0;
