import { useId } from 'react';
import { QrCode, UserRound } from 'lucide-react';
import type { SchoolSettings, Student } from '../types';
import { getECardNameFontSizeClass } from '../utils/ecardPdf';
import { DEFAULT_SCHOOL_LOGO } from '../utils/seedData';
import { resolveKopSuratLines } from '../utils/studentPhoto';

interface ECardPreviewCardProps {
  student: Student;
  settings: SchoolSettings;
  qrDataUrl?: string;
  variant: 'single' | 'batch';
}

/**
 * Shared HTML preview of the ISO/ID-1 KTP (85.6 x 54 mm) Kartu Tanda Siswa Elektronik.
 * Mirrors ecardPdf.ts 1:1:
 * - Subtle Kawung/Parang batik SVG pattern across the card body
 * - Dual-logo 3-line official Kop Surat (Logo Provinsi left, 3 lines center, Logo Sekolah right)
 * - Left: Student identity + Principal authorization (TTD/Cap/Nama/NIP)
 * - Center: Compact, scannable QR code shifted toward the center
 * - Right (right of QR): Exact 2 x 3 cm proportional (aspect-[2/3]) Student Photo
 */
export function ECardPreviewCard({
  student,
  settings,
  qrDataUrl,
  variant,
}: ECardPreviewCardProps) {
  const rawPatternId = useId();
  const patternId = `batik-kawung-${rawPatternId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const kop = resolveKopSuratLines(settings);
  const isSingle = variant === 'single';

  const hasPrincipalBlock = Boolean(
    settings.nama_kepala_sekolah?.trim() ||
      settings.nip_kepala_sekolah?.trim() ||
      settings.ttd_kepala_sekolah ||
      settings.cap_sekolah
  );

  return (
    <article
      data-testid={isSingle ? 'single-ecard-card' : 'ecard-batch-card'}
      className={`${
        isSingle
          ? 'ecard-print-area w-full max-w-[464px] rounded-2xl shadow-md'
          : 'rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
      } ecard-ktp-card aspect-[85.6/54] border border-slate-200 bg-white overflow-hidden flex flex-col relative`}
    >
      {/* Top Official Dual-Logo 3-Line Kop Header (Logos slightly inset from outer corners) */}
      <div
        className={`bg-indigo-600 text-white flex items-center justify-between shrink-0 relative z-10 ${
          isSingle ? 'px-5 py-2 gap-2.5' : 'px-4 py-1.5 gap-2'
        }`}
      >
        {/* Left Corner (Inset): Province / Regency Logo */}
        <div
          data-testid={isSingle ? 'ecard-province-logo-slot' : undefined}
          className={`${
            isSingle ? 'h-9 w-9 rounded-lg p-1' : 'h-7 w-7 rounded-md p-0.5'
          } shrink-0 flex items-center justify-center ${
            settings.logo_provinsi ? 'bg-white shadow-xs' : 'bg-white/10 border border-white/20'
          }`}
        >
          {settings.logo_provinsi ? (
            <img
              src={settings.logo_provinsi}
              alt="Logo Provinsi/Kabupaten"
              className="h-full w-full object-contain"
            />
          ) : (
            <span
              className={`${
                isSingle ? 'text-[7px]' : 'text-[5.5px]'
              } font-semibold uppercase text-white/75 text-center leading-tight`}
            >
              Logo
              <br />
              Daerah
            </span>
          )}
        </div>

        {/* Center: 3-Line Official Kop Surat */}
        <div className="min-w-0 flex-1 text-center leading-tight">
          <p
            data-testid={isSingle ? 'ecard-kop-line-1' : undefined}
            className={`${
              isSingle ? 'text-[8.5px]' : 'text-[6.5px]'
            } font-semibold uppercase tracking-wide text-indigo-100 truncate`}
          >
            {kop.line1}
          </p>
          <p
            data-testid={isSingle ? 'ecard-kop-line-2' : undefined}
            className={`${
              isSingle ? 'text-[9.5px]' : 'text-[7px]'
            } font-bold uppercase tracking-wide text-white/95 truncate`}
          >
            {kop.line2}
          </p>
          <p
            data-testid={isSingle ? 'ecard-kop-line-3' : undefined}
            className={`${
              isSingle ? 'text-[11.5px]' : 'text-[8.5px]'
            } font-extrabold uppercase tracking-tight text-white truncate`}
          >
            {kop.line3}
          </p>
        </div>

        {/* Right Corner (Inset): School Logo */}
        <div
          data-testid={isSingle ? 'ecard-school-logo-slot' : undefined}
          className={`${
            isSingle ? 'h-9 w-9 rounded-lg p-1' : 'h-7 w-7 rounded-md p-0.5'
          } bg-white shadow-xs shrink-0 flex items-center justify-center`}
        >
          <img
            src={settings.logo_sekolah || DEFAULT_SCHOOL_LOGO}
            alt={`Logo ${settings.nama_sekolah}`}
            className="h-full w-full object-contain"
          />
        </div>
      </div>

      {/* Sub-strip: KARTU TANDA SISWA ELEKTRONIK (Larger & clearer) */}
      <div
        className={`bg-indigo-50/90 border-b border-indigo-200/80 text-center shrink-0 relative z-10 ${
          isSingle ? 'py-1' : 'py-[2px]'
        }`}
      >
        <p
          className={`${
            isSingle ? 'text-[10.5px] tracking-[0.13em]' : 'text-[8px] tracking-[0.10em]'
          } font-extrabold uppercase text-indigo-700 leading-tight`}
        >
          Kartu Tanda Siswa Elektronik
        </p>
      </div>

      {/* Card Body with Subtle Indonesian Kawung Batik Accent */}
      <div
        className={`relative flex-1 min-h-0 flex items-center justify-between overflow-hidden ${
          isSingle ? 'px-3.5 py-2.5 gap-2.5' : 'px-2.5 py-1.5 gap-1.5'
        }`}
      >
        {/* Subtle Batik Kawung + Parang SVG Background Layer */}
        <svg
          aria-hidden="true"
          data-testid={isSingle ? 'ecard-batik-accent' : undefined}
          className="absolute inset-0 w-full h-full pointer-events-none select-none text-indigo-600"
          preserveAspectRatio="none"
        >
          <defs>
            <pattern
              id={patternId}
              width="28"
              height="28"
              patternUnits="userSpaceOnUse"
            >
              {/* Traditional 4-petal Kawung geometry */}
              <ellipse
                cx="7"
                cy="7"
                rx="6.2"
                ry="3.1"
                transform="rotate(45 7 7)"
                fill="currentColor"
                fillOpacity="0.045"
                stroke="currentColor"
                strokeOpacity="0.11"
                strokeWidth="0.7"
              />
              <ellipse
                cx="21"
                cy="7"
                rx="6.2"
                ry="3.1"
                transform="rotate(-45 21 7)"
                fill="currentColor"
                fillOpacity="0.045"
                stroke="currentColor"
                strokeOpacity="0.11"
                strokeWidth="0.7"
              />
              <ellipse
                cx="7"
                cy="21"
                rx="6.2"
                ry="3.1"
                transform="rotate(-45 7 21)"
                fill="currentColor"
                fillOpacity="0.045"
                stroke="currentColor"
                strokeOpacity="0.11"
                strokeWidth="0.7"
              />
              <ellipse
                cx="21"
                cy="21"
                rx="6.2"
                ry="3.1"
                transform="rotate(45 21 21)"
                fill="currentColor"
                fillOpacity="0.045"
                stroke="currentColor"
                strokeOpacity="0.11"
                strokeWidth="0.7"
              />
              {/* Center Kawung diamond jewel */}
              <polygon
                points="14,11.6 16.4,14 14,16.4 11.6,14"
                fill="currentColor"
                fillOpacity="0.11"
              />
              {/* Corner accent dots */}
              <circle cx="0" cy="0" r="1.2" fill="currentColor" fillOpacity="0.09" />
              <circle cx="28" cy="0" r="1.2" fill="currentColor" fillOpacity="0.09" />
              <circle cx="0" cy="28" r="1.2" fill="currentColor" fillOpacity="0.09" />
              <circle cx="28" cy="28" r="1.2" fill="currentColor" fillOpacity="0.09" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${patternId})`} />
        </svg>

        {/* Left Zone: Student Identity (Shifted down + larger text) + Principal Block (Lifted up) */}
        <div
          className={`relative z-10 flex-1 min-w-0 h-full flex flex-col justify-between text-left ${
            isSingle ? 'pt-2 pb-2' : 'pt-1.5 pb-1.5'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <p
              data-testid={
                isSingle ? 'ecard-single-student-name' : 'ecard-batch-student-name'
              }
              title={student.nama}
              className={`${getECardNameFontSizeClass(
                student.nama,
                variant
              )} font-bold text-slate-900 leading-tight whitespace-nowrap truncate`}
            >
              {student.nama}
            </p>
            <div
              className={`space-y-0.5 text-slate-600 ${
                isSingle ? 'text-[12px]' : 'text-[9.5px]'
              }`}
            >
              <p className="leading-tight truncate">
                NISN{' '}
                <span className="font-mono tabular-nums font-bold text-slate-900 ml-0.5">
                  {student.nis}
                </span>
              </p>
              <p className="leading-tight truncate">
                Kelas{' '}
                <span className="font-semibold text-slate-900 ml-0.5">
                  {student.kelas}
                </span>
              </p>
              <p
                className={`${
                  isSingle ? 'text-[11px]' : 'text-[8.5px]'
                } text-slate-500 leading-tight`}
              >
                {student.gender === 'L' ? 'Siswa Putra' : 'Siswa Putri'}
              </p>
            </div>
          </div>

          {hasPrincipalBlock && (
            <div
              data-testid={
                isSingle ? 'single-ecard-principal-block' : 'ecard-principal-block'
              }
              className={`${
                isSingle ? 'pt-1' : 'pt-0.5'
              } border-t border-slate-200/80 text-left`}
            >
              <p
                className={`${
                  isSingle ? 'text-[8px]' : 'text-[6.5px]'
                } font-medium text-slate-500 leading-none`}
              >
                Kepala Sekolah
              </p>
              {(settings.cap_sekolah || settings.ttd_kepala_sekolah) && (
                <div
                  className={`relative flex items-center my-0.5 ${
                    isSingle ? 'h-6 w-28' : 'h-4.5 w-20'
                  }`}
                >
                  {settings.cap_sekolah && (
                    <img
                      src={settings.cap_sekolah}
                      alt="Cap Sekolah"
                      className={`${
                        isSingle ? 'h-7 w-7' : 'h-5 w-5'
                      } object-contain pointer-events-none select-none ${
                        settings.ttd_kepala_sekolah ? 'absolute left-0 opacity-90' : ''
                      }`}
                    />
                  )}
                  {settings.ttd_kepala_sekolah && (
                    <img
                      src={settings.ttd_kepala_sekolah}
                      alt="TTD Kepala Sekolah"
                      className={`relative z-10 object-contain pointer-events-none select-none ${
                        isSingle ? 'max-h-6 max-w-[84px]' : 'max-h-4 max-w-[64px]'
                      } ${settings.cap_sekolah ? (isSingle ? 'ml-3.5' : 'ml-2.5') : ''}`}
                    />
                  )}
                </div>
              )}
              {settings.nama_kepala_sekolah?.trim() && (
                <p
                  className={`${
                    isSingle ? 'text-[9px]' : 'text-[7px]'
                  } font-bold text-slate-900 leading-tight underline decoration-slate-400 underline-offset-2 whitespace-nowrap truncate`}
                >
                  {settings.nama_kepala_sekolah.trim()}
                </p>
              )}
              {settings.nip_kepala_sekolah?.trim() && (
                <p
                  className={`${
                    isSingle ? 'text-[8px]' : 'text-[6.5px]'
                  } font-mono tabular-nums text-slate-600 leading-tight whitespace-nowrap truncate`}
                >
                  NIP. {settings.nip_kepala_sekolah.trim()}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Center-Right Zone: Slightly Smaller Scannable QR Code Shifted to Center */}
        <div
          data-testid={isSingle ? 'ecard-qr-zone' : undefined}
          className="relative z-10 flex flex-col items-center justify-center shrink-0"
        >
          <div
            className={`${
              isSingle ? 'p-1.5 rounded-lg' : 'p-1 rounded-md'
            } border border-slate-200 bg-white shadow-xs`}
          >
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Code NISN ${student.nis}`}
                className={`${
                  isSingle ? 'h-[84px] w-[84px]' : 'h-[62px] w-[62px]'
                } object-contain`}
              />
            ) : (
              <div
                className={`${
                  isSingle ? 'h-[84px] w-[84px]' : 'h-[62px] w-[62px]'
                } flex items-center justify-center text-slate-300`}
              >
                <QrCode className={isSingle ? 'h-8 w-8' : 'h-6 w-6'} aria-hidden="true" />
              </div>
            )}
          </div>
          <p
            className={`${
              isSingle ? 'text-[8.5px] mt-1' : 'text-[7px] mt-0.5'
            } font-mono tabular-nums font-semibold text-slate-700 leading-none`}
          >
            {student.nis}
          </p>
        </div>

        {/* Far-Right Zone: Exact 2 x 3 cm Proportional (aspect-[2/3]) Student Photo */}
        <div
          data-testid={isSingle ? 'ecard-photo-zone' : undefined}
          className="relative z-10 shrink-0 flex flex-col items-center justify-center"
        >
          <div
            className={`${
              isSingle
                ? 'w-[96px] h-[144px] rounded-lg p-[3px]'
                : 'w-[70px] h-[105px] rounded-md p-[2px]'
            } aspect-[2/3] border border-slate-300/90 bg-white shadow-xs overflow-hidden flex items-center justify-center`}
          >
            {student.foto_siswa ? (
              <img
                src={student.foto_siswa}
                alt={`Foto ${student.nama}`}
                className="w-full h-full object-cover rounded-[4px]"
              />
            ) : (
              <div className="w-full h-full rounded-[4px] bg-slate-100 flex flex-col items-center justify-center gap-1 text-slate-400">
                <UserRound
                  className={isSingle ? 'h-8 w-8 text-slate-300' : 'h-6 w-6 text-slate-300'}
                  aria-hidden="true"
                />
                <span
                  className={`${
                    isSingle ? 'text-[8px]' : 'text-[6.5px]'
                  } font-semibold uppercase tracking-wide text-indigo-600/80`}
                >
                  2×3 cm
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
