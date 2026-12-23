import { notFound } from 'next/navigation';

/** Bilinmeyen adresleri dilin kendi "bulunamadı" sayfasına yönlendirir. */
export default function CatchAllPage() {
  notFound();
}
