// Reading a PDF the student picked, ready for addFile (#209): its bytes, and each page's text, sort and fingerprints
// (src/reading/scan.ts, #157), worked out on the device. Nothing is sent. PDF.js loads only when a file is first
// read, so the first screen doesn't wait for it.
import { FILE_TITLE_MAX, MAX_PDF_BYTES, MAX_PDF_PAGES } from '../db/box';
import type { ClassFileInput, FilePage } from '../types/box';

export class UploadProblem extends Error {}

/** The file's title to start with: its name without the extension. */
export function titleOf(fileName: string): string {
  return (fileName.replace(/\.[^.]+$/, '').trim() || fileName).slice(0, FILE_TITLE_MAX);
}

/** Reads one picked file; an UploadProblem says, in words for the student, why it can't be added. */
export async function readUpload(file: File): Promise<Omit<ClassFileInput, 'courseId'>> {
  if (file.size === 0) throw new UploadProblem(`“${file.name}” is empty.`);
  if (file.size > MAX_PDF_BYTES) throw new UploadProblem(`“${file.name}” is over 100 MB.`);
  const data = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(data.subarray(0, 5)).startsWith('%PDF-')) {
    throw new UploadProblem(`“${file.name}” isn’t a PDF. Save it as a PDF first (in PowerPoint: File › Save As › PDF).`);
  }
  const [{ openPdf }, { scanPages }] = await Promise.all([import('../viewer/pdf'), import('../reading/scan')]);
  let opened: Awaited<ReturnType<typeof openPdf>>;
  try {
    opened = await openPdf(data);
  } catch {
    throw new UploadProblem(`“${file.name}” couldn’t be opened. It may be damaged, or protected with a password.`);
  }
  try {
    const count = opened.doc.numPages;
    if (count === 0) throw new UploadProblem(`“${file.name}” has no pages.`);
    if (count > MAX_PDF_PAGES) throw new UploadProblem(`“${file.name}” has more than ${MAX_PDF_PAGES} pages.`);
    const scans = await scanPages(opened.doc, Array.from({ length: count }, (_, i) => i + 1));
    const pages: FilePage[] = scans.map((s) => ({ page: s.page, text: s.text.trim(), sort: s.sort, fingerprint: { text: s.fingerprint.text, look: s.fingerprint.look } }));
    return { title: titleOf(file.name), fileName: file.name, data, pages };
  } finally {
    await opened.close();
  }
}
