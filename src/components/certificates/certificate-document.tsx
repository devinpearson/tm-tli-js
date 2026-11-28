import type { CertificateContent } from "@/lib/certificates";

/**
 * The certificate as a page: A4 landscape proportions on screen, a full A4 landscape sheet when
 * printed. Text and rules only (no logos), in the system serif.
 */
export function CertificateDocument({ content }: { content: CertificateContent }) {
  return (
    <article
      id="certificate"
      aria-label={`${content.title}: ${content.courseTitle}`}
      className="certificate-sheet mx-auto aspect-[297/210] w-full max-w-4xl bg-white p-[2.5%] text-[#1f2433] shadow-sm ring-1 ring-black/5 font-serif print:shadow-none print:ring-0"
    >
      <div className="flex h-full flex-col items-center border-2 border-[#8c7852] p-[0.8%]">
        <div className="flex h-full w-full flex-col items-center justify-between border border-[#8c7852] px-[6%] py-[4%] text-center [container-type:inline-size]">
          <div className="flex flex-col items-center">
            <p className="text-[2.2cqi] font-bold tracking-[0.12em] text-[#5f6673] uppercase">
              {content.issuer}
            </p>
            <h1 className="mt-[2.5cqi] text-[5.6cqi] leading-tight italic">{content.title}</h1>
            <div className="mt-[1.6cqi] h-px w-[34cqi] bg-[#8c7852]" />
          </div>

          <div className="flex flex-col items-center">
            <p className="text-[2.1cqi] text-[#5f6673]">This certifies that</p>
            <p className="mt-[1.4cqi] text-[4.8cqi] leading-tight font-bold break-words">
              {content.name}
            </p>
            <p className="mt-[1.6cqi] text-[2.1cqi] text-[#5f6673]">has completed the course</p>
            <p className="mt-[1.4cqi] max-w-[85cqi] text-[3.2cqi] leading-snug font-bold">
              {content.courseTitle}
            </p>
            {content.earnedAs ? (
              <p className="mt-[1.2cqi] max-w-[85cqi] text-[2.1cqi]">{content.earnedAs}</p>
            ) : null}
            <p className="mt-[1.8cqi] text-[2.1cqi]">
              on <time>{content.completedOn}</time>
            </p>
            {content.roundName ? (
              <p className="mt-[0.8cqi] text-[1.9cqi] text-[#5f6673]">
                Training round: {content.roundName}
              </p>
            ) : null}
          </div>

          <div className="w-full border-t border-[#8c7852] pt-[1.4cqi] font-sans">
            <p className="text-[1.5cqi]">
              Certificate code <span className="font-mono font-semibold">{content.code}</span>
            </p>
            <p className="mt-[0.4cqi] text-[1.35cqi] break-all text-[#5f6673]">
              Verify at {content.verifyUrl}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * Print rules for a page that shows one certificate: an A4 landscape sheet with nothing but the
 * certificate. The learner shell (sidebar, header, bottom nav) isn't ours to change, so its parts
 * are hidden here by element, and everything else outside #certificate is made invisible.
 */
export function CertificatePrintStyles() {
  return (
    <style>{`
@page { size: A4 landscape; margin: 0; }
@media print {
  html, body { background: #fff !important; height: auto !important; }
  body > * header, body > * nav, body > * aside { display: none !important; }
  body * { visibility: hidden; }
  #certificate, #certificate * { visibility: visible; }
  #certificate {
    position: fixed; inset: 0; margin: 0; width: 297mm; height: 210mm; max-width: none;
    aspect-ratio: auto; padding: 8mm;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
}
`}</style>
  );
}
