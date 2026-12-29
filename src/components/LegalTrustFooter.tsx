import { useState } from 'react';
import { Info } from 'lucide-react';
import { BiosDialog } from './BiosDialog';
import { PRIVACY_POLICY_SECTIONS } from '../lib/privacyPolicy';

type LegalDoc = 'disclaimer' | 'privacy' | 'terms' | null;

export function LegalTrustFooter() {
  const [openDoc, setOpenDoc] = useState<LegalDoc>(null);

  return (
    <>
      <div className="border border-[var(--bios-border-dim)]/80 bg-[var(--bios-surface)]/80 px-3.5 py-2.5 text-[11px] sm:text-xs text-[var(--bios-muted)] flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
        <span className="flex items-center justify-center sm:justify-start gap-1.5">
          <Info className="w-3.5 h-3.5 text-[var(--bios-accent)] shrink-0" />
          <span>
            <strong className="text-[var(--bios-fg)]">Proyecto educativo escolar:</strong>{' '}
            este no es un banco de dinero americano; solo maneja Imperial Dollars (I$) que funcionan dentro de su ecosistema.
          </span>
        </span>
        <div className="flex flex-wrap items-center justify-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setOpenDoc('disclaimer')}
            className="underline hover:text-[var(--bios-accent)] cursor-pointer whitespace-nowrap"
          >
            Aviso educativo
          </button>
          <button
            type="button"
            onClick={() => setOpenDoc('privacy')}
            className="underline hover:text-[var(--bios-accent)] cursor-pointer whitespace-nowrap"
          >
            Privacidad
          </button>
          <button
            type="button"
            onClick={() => setOpenDoc('terms')}
            className="underline hover:text-[var(--bios-accent)] cursor-pointer whitespace-nowrap"
          >
            Términos
          </button>
        </div>
      </div>

      <BiosDialog
        open={openDoc === 'disclaimer'}
        title="Aviso educativo · No es un banco real"
        onClose={() => setOpenDoc(null)}
      >
        <div className="space-y-3 text-xs sm:text-sm leading-relaxed text-[var(--bios-fg)]">
          <p>
            <strong>Imperial Bank</strong> es un proyecto educativo escolar interno.{' '}
            <strong>No es un banco de dinero americano</strong> ni una entidad financiera
            real: únicamente maneja <strong>Imperial Dollars (I$)</strong> que funcionan
            dentro de su propio ecosistema.
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-[var(--bios-muted)]">
            <li>
              <strong className="text-[var(--bios-fg)]">Solo ecosistema interno:</strong>{' '}
              los saldos, billetes impresos y tarjetas QR representan únicamente
              Imperial Dollars (I$), sin equivalencia ni valor en dinero americano u otra
              moneda real fuera de este ecosistema.
            </li>
            <li>
              <strong className="text-[var(--bios-fg)]">Sin afiliación bancaria:</strong>{' '}
              no está afiliado a ningún banco, tarjeta ni institución financiera real.
            </li>
            <li>
              <strong className="text-[var(--bios-fg)]">Sin datos sensibles:</strong>{' '}
              nunca pedimos contraseñas, números de tarjetas bancarias reales,
              cuentas bancarias ni pagos reales.
            </li>
          </ul>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setOpenDoc(null)}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      </BiosDialog>

      <BiosDialog
        open={openDoc === 'privacy'}
        title="Políticas de privacidad"
        onClose={() => setOpenDoc(null)}
      >
        <div className="space-y-3.5 text-xs sm:text-sm leading-relaxed text-[var(--bios-fg)] max-h-[60vh] overflow-y-auto pr-1">
          {PRIVACY_POLICY_SECTIONS.map((section) => (
            <div key={section.heading} className="space-y-1.5">
              <h4 className="font-bold text-[var(--bios-accent)] text-xs sm:text-sm">
                {section.heading}
              </h4>
              {section.body.map((paragraph, idx) => (
                <p key={idx} className="text-[var(--bios-muted)]">
                  {paragraph}
                </p>
              ))}
            </div>
          ))}
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setOpenDoc(null)}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </BiosDialog>

      <BiosDialog
        open={openDoc === 'terms'}
        title="Términos de uso"
        onClose={() => setOpenDoc(null)}
      >
        <div className="space-y-3 text-xs sm:text-sm leading-relaxed text-[var(--bios-fg)]">
          <ul className="list-disc pl-5 space-y-1.5 text-[var(--bios-muted)]">
            <li>
              El uso de <strong>Imperial Bank</strong> está reservado a actividades
              educativas de economía escolar interna.
            </li>
            <li>
              Todos los créditos, billetes impresos y tarjetas QR representan
              únicamente puntos virtuales en Imperial Dollars (I$) sin validez legal
              ni financiera real.
            </li>
            <li>
              Se prohíbe intentar saturar el servicio, falsificar códigos o abusar
              de las cuentas de otros participantes.
            </li>
            <li>
              El administrador puede congelar cuentas o tarjetas QR, o eliminar cuentas
              virtuales si detecta mal uso o a solicitud del usuario.
            </li>
            <li>
              Por control de emisión, las copias descargables de la tarjeta QR están
              limitadas a una copia cada 14 días.
            </li>
          </ul>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setOpenDoc(null)}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </BiosDialog>
    </>
  );
}
