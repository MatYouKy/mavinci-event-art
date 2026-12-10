'use client';

import type { ReactNode } from 'react';
import { ContactValidationField } from '@/components/crm/contacts/contactValidation';
import type { PersonContactValues } from './personContact';

/*
 * Pola kontaktu firmowego (u480) — te same w „Nowy kontakt” i w „Dodaj osobę” organizacji: dane osobowe, dane kontaktowe,
 * adres i (w oknie organizacji) notatki. Błędy pól — klucze z `personContactErrors` (`person.*`, adres i miasto bez przedrostka).
 */

const INPUT = 'w-full rounded-lg border border-gray-700 bg-[#0f1119] px-4 py-2 text-white focus:border-[#d3bb73] focus:outline-none';

const Optional = () => <span className="text-xs text-gray-500">(opcjonalne)</span>;

export default function PersonContactFields({
  values,
  onChange,
  errors,
  compact = false,
  showNotes = false,
  autoFocus = false,
}: {
  values: PersonContactValues;
  onChange: (patch: Partial<PersonContactValues>) => void;
  errors: Record<string, string>;
  /** W oknie: mniejsze nagłówki sekcji bez linii. */
  compact?: boolean;
  /** Notatki (na stronie „Nowy kontakt” są wspólne z resztą formularza). */
  showNotes?: boolean;
  autoFocus?: boolean;
}) {
  const section = (title: string, children: ReactNode) => (
    <div className={compact ? '' : 'border-t border-gray-700 pt-6'}>
      <h3 className={compact ? 'mb-3 text-sm font-medium uppercase tracking-wide text-gray-400' : 'mb-4 text-lg font-semibold text-white'}>{title}</h3>
      <div className="space-y-4">{children}</div>
    </div>
  );
  const label = (text: ReactNode) => <label className="mb-2 block text-sm font-medium text-gray-300">{text}</label>;
  const set = (key: keyof PersonContactValues) => (event: { target: { value: string } }) => onChange({ [key]: event.target.value });

  return (
    <div className="space-y-6">
      {section('Dane osobowe', (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              {label(<>Imię <span className="text-red-400">*</span></>)}
              <ContactValidationField field="person.firstName" error={errors['person.firstName']}>
                <input type="text" required autoFocus={autoFocus} value={values.firstName} onChange={set('firstName')} className={INPUT} placeholder="Jan" />
              </ContactValidationField>
            </div>
            <div>
              {label(<>Nazwisko <span className="text-red-400">*</span></>)}
              <ContactValidationField field="person.lastName" error={errors['person.lastName']}>
                <input type="text" required value={values.lastName} onChange={set('lastName')} className={INPUT} placeholder="Kowalski" />
              </ContactValidationField>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              {label(<>Stanowisko <Optional /></>)}
              <input type="text" value={values.position} onChange={set('position')} className={INPUT} placeholder="np. Kierownik sprzedaży" />
            </div>
            <div>
              {label(<>NIP <span className="text-xs text-gray-500">(dla JDG)</span></>)}
              <ContactValidationField field="person.nip" error={errors['person.nip']}>
                <input type="text" inputMode="numeric" value={values.nip} onChange={set('nip')} className={INPUT} placeholder="0000000000" />
              </ContactValidationField>
            </div>
          </div>
        </>
      ))}

      {section('Dane kontaktowe', (
        <>
          <div>
            {label('Email')}
            <ContactValidationField field="person.email" error={errors['person.email']}>
              <input type="email" value={values.email} onChange={set('email')} className={INPUT} placeholder="jan.kowalski@example.com" />
            </ContactValidationField>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              {label('Telefon prywatny')}
              <ContactValidationField field="person.phone" error={errors['person.phone']}>
                <input type="tel" value={values.phone} onChange={set('phone')} className={INPUT} placeholder="600 123 456" />
              </ContactValidationField>
            </div>
            <div>
              {label(<>Telefon komórkowy <Optional /></>)}
              <ContactValidationField field="person.mobile" error={errors['person.mobile']}>
                <input type="tel" value={values.mobile} onChange={set('mobile')} className={INPUT} placeholder="600 123 456" />
              </ContactValidationField>
            </div>
            <div>
              {label(<>Telefon firmowy <Optional /></>)}
              <ContactValidationField field="person.businessPhone" error={errors['person.businessPhone']}>
                <input type="tel" value={values.businessPhone} onChange={set('businessPhone')} className={INPUT} placeholder="22 123 4567" />
              </ContactValidationField>
            </div>
          </div>
        </>
      ))}

      {section('Adres', (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            {label('Ulica i numer')}
            <ContactValidationField field="address" error={errors.address}>
              <input type="text" value={values.address} onChange={set('address')} className={INPUT} placeholder="np. Kwiatowa 12/3" />
            </ContactValidationField>
          </div>
          <div>
            {label('Miasto')}
            <ContactValidationField field="city" error={errors.city}>
              <input type="text" value={values.city} onChange={set('city')} className={INPUT} />
            </ContactValidationField>
          </div>
          <div>
            {label('Kod pocztowy')}
            <ContactValidationField field="person.postalCode" error={errors['person.postalCode']}>
              <input type="text" value={values.postalCode} onChange={set('postalCode')} className={INPUT} placeholder="00-000" />
            </ContactValidationField>
          </div>
        </div>
      ))}

      {showNotes && section('Notatki', (
        <textarea value={values.notes} onChange={set('notes')} rows={3} className={INPUT} placeholder="Dodatkowe informacje…" />
      ))}
    </div>
  );
}
