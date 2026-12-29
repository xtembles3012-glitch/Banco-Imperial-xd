export const PRIVACY_POLICY_VERSION = '2026-12-27-v1';

export interface PrivacyPolicySection {
  heading: string;
  body: string[];
}

/**
 * Documento central de Políticas de Privacidad de Imperial Bank.
 * Reemplaza este contenido cuando el administrador envíe el documento definitivo.
 */
export const PRIVACY_POLICY_NOTICE =
  'Versión provisional lista para ser reemplazada por el documento definitivo del administrador. Debes leer todo el texto hasta el final para habilitar tu cuenta.';

export const PRIVACY_POLICY_SECTIONS: PrivacyPolicySection[] = [
  {
    heading: '1. Información que solicitamos',
    body: [
      'Para habilitar tu cuenta en Imperial Bank solicitamos únicamente tu nombre completo, tu edad (no importa si eres mayor o menor de edad), tu género y tu correo electrónico de acceso mediante Google Sign-In.',
      'Nunca solicitamos ni almacenamos contraseñas de Google, números de tarjetas bancarias reales, cuentas bancarias externas ni dinero real.',
    ],
  },
  {
    heading: '2. Uso de la información',
    body: [
      'Tus datos se utilizan exclusivamente para identificar tu cuenta dentro de Imperial Bank, mostrar tu nombre en el directorio de pagos internos, administrar tus movimientos en Imperial Dollars (I$) y permitir el control administrativo de la plataforma.',
      'No vendemos ni compartimos tu información personal con terceros comerciales.',
    ],
  },
  {
    heading: '3. Uso de la cámara y tarjetas QR',
    body: [
      'La cámara solo se activa cuando presionas un botón para escanear o tomar foto de un billete o de una tarjeta QR. Las imágenes se procesan localmente en tu navegador y no se suben ni guardan en servidores.',
      'Cada tarjeta QR cuenta con una llave privada de seguridad, un límite máximo por cobro y un control que permite al administrador congelar o descongelar la tarjeta si detecta algún problema.',
      'Por seguridad y control de emisión, las copias descargables de tu tarjeta QR están limitadas a una copia cada 14 días.',
    ],
  },
  {
    heading: '4. Protección y derechos del usuario',
    body: [
      'El administrador puede suspender, congelar o eliminar cuentas y tarjetas en caso de mal uso, o a solicitud del titular.',
      'Al aceptar estas políticas confirmas que leíste completamente este documento y comprendes cómo se gestionan tus datos dentro de Imperial Bank.',
    ],
  },
];
