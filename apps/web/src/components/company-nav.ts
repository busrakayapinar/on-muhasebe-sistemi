import type { Me, TenantFeature } from '@on-muhasebe/shared';
import {
  ArrowLeftRight,
  BookOpenText,
  CalendarClock,
  CalendarRange,
  ChartColumn,
  Combine,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  ListTree,
  type LucideIcon,
  Mail,
  MessageCircleQuestion,
  Percent,
  ReceiptText,
  ScanText,
  ScrollText,
  Settings,
  Users,
  WandSparkles,
} from 'lucide-react';

interface Item {
  key:
    | 'dashboard'
    | 'assistant'
    | 'documents'
    | 'documentFiles'
    | 'inbox'
    | 'payments'
    | 'reconciliation'
    | 'bankRules'
    | 'due'
    | 'import'
    | 'counterparties'
    | 'treasury'
    | 'cheques'
    | 'journal'
    | 'reports'
    | 'accounts'
    | 'rates'
    | 'periods'
    | 'settings';
  path: string;
  icon: LucideIcon;
  /** Hesap için kapatılabilen bölüm. */
  feature?: TenantFeature;
}
interface Group {
  key: 'daily' | 'cards' | 'accounting' | null;
  items: readonly Item[];
}

/** Şirket içi menünün tek tanımı; masaüstü yan menüsü ve mobil menü aynı listeyi çizer. */
export const COMPANY_NAV: readonly Group[] = [
  {
    key: null,
    items: [
      { key: 'dashboard', path: '', icon: LayoutDashboard },
      { key: 'assistant', path: '/assistant', icon: MessageCircleQuestion, feature: 'assistant' },
    ],
  },
  {
    key: 'daily',
    items: [
      { key: 'documents', path: '/documents', icon: ReceiptText },
      { key: 'documentFiles', path: '/document-files', icon: ScanText, feature: 'documentFiles' },
      { key: 'inbox', path: '/inbox', icon: Mail, feature: 'inbox' },
      { key: 'payments', path: '/payments', icon: ArrowLeftRight },
      { key: 'reconciliation', path: '/reconciliation', icon: Combine, feature: 'reconciliation' },
      { key: 'bankRules', path: '/bank-rules', icon: WandSparkles, feature: 'reconciliation' },
      { key: 'due', path: '/due', icon: CalendarClock },
      { key: 'import', path: '/import', icon: FileSpreadsheet },
    ],
  },
  {
    key: 'cards',
    items: [
      { key: 'counterparties', path: '/counterparties', icon: Users },
      { key: 'treasury', path: '/treasury', icon: Landmark },
      { key: 'cheques', path: '/cheques', icon: ScrollText },
    ],
  },
  {
    key: 'accounting',
    items: [
      { key: 'reports', path: '/reports', icon: ChartColumn },
      { key: 'journal', path: '/journal', icon: BookOpenText },
      { key: 'accounts', path: '/accounts', icon: ListTree },
      { key: 'rates', path: '/rates', icon: Percent },
      { key: 'periods', path: '/periods', icon: CalendarRange },
    ],
  },
  { key: null, items: [{ key: 'settings', path: '/settings', icon: Settings }] },
];

/** Alt sayfa (örneğin cari ekstresi) kendi bölümünü etkin gösterir. */
export function isCurrent(pathname: string, base: string, path: string): boolean {
  const href = `${base}${path}`;
  return path === '' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

/** Etkin hesapta kapalı olan bölümler. Yalnızca ekran içindir; erişimi sunucu denetler. */
export function isClosed(me: Me, { feature }: Item): boolean {
  const tenant = me.tenants.find(({ id }) => id === me.activeTenantId);
  return Boolean(feature && tenant?.disabledFeatures.includes(feature));
}
