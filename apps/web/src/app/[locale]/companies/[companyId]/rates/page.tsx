'use client';

import { CompanyScreen } from '@/components/company-screen';
import { ExchangeRates } from './exchange-rates';
import { TaxRates } from './tax-rates';

export default function RatesPage() {
  return (
    <CompanyScreen>
      {(company) => (
        <div className="space-y-12">
          <TaxRates company={company} />
          <ExchangeRates company={company} />
        </div>
      )}
    </CompanyScreen>
  );
}
